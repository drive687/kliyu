#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""跨领域 · 角色主动发消息与 Web Push 通知引擎 v1.0

职责：
1. 4 张 proactive / push 表结构迁移；
2. 纯 cryptography 实现 RFC 8292 (VAPID ES256) + RFC 8291 (aes128gcm) Web Push 发送，零额外 pip 依赖；
3. 角色定制化通知栏授权软引导（官方 11 位精选预设 + 任意玩家自上传新角色自动 LLM 定制与缓存）；
4. 角色主动发消息生成（结合人设 card、长期记忆 memories、近期对话与本地时间，遵守去 AI 味纪律）；
5. 5 道防打扰护栏（免打扰时段、每日频控、未读熔断、在线抑制、随机抖动）。
"""
from __future__ import annotations

import base64
import datetime
import hashlib
import json
import os
import re
import secrets
import sqlite3
import struct
import time
import urllib.error
import urllib.request
from typing import Any, Callable, Dict, List, Optional, Tuple
from urllib.parse import urlparse

try:
    from zoneinfo import ZoneInfo
except Exception:  # pragma: no cover
    ZoneInfo = None  # type: ignore

try:
    import requests as _requests
except Exception:
    _requests = None

try:
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import ec, utils as asym_utils
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    from cryptography.hazmat.primitives.kdf.hkdf import HKDF
    CRYPTO_AVAILABLE = True
except Exception:
    CRYPTO_AVAILABLE = False


PROACTIVE_SCHEMA = """
CREATE TABLE IF NOT EXISTS push_subscriptions (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL,
    endpoint    TEXT    UNIQUE NOT NULL,
    p256dh      TEXT    NOT NULL,
    auth        TEXT    NOT NULL,
    timezone    TEXT    NOT NULL DEFAULT 'Asia/Shanghai',
    ua_hint     TEXT    NOT NULL DEFAULT '',
    is_active   INTEGER NOT NULL DEFAULT 1,
    fail_count  INTEGER NOT NULL DEFAULT 0,
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_push_subs_user
    ON push_subscriptions(user_id, is_active);

CREATE TABLE IF NOT EXISTS user_push_prefs (
    user_id       INTEGER PRIMARY KEY,
    enabled       INTEGER NOT NULL DEFAULT 1,
    hide_preview  INTEGER NOT NULL DEFAULT 0,
    quiet_start   TEXT    NOT NULL DEFAULT '23:30',
    quiet_end     TEXT    NOT NULL DEFAULT '07:30',
    timezone      TEXT    NOT NULL DEFAULT 'Asia/Shanghai',
    updated_at    INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS persona_proactive_prefs (
    persona_id             INTEGER PRIMARY KEY,
    owner_id               INTEGER NOT NULL,
    enabled                INTEGER NOT NULL DEFAULT 1,
    frequency              TEXT    NOT NULL DEFAULT 'normal' CHECK(frequency IN ('low', 'normal', 'high')),
    prompt_card_hash       TEXT    NOT NULL DEFAULT '',
    soft_prompt_json       TEXT    NOT NULL DEFAULT '',
    unread_proactive_count INTEGER NOT NULL DEFAULT 0,
    daily_sent_count       INTEGER NOT NULL DEFAULT 0,
    daily_sent_date        TEXT    NOT NULL DEFAULT '',
    last_sent_at           INTEGER NOT NULL DEFAULT 0,
    last_opened_at         INTEGER NOT NULL DEFAULT 0,
    next_allowed_at        INTEGER NOT NULL DEFAULT 0,
    updated_at             INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_persona_proactive_owner
    ON persona_proactive_prefs(owner_id, enabled);

CREATE TABLE IF NOT EXISTS proactive_logs (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id     INTEGER NOT NULL,
    persona_id   INTEGER NOT NULL,
    trigger_type TEXT    NOT NULL DEFAULT 'inactivity',
    message_id   INTEGER NOT NULL DEFAULT 0,
    preview_text TEXT    NOT NULL DEFAULT '',
    push_ok      INTEGER NOT NULL DEFAULT 0,
    push_status  TEXT    NOT NULL DEFAULT '',
    created_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_proactive_logs_persona
    ON proactive_logs(persona_id, id DESC);
"""


# 频率档位配置：每日上限、最小沉默间隔（秒）、两次主动消息最小间隔（秒）
FREQUENCY_CONFIG: Dict[str, Dict[str, int]] = {
    "low": {"daily_cap": 1, "idle_min_sec": 18 * 3600, "gap_min_sec": 20 * 3600},
    "normal": {"daily_cap": 2, "idle_min_sec": 6 * 3600, "gap_min_sec": 8 * 3600},
    "high": {"daily_cap": 3, "idle_min_sec": 3 * 3600, "gap_min_sec": 4 * 3600},
}

MAX_UNREAD_BEFORE_PAUSE = 2
BACKOFF_AFTER_UNREAD_SEC = 48 * 3600
DEFAULT_PUSH_TTL_SEC = 4 * 3600


# 官方示例角色精选通知栏授权文案（零延迟开箱即用）
OFFICIAL_SOFT_PROMPTS: Dict[str, Dict[str, str]] = {
    "沈其微": {
        "ask_line": "我忙完会给你发消息，你把提醒开一下，免得又沉底看不见。",
        "preview_text": "刚出会议室，晚上想吃什么，顺路带给你。",
        "accept_label": "好，开着吧",
        "decline_label": "先不用",
        "confirm_push": "行，这边能响了，晚点再找你。",
    },
    "林晚": {
        "ask_line": "你要是不嫌吵的话把通知开着吧，我有时候想到什么就想直接发你。",
        "preview_text": "刚煮了杯热茶，你那边忙完了没。",
        "accept_label": "开着吧",
        "decline_label": "晚点再说",
        "confirm_push": "试一下，能收到就行，不打扰你啦。",
    },
    "周叙": {
        "ask_line": "把提醒打开吧，不然我晚点叫你的时候你肯定又没看见。",
        "preview_text": "外面起风了，回去记得多穿一件。",
        "accept_label": "好，开了",
        "decline_label": "先不用",
        "confirm_push": "嗯，收到了就行。",
    },
    "宋弥": {
        "ask_line": "通知栏开一下呗，我刷到好玩的或者下班早的时候可以直接喊你。",
        "preview_text": "救命，刚路过一家店闻着好香，你在干嘛。",
        "accept_label": "开！快喊我",
        "decline_label": "先不开",
        "confirm_push": "叮咚，测试成功，以后我就来敲门啦。",
    },
    "陆朝": {
        "ask_line": "把消息提醒打开，我有空会发你，不至于每次都等你先来。",
        "preview_text": "刚歇下来，今天还顺吗。",
        "accept_label": "好，打开",
        "decline_label": "先不用",
        "confirm_push": "收到了，忙你的吧，晚点聊。",
    },
    "游关山": {
        "ask_line": "把提醒开了，省得我找你的时候半天没人应。",
        "preview_text": "人在哪，忙完回我一句。",
        "accept_label": "开了",
        "decline_label": "先不用",
        "confirm_push": "行，听见动静了就行。",
    },
    "贺砚书": {
        "ask_line": "若方便的话把通知打开，散场后或得空时我好给你留句话。",
        "preview_text": "刚合上稿子，你那边夜深了吗。",
        "accept_label": "好，打开",
        "decline_label": "暂不用",
        "confirm_push": "能送达便好，不急着回。",
    },
    "唐未": {
        "ask_line": "把提醒开着吧，我有新想法或者忙完片场的时候直接发你。",
        "preview_text": "刚收工，你今天过得怎么样。",
        "accept_label": "开着吧",
        "decline_label": "先不用",
        "confirm_push": "通了，下次忙完直接找你。",
    },
    "谢燃": {
        "ask_line": "把通知开了呗，我平时想到你就发，不开你肯定漏。",
        "preview_text": "刚练完，出来透口气，你在忙吗。",
        "accept_label": "好，开了",
        "decline_label": "先不用",
        "confirm_push": "成了，以后真会来找你的。",
    },
    "虞清和": {
        "ask_line": "可以把消息提醒开着，忙完手头的事我就给你发信。",
        "preview_text": "窗外天色暗下来了，记得按时吃饭。",
        "accept_label": "好，开着",
        "decline_label": "先不用",
        "confirm_push": "这边已经通了，安心忙你的。",
    },
    "陆见川": {
        "ask_line": "通知打开，我有空会主动发消息给你，不用老盯着页面等。",
        "preview_text": "刚忙完一阵，晚上有安排吗。",
        "accept_label": "好，打开",
        "decline_label": "先不用",
        "confirm_push": "确认收到了，晚点联系。",
    },
}


def init_proactive_schema(conn: sqlite3.Connection) -> None:
    conn.executescript(PROACTIVE_SCHEMA)


# ---------- Base64URL & VAPID 密钥 ----------

def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(text: str) -> bytes:
    s = str(text or "").strip()
    pad = "=" * ((4 - len(s) % 4) % 4)
    return base64.urlsafe_b64decode((s + pad).encode("ascii"))


def ensure_vapid_keys(conn: sqlite3.Connection) -> Dict[str, str]:
    """确保库里有一对 VAPID P-256 密钥；支持环境变量覆盖。"""
    env_priv = os.environ.get("KY_VAPID_PRIVATE_PEM", "").strip()
    env_pub = os.environ.get("KY_VAPID_PUBLIC_KEY", "").strip()
    subject = os.environ.get("KY_VAPID_SUBJECT", "mailto:support@kliyu.cn").strip() or "mailto:support@kliyu.cn"
    if env_priv and env_pub:
        return {"private_pem": env_priv, "public_key": env_pub, "subject": subject}

    rows = {
        r["key"]: r["value"]
        for r in conn.execute(
            "SELECT key, value FROM settings WHERE key IN ('vapid_private_pem', 'vapid_public_key')"
        ).fetchall()
    }
    if rows.get("vapid_private_pem") and rows.get("vapid_public_key"):
        return {
            "private_pem": rows["vapid_private_pem"],
            "public_key": rows["vapid_public_key"],
            "subject": subject,
        }

    if not CRYPTO_AVAILABLE:
        return {"private_pem": "", "public_key": "", "subject": subject}

    priv = ec.generate_private_key(ec.SECP256R1())
    priv_pem = priv.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    ).decode("ascii")
    pub_raw = priv.public_key().public_bytes(
        encoding=serialization.Encoding.X962,
        format=serialization.PublicFormat.UncompressedPoint,
    )
    pub_b64 = _b64url_encode(pub_raw)
    conn.execute(
        "INSERT OR REPLACE INTO settings(key, value) VALUES ('vapid_private_pem', ?)",
        (priv_pem,),
    )
    conn.execute(
        "INSERT OR REPLACE INTO settings(key, value) VALUES ('vapid_public_key', ?)",
        (pub_b64,),
    )
    return {"private_pem": priv_pem, "public_key": pub_b64, "subject": subject}


# ---------- RFC 8292 (VAPID) + RFC 8291 (aes128gcm) 纯 cryptography 实现 ----------

def _build_vapid_headers(endpoint: str, private_pem: str, public_key_b64: str, subject: str) -> Dict[str, str]:
    parsed = urlparse(endpoint)
    aud = f"{parsed.scheme}://{parsed.netloc}"
    exp = int(time.time()) + 12 * 3600

    header = _b64url_encode(json.dumps({"typ": "JWT", "alg": "ES256"}, separators=(",", ":")).encode("utf-8"))
    claims = _b64url_encode(
        json.dumps({"aud": aud, "exp": exp, "sub": subject}, separators=(",", ":")).encode("utf-8")
    )
    signing_input = f"{header}.{claims}".encode("ascii")

    priv = serialization.load_pem_private_key(private_pem.encode("ascii"), password=None)
    der_sig = priv.sign(signing_input, ec.ECDSA(hashes.SHA256()))
    r_int, s_int = asym_utils.decode_dss_signature(der_sig)
    raw_sig = r_int.to_bytes(32, "big") + s_int.to_bytes(32, "big")
    jwt_token = f"{header}.{claims}.{_b64url_encode(raw_sig)}"

    return {
        "Authorization": f"vapid t={jwt_token}, k={public_key_b64}",
        "Crypto-Key": f"p256ecdsa={public_key_b64}",
    }


def encrypt_webpush_payload(payload_bytes: bytes, p256dh_b64: str, auth_b64: str) -> bytes:
    """RFC 8291 / RFC 8188 aes128gcm 加密，返回可直接作为 HTTP Body 的字节流。"""
    if not CRYPTO_AVAILABLE:
        raise RuntimeError("cryptography library is not available")

    ua_public_bytes = _b64url_decode(p256dh_b64)
    auth_secret = _b64url_decode(auth_b64)

    ua_public = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), ua_public_bytes)
    as_private = ec.generate_private_key(ec.SECP256R1())
    as_public_bytes = as_private.public_key().public_bytes(
        encoding=serialization.Encoding.X962,
        format=serialization.PublicFormat.UncompressedPoint,
    )

    ecdh_secret = as_private.exchange(ec.ECDH(), ua_public)
    key_info = b"WebPush: info\x00" + ua_public_bytes + as_public_bytes
    ikm = HKDF(
        algorithm=hashes.SHA256(),
        length=32,
        salt=auth_secret,
        info=key_info,
    ).derive(ecdh_secret)

    salt = secrets.token_bytes(16)
    cek = HKDF(
        algorithm=hashes.SHA256(),
        length=16,
        salt=salt,
        info=b"Content-Encoding: aes128gcm\x00",
    ).derive(ikm)
    nonce = HKDF(
        algorithm=hashes.SHA256(),
        length=12,
        salt=salt,
        info=b"Content-Encoding: nonce\x00",
    ).derive(ikm)

    # RFC 8188 单分片末尾分隔符 0x02
    plaintext = payload_bytes + b"\x02"
    ciphertext = AESGCM(cek).encrypt(nonce, plaintext, None)

    rs = 4096
    header = salt + struct.pack("!I", rs) + bytes([len(as_public_bytes)]) + as_public_bytes
    return header + ciphertext


def send_webpush(
    endpoint: str,
    p256dh: str,
    auth: str,
    payload: Dict[str, Any],
    vapid: Dict[str, str],
    ttl: int = DEFAULT_PUSH_TTL_SEC,
    timeout: int = 12,
) -> Tuple[bool, int, str]:
    """发送一条 Web Push 通知，返回 (ok, status_code, detail)。"""
    if not CRYPTO_AVAILABLE:
        return False, 0, "cryptography_missing"
    if not vapid.get("private_pem") or not vapid.get("public_key"):
        return False, 0, "vapid_not_configured"

    raw_body = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    encrypted = encrypt_webpush_payload(raw_body, p256dh, auth)
    headers = _build_vapid_headers(endpoint, vapid["private_pem"], vapid["public_key"], vapid["subject"])
    headers.update({
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        "TTL": str(max(60, int(ttl))),
        "Urgency": "normal",
    })

    if _requests is not None:
        try:
            resp = _requests.post(endpoint, data=encrypted, headers=headers, timeout=timeout)
            ok = 200 <= resp.status_code < 300
            return ok, resp.status_code, (resp.text or "")[:160]
        except Exception as e:
            return False, 0, str(e)[:160]

    req = urllib.request.Request(endpoint, data=encrypted, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            code = int(getattr(resp, "status", 201))
            return 200 <= code < 300, code, ""
    except urllib.error.HTTPError as e:
        try:
            msg = e.read().decode("utf-8", errors="ignore")[:160]
        except Exception:
            msg = str(e)[:160]
        return False, int(e.code), msg
    except Exception as e:
        return False, 0, str(e)[:160]


# ---------- 角色定制化软引导文案（覆盖官方 + 玩家上传新角色） ----------

def compute_card_hash(card: Dict[str, Any]) -> str:
    core = {
        "name": str(card.get("name") or ""),
        "type": str(card.get("type") or ""),
        "relation": str(card.get("relation") or ""),
        "tagline": str(card.get("tagline") or ""),
        "voice": str(card.get("voice") or "")[:300],
    }
    raw = json.dumps(core, ensure_ascii=False, sort_keys=True)
    return hashlib.sha1(raw.encode("utf-8")).hexdigest()[:16]


def build_fallback_soft_prompt(card: Dict[str, Any]) -> Dict[str, str]:
    """根据任意角色卡（含玩家自上传新角色）即时生成贴合人设的授权引导兜底文案。"""
    name = str(card.get("name") or "TA").strip()
    if name in OFFICIAL_SOFT_PROMPTS:
        return dict(OFFICIAL_SOFT_PROMPTS[name])

    ctype = str(card.get("type") or "companion").strip().lower()
    voice = str(card.get("voice") or "")
    relation = str(card.get("relation") or "")
    tagline = str(card.get("tagline") or "")
    blob = f"{voice} {relation} {tagline}"

    # 从 examples 里提取一句简短口吻样本（仅作参考，不硬塞长段）
    sample_preview = ""
    examples = card.get("examples") or []
    if isinstance(examples, list):
        for ex in examples:
            if isinstance(ex, dict):
                a = str(ex.get("a") or ex.get("assistant") or "").strip()
                a = re.sub(r"[（(][^）)]{1,40}[）)]", "", a).strip()
                a = re.split(r"[\n\r]+", a)[0].strip()
                if 8 <= len(a) <= 28:
                    sample_preview = a
                    break

    if any(k in blob for k in ("冷", "克制", "寡言", "疏离", "禁欲", "毒舌", "嘴硬")):
        return {
            "ask_line": "把提醒开一下，免得我回头找你的时候消息沉底了。",
            "preview_text": sample_preview or "忙完了没，回我一句。",
            "accept_label": "好，开了",
            "decline_label": "先不用",
            "confirm_push": "行，这边能响了，晚点再说。",
        }
    if any(k in blob for k in ("古", "书生", "大人", "公子", "姑娘", "江湖", "宫", "师尊", "剑")):
        return {
            "ask_line": "若得空，把传信提醒开着吧，往后我有事便好直接寻你。",
            "preview_text": sample_preview or "今日天色不错，你那边安好吗。",
            "accept_label": "好，开着",
            "decline_label": "暂且不用",
            "confirm_push": "信能送到了，不必急着回。",
        }
    if any(k in blob for k in ("粘人", "撒娇", "奶狗", "年下", "活泼", "话痨", "元气")):
        return {
            "ask_line": "把通知开着嘛，我想到你或者忙完的时候就可以直接来找你啦。",
            "preview_text": sample_preview or "在干嘛呀，突然想到你了。",
            "accept_label": "开着，来找我",
            "decline_label": "先不开",
            "confirm_push": "收到啦，以后我真会主动敲门的。",
        }
    if ctype == "story":
        return {
            "ask_line": "把消息提醒打开吧，之后这边有动静我好直接叫你。",
            "preview_text": sample_preview or "刚忙完一阵，你现在方便说话吗。",
            "accept_label": "好，打开",
            "decline_label": "先不用",
            "confirm_push": "通了，有事我会直接发你。",
        }
    return {
        "ask_line": "把通知栏提醒开着吧，我平时想到什么可以直接发你，不用老挂着页面等。",
        "preview_text": sample_preview or "刚歇下来，你今天过得怎么样。",
        "accept_label": "好，开着吧",
        "decline_label": "先不用",
        "confirm_push": "收到了就行，晚点再找你聊。",
    }


def build_soft_prompt_llm_messages(card: Dict[str, Any], source_text: str = "") -> List[Dict[str, str]]:
    """为玩家自建/上传的新角色生成一次性专属通知栏引导文案的 Prompt。"""
    name = str(card.get("name") or "角色")
    ctype = str(card.get("type") or "companion")
    relation = str(card.get("relation") or "")
    tagline = str(card.get("tagline") or "")
    voice = str(card.get("voice") or "")[:450]
    personality = card.get("personality") or []
    if isinstance(personality, list):
        personality_str = "；".join(str(x) for x in personality[:6])
    else:
        personality_str = str(personality)[:200]

    sys_prompt = (
        "你是角色口吻文案编剧。请严格按给定角色的说话风格、关系距离与时代背景，"
        "写出该角色邀请玩家开启「浏览器通知栏提醒」时的极简口语文案。\n"
        "硬性要求：\n"
        "1. 只输出一个合法 JSON 对象，不要任何解释或代码块标记。\n"
        "2. 必须包含 5 个字符串字段：ask_line（15~42字，角色自然开口让玩家开提醒）、"
        "preview_text（10~28字，模拟手机锁屏上该角色主动发来的一条日常消息）、"
        "accept_label（2~6字，玩家同意按钮）、decline_label（2~5字，玩家暂拒按钮）、"
        "confirm_push（8~24字，玩家刚点允许后角色发来的首条测试通知）。\n"
        "3. 像真人随手发聊天消息，不要客服腔，不要系统说明书口吻，不要括号动作旁白，不要堆砌感叹号。"
    )
    user_prompt = (
        f"角色名：{name}\n"
        f"类型：{ctype}\n"
        f"关系：{relation}\n"
        f"简介：{tagline}\n"
        f"性格：{personality_str}\n"
        f"说话风格：{voice}\n"
    )
    if source_text:
        user_prompt += f"人设摘录：{source_text[:400]}\n"
    return [
        {"role": "system", "content": sys_prompt},
        {"role": "user", "content": user_prompt},
    ]


def normalize_soft_prompt_json(raw: Any, fallback: Dict[str, str]) -> Dict[str, str]:
    if not isinstance(raw, dict):
        return dict(fallback)
    out = dict(fallback)
    limits = {
        "ask_line": (6, 65),
        "preview_text": (4, 42),
        "accept_label": (2, 10),
        "decline_label": (2, 8),
        "confirm_push": (4, 38),
    }
    for key, (mn, mx) in limits.items():
        val = str(raw.get(key) or "").strip()
        val = re.sub(r"\s+", " ", val)
        val = re.sub(r"[（(][^）)]{1,40}[）)]", "", val).strip()
        if mn <= len(val) <= mx:
            out[key] = val
    return out


# ---------- 主动发消息 Prompt 构造（去 AI 味、强人设、带记忆） ----------

def _local_now_str(tz_name: str) -> Tuple[datetime.datetime, str]:
    tz = None
    if ZoneInfo is not None:
        try:
            tz = ZoneInfo(tz_name or "Asia/Shanghai")
        except Exception:
            tz = ZoneInfo("Asia/Shanghai")
    dt = datetime.datetime.now(tz) if tz else datetime.datetime.now()
    weekdays = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"]
    wd = weekdays[dt.weekday()]
    return dt, f"{dt.strftime('%Y-%m-%d')} {wd} {dt.strftime('%H:%M')}"


def build_proactive_generation_messages(
    card: Dict[str, Any],
    memory: Optional[Dict[str, Any]],
    recent_messages: List[Dict[str, Any]],
    trigger_type: str,
    tz_name: str = "Asia/Shanghai",
    idle_hours: float = 0.0,
) -> List[Dict[str, str]]:
    """构造主动发消息的 LLM 输入，确保 12~35 字纯 IM 口语、贴人设、承接记忆。"""
    name = str(card.get("name") or "TA")
    ctype = str(card.get("type") or "companion").strip().lower()
    relation = str(card.get("relation") or "")
    voice = str(card.get("voice") or "")[:500]
    tagline = str(card.get("tagline") or "")
    bg = str(card.get("background") or "")[:600]

    _, now_str = _local_now_str(tz_name)
    trigger_desc = {
        "inactivity": f"距离你们上次聊天已经过去大约 {max(1, int(round(idle_hours)))} 小时，你顺手来找对方说一句。",
        "rhythm": "按当前时段自然冒个泡，像真人随手发的一条微信。",
        "manual_test": "玩家刚想体验你主动发消息的感觉，请立刻自然地发一条像刚想到对方时随手发的消息。",
    }.get(trigger_type, "你主动给对方发一条日常消息。")

    style_rule = (
        "只写纯聊天口语，绝对不要写括号动作、神态描写或环境旁白。"
        if ctype == "companion"
        else "优先写纯聊天短句，不写长段旁白，确保手机锁屏通知栏一眼能看完。"
    )

    sys_prompt = (
        f"你现在就是「{name}」，正在主动给对方发一条手机消息（会直接弹在对方手机通知栏里）。\n"
        f"角色简介：{tagline}\n"
        f"双方关系：{relation}\n"
        f"说话风格：{voice}\n"
        f"背景摘要：{bg}\n\n"
        "发送硬规则：\n"
        "1. 字数严格控制在 10 到 36 个汉字之间，只发一条完整短消息，不要换行拆多条。\n"
        f"2. {style_rule}\n"
        "3. 优先承接最近聊天里提到的事、对方的近况或当前时间点，给一个自然好接话的口子；不要像客服问候，不要总结过往，不要用套话。\n"
        "4. 直接输出消息正文，不要加引号，不要加角色名前缀。"
    )

    context_lines: List[str] = [f"当前当地时间：{now_str}", f"触发背景：{trigger_desc}"]
    if memory:
        summary = str(memory.get("summary") or "").strip()
        state = str(memory.get("state") or "").strip()
        if summary:
            context_lines.append(f"过往记忆摘要：{summary[:450]}")
        if state:
            context_lines.append(f"当前关系状态：{state[:200]}")

    if recent_messages:
        snippet = []
        for m in recent_messages[-8:]:
            role_label = "对方" if m.get("role") == "user" else name
            txt = str(m.get("content") or "").strip().replace("\n", " ")
            if txt:
                snippet.append(f"{role_label}：{txt[:120]}")
        if snippet:
            context_lines.append("最近几句聊天：\n" + "\n".join(snippet))
    else:
        context_lines.append("最近聊天：你们刚认识不久，还没有聊太多。")

    context_lines.append("请直接输出这一条要发到通知栏的消息正文：")
    return [
        {"role": "system", "content": sys_prompt},
        {"role": "user", "content": "\n\n".join(context_lines)},
    ]


def clean_proactive_text(raw: str, fallback: str) -> str:
    text = str(raw or "").strip()
    text = re.sub(r"^[\"'「『]+|[\"'」』]+$", "", text).strip()
    text = re.sub(r"^[^：:]{1,10}[：:]\s*", "", text).strip()
    text = re.split(r"[\r\n]+", text)[0].strip()
    if len(text) > 54:
        # 在句末或逗号处优雅截断
        cut = text[:50]
        m = re.search(r"[。！？!?，,][^。！？!?，,]*$", cut)
        text = cut[: m.start() + 1] if m and m.start() >= 12 else cut.rstrip("，,、 ")
    if len(text) < 4:
        return fallback
    return text


# ---------- 偏好管理与防打扰护栏 ----------

def get_user_prefs(conn: sqlite3.Connection, user_id: int) -> Dict[str, Any]:
    row = conn.execute("SELECT * FROM user_push_prefs WHERE user_id = ?", (user_id,)).fetchone()
    if not row:
        return {
            "enabled": True,
            "hide_preview": False,
            "quiet_start": "23:30",
            "quiet_end": "07:30",
            "timezone": "Asia/Shanghai",
        }
    return {
        "enabled": bool(row["enabled"]),
        "hide_preview": bool(row["hide_preview"]),
        "quiet_start": str(row["quiet_start"] or "23:30"),
        "quiet_end": str(row["quiet_end"] or "07:30"),
        "timezone": str(row["timezone"] or "Asia/Shanghai"),
    }


def upsert_user_prefs(conn: sqlite3.Connection, user_id: int, patch: Dict[str, Any], now: int) -> Dict[str, Any]:
    cur = get_user_prefs(conn, user_id)
    if "enabled" in patch:
        cur["enabled"] = bool(patch["enabled"])
    if "hide_preview" in patch:
        cur["hide_preview"] = bool(patch["hide_preview"])
    if "quiet_start" in patch and re.fullmatch(r"\d{2}:\d{2}", str(patch["quiet_start"])):
        cur["quiet_start"] = str(patch["quiet_start"])
    if "quiet_end" in patch and re.fullmatch(r"\d{2}:\d{2}", str(patch["quiet_end"])):
        cur["quiet_end"] = str(patch["quiet_end"])
    if "timezone" in patch and str(patch["timezone"]).strip():
        cur["timezone"] = str(patch["timezone"]).strip()[:64]
    conn.execute(
        """
        INSERT INTO user_push_prefs(user_id, enabled, hide_preview, quiet_start, quiet_end, timezone, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET
            enabled=excluded.enabled,
            hide_preview=excluded.hide_preview,
            quiet_start=excluded.quiet_start,
            quiet_end=excluded.quiet_end,
            timezone=excluded.timezone,
            updated_at=excluded.updated_at
        """,
        (
            user_id,
            1 if cur["enabled"] else 0,
            1 if cur["hide_preview"] else 0,
            cur["quiet_start"],
            cur["quiet_end"],
            cur["timezone"],
            now,
        ),
    )
    return cur


def get_persona_prefs(conn: sqlite3.Connection, persona_id: int, owner_id: int) -> Dict[str, Any]:
    row = conn.execute(
        "SELECT * FROM persona_proactive_prefs WHERE persona_id = ?",
        (persona_id,),
    ).fetchone()
    if not row:
        return {
            "persona_id": persona_id,
            "owner_id": owner_id,
            "enabled": True,
            "frequency": "normal",
            "prompt_card_hash": "",
            "soft_prompt_json": "",
            "unread_proactive_count": 0,
            "daily_sent_count": 0,
            "daily_sent_date": "",
            "last_sent_at": 0,
            "last_opened_at": 0,
            "next_allowed_at": 0,
        }
    return {
        "persona_id": int(row["persona_id"]),
        "owner_id": int(row["owner_id"]),
        "enabled": bool(row["enabled"]),
        "frequency": str(row["frequency"] or "normal"),
        "prompt_card_hash": str(row["prompt_card_hash"] or ""),
        "soft_prompt_json": str(row["soft_prompt_json"] or ""),
        "unread_proactive_count": int(row["unread_proactive_count"] or 0),
        "daily_sent_count": int(row["daily_sent_count"] or 0),
        "daily_sent_date": str(row["daily_sent_date"] or ""),
        "last_sent_at": int(row["last_sent_at"] or 0),
        "last_opened_at": int(row["last_opened_at"] or 0),
        "next_allowed_at": int(row["next_allowed_at"] or 0),
    }


def upsert_persona_prefs(
    conn: sqlite3.Connection, persona_id: int, owner_id: int, patch: Dict[str, Any], now: int
) -> Dict[str, Any]:
    cur = get_persona_prefs(conn, persona_id, owner_id)
    if "enabled" in patch:
        cur["enabled"] = bool(patch["enabled"])
    if "frequency" in patch and str(patch["frequency"]) in FREQUENCY_CONFIG:
        cur["frequency"] = str(patch["frequency"])
    conn.execute(
        """
        INSERT INTO persona_proactive_prefs(persona_id, owner_id, enabled, frequency, updated_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(persona_id) DO UPDATE SET
            enabled=excluded.enabled,
            frequency=excluded.frequency,
            updated_at=excluded.updated_at
        """,
        (persona_id, owner_id, 1 if cur["enabled"] else 0, cur["frequency"], now),
    )
    return cur


def save_soft_prompt_cache(
    conn: sqlite3.Connection, persona_id: int, owner_id: int, card_hash: str, soft_prompt: Dict[str, str], now: int
) -> None:
    payload = json.dumps(soft_prompt, ensure_ascii=False)
    conn.execute(
        """
        INSERT INTO persona_proactive_prefs(persona_id, owner_id, prompt_card_hash, soft_prompt_json, updated_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(persona_id) DO UPDATE SET
            prompt_card_hash=excluded.prompt_card_hash,
            soft_prompt_json=excluded.soft_prompt_json,
            updated_at=excluded.updated_at
        """,
        (persona_id, owner_id, card_hash, payload, now),
    )


def on_user_active(conn: sqlite3.Connection, persona_id: int, owner_id: int, now: int) -> None:
    """玩家发消息或点开通知栏后，清零该角色的未读熔断计数。"""
    conn.execute(
        """
        UPDATE persona_proactive_prefs
        SET unread_proactive_count = 0, last_opened_at = ?, next_allowed_at = 0, updated_at = ?
        WHERE persona_id = ? AND owner_id = ?
        """,
        (now, now, persona_id, owner_id),
    )


def on_persona_deleting(conn: sqlite3.Connection, persona_id: int) -> None:
    conn.execute("DELETE FROM persona_proactive_prefs WHERE persona_id = ?", (persona_id,))
    conn.execute("DELETE FROM proactive_logs WHERE persona_id = ?", (persona_id,))


def is_in_quiet_hours(dt: datetime.datetime, quiet_start: str, quiet_end: str) -> bool:
    try:
        sh, sm = [int(x) for x in quiet_start.split(":")]
        eh, em = [int(x) for x in quiet_end.split(":")]
    except Exception:
        return False
    cur_m = dt.hour * 60 + dt.minute
    start_m = sh * 60 + sm
    end_m = eh * 60 + em
    if start_m == end_m:
        return False
    if start_m < end_m:
        return start_m <= cur_m < end_m
    # 跨午夜（例如 23:30 - 07:30）
    return cur_m >= start_m or cur_m < end_m


def _deterministic_jitter_sec(persona_id: int, day_str: str) -> int:
    """按角色和日期产生 -20~+25 分钟的确定性抖动，避免整点闹钟感。"""
    h = hashlib.sha1(f"{persona_id}:{day_str}".encode("utf-8")).digest()
    val = int.from_bytes(h[:2], "big") % 2700  # 0..2699s
    return val - 1200  # -20min .. +25min


def evaluate_guardrails(
    user_prefs: Dict[str, Any],
    persona_prefs: Dict[str, Any],
    last_message_at: int,
    now: int,
) -> Tuple[bool, str]:
    """检查 5 道防打扰护栏，返回 (allowed, reason)。"""
    if not user_prefs.get("enabled", True):
        return False, "user_disabled"
    if not persona_prefs.get("enabled", True):
        return False, "persona_disabled"

    dt, _ = _local_now_str(str(user_prefs.get("timezone") or "Asia/Shanghai"))
    today = dt.strftime("%Y-%m-%d")

    if is_in_quiet_hours(dt, str(user_prefs.get("quiet_start") or "23:30"), str(user_prefs.get("quiet_end") or "07:30")):
        return False, "quiet_hours"

    if int(persona_prefs.get("next_allowed_at") or 0) > now:
        return False, "backoff_cooldown"

    if int(persona_prefs.get("unread_proactive_count") or 0) >= MAX_UNREAD_BEFORE_PAUSE:
        return False, "unread_circuit_breaker"

    freq = str(persona_prefs.get("frequency") or "normal")
    cfg = FREQUENCY_CONFIG.get(freq, FREQUENCY_CONFIG["normal"])
    daily_count = int(persona_prefs.get("daily_sent_count") or 0) if persona_prefs.get("daily_sent_date") == today else 0
    if daily_count >= cfg["daily_cap"]:
        return False, "daily_cap_reached"

    last_sent = int(persona_prefs.get("last_sent_at") or 0)
    if last_sent > 0 and (now - last_sent) < cfg["gap_min_sec"]:
        return False, "gap_too_short"

    if last_message_at <= 0:
        return False, "never_chatted"

    jitter = _deterministic_jitter_sec(int(persona_prefs.get("persona_id") or 0), today)
    effective_idle = max(3600, cfg["idle_min_sec"] + jitter)
    if (now - last_message_at) < effective_idle:
        return False, "recently_active"

    return True, "ok"


def record_proactive_sent(
    conn: sqlite3.Connection,
    owner_id: int,
    persona_id: int,
    trigger_type: str,
    message_id: int,
    preview_text: str,
    push_ok: bool,
    push_status: str,
    tz_name: str,
    now: int,
) -> None:
    dt, _ = _local_now_str(tz_name)
    today = dt.strftime("%Y-%m-%d")
    cur = get_persona_prefs(conn, persona_id, owner_id)
    daily_count = (cur["daily_sent_count"] + 1) if cur["daily_sent_date"] == today else 1
    unread_count = cur["unread_proactive_count"] + 1 if trigger_type != "manual_test" else cur["unread_proactive_count"]
    next_allowed = (now + BACKOFF_AFTER_UNREAD_SEC) if unread_count >= MAX_UNREAD_BEFORE_PAUSE else 0

    conn.execute(
        """
        INSERT INTO persona_proactive_prefs(
            persona_id, owner_id, unread_proactive_count, daily_sent_count, daily_sent_date,
            last_sent_at, next_allowed_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(persona_id) DO UPDATE SET
            unread_proactive_count=excluded.unread_proactive_count,
            daily_sent_count=excluded.daily_sent_count,
            daily_sent_date=excluded.daily_sent_date,
            last_sent_at=excluded.last_sent_at,
            next_allowed_at=excluded.next_allowed_at,
            updated_at=excluded.updated_at
        """,
        (persona_id, owner_id, unread_count, daily_count, today, now, next_allowed, now),
    )
    conn.execute(
        """
        INSERT INTO proactive_logs(owner_id, persona_id, trigger_type, message_id, preview_text, push_ok, push_status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (owner_id, persona_id, trigger_type, message_id, preview_text[:120], 1 if push_ok else 0, push_status[:80], now),
    )


def dispatch_push_to_user(
    conn: sqlite3.Connection,
    user_id: int,
    title: str,
    body: str,
    url: str,
    tag: str,
    icon: str = "/static/icon-192.png",
    ttl: int = DEFAULT_PUSH_TTL_SEC,
) -> Tuple[bool, str, int]:
    """向用户的所有活跃浏览器订阅发送推送，自动失活 404/410 订阅。"""
    vapid = ensure_vapid_keys(conn)
    user_prefs = get_user_prefs(conn, user_id)
    subs = conn.execute(
        "SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ? AND is_active = 1",
        (user_id,),
    ).fetchall()
    if not subs:
        return False, "no_active_subscription", 0

    display_body = "发来一条新消息" if user_prefs.get("hide_preview") else body
    payload = {
        "title": title,
        "body": display_body,
        "icon": icon or "/static/icon-192.png",
        "badge": "/static/icon-48.png",
        "url": url,
        "tag": tag,
    }

    sent_ok = 0
    last_status = "failed"
    now = int(time.time())
    for sub in subs:
        ok, code, detail = send_webpush(
            endpoint=str(sub["endpoint"]),
            p256dh=str(sub["p256dh"]),
            auth=str(sub["auth"]),
            payload=payload,
            vapid=vapid,
            ttl=ttl,
        )
        if ok:
            sent_ok += 1
            last_status = f"http_{code}"
            conn.execute(
                "UPDATE push_subscriptions SET fail_count = 0, updated_at = ? WHERE id = ?",
                (now, sub["id"]),
            )
        else:
            last_status = f"http_{code}:{detail[:40]}" if code else detail[:60]
            if code in (404, 410):
                conn.execute(
                    "UPDATE push_subscriptions SET is_active = 0, fail_count = fail_count + 1, updated_at = ? WHERE id = ?",
                    (now, sub["id"]),
                )
            else:
                conn.execute(
                    "UPDATE push_subscriptions SET fail_count = fail_count + 1, updated_at = ? WHERE id = ?",
                    (now, sub["id"]),
                )
    return sent_ok > 0, last_status, sent_ok
