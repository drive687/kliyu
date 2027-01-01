#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""跨领域 · 角色手机（查 TA 的手机）核心引擎 v1.0

职责：
1. 9 张 phone_* 表结构迁移 + ledger 手机幂等唯一索引；
2. 超时/崩溃预扣回收（读时 Lazy Reap + 后台定时清道夫，100% 退回悬挂 hold_cents）；
3. 整机一键补写（快照锁定、只退不补 MIN(actual, hold)、防并发单在途、反 AI 味 JSON 校验）；
4. 实时调模型吐槽（会话级次数与预算封顶、20s 冷却、单在途锁、4.5s 超时退款并无缝降级预埋反应）；
5. 点弹窗带回主聊天继续聊（幂等写入主会话 messages + 结构化语境锚点）；
6. 源消息编辑/删除/截断/重生成与角色删除时的同事务精准级联失效。
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import secrets
import sqlite3
import threading
import time
import traceback
from typing import Any, Callable, Dict, Iterable, List, Optional, Sequence, Tuple


PHONE_SCHEMA = """
CREATE TABLE IF NOT EXISTS phone_profiles (
    owner_id            INTEGER NOT NULL,
    persona_id          INTEGER PRIMARY KEY,
    theme_preset        TEXT    NOT NULL DEFAULT 'obsidian-silver',
    chat_wallpaper      TEXT    NOT NULL DEFAULT 'blueprint-night',
    pinned_chat_wall    TEXT    NOT NULL DEFAULT '',
    color_mode          TEXT    NOT NULL DEFAULT 'dark' CHECK(color_mode IN ('light', 'dark')),
    clock_weight        TEXT    NOT NULL DEFAULT 'regular' CHECK(clock_weight IN ('light', 'regular', 'bold')),
    card_finish         TEXT    NOT NULL DEFAULT 'obsidian',
    city_weather        TEXT    NOT NULL DEFAULT '晴 · 12°',
    lock_tagline        TEXT    NOT NULL DEFAULT '',
    bank_name           TEXT    NOT NULL DEFAULT '虚拟储蓄账户',
    bank_card_last4     TEXT    NOT NULL DEFAULT '0418',
    bank_currency       TEXT    NOT NULL DEFAULT 'CNY',
    bank_balance_minor  INTEGER NOT NULL DEFAULT 0,
    created_at          INTEGER NOT NULL,
    updated_at          INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS phone_state (
    owner_id            INTEGER NOT NULL,
    persona_id          INTEGER PRIMARY KEY,
    through_message_id  INTEGER NOT NULL DEFAULT 0,
    through_event_id    INTEGER NOT NULL DEFAULT 0,
    needs_refresh       INTEGER NOT NULL DEFAULT 0,
    updated_at          INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS phone_jobs (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id            INTEGER NOT NULL,
    persona_id          INTEGER NOT NULL,
    state               TEXT    NOT NULL CHECK(state IN ('pending', 'running', 'done', 'failed', 'void')),
    stage               TEXT    NOT NULL DEFAULT 'queued',
    attempt             INTEGER NOT NULL DEFAULT 0,
    next_at             INTEGER,
    expires_at          INTEGER NOT NULL,
    token               TEXT,
    lease_until         INTEGER,
    error_code          TEXT,
    quote_hash          TEXT    NOT NULL,
    quote_cents         INTEGER NOT NULL,
    hold_cents          INTEGER NOT NULL,
    actual_cents        INTEGER NOT NULL DEFAULT 0,
    charged_cents       INTEGER NOT NULL DEFAULT 0,
    refunded_cents      INTEGER NOT NULL DEFAULT 0,
    base_message_id     INTEGER NOT NULL DEFAULT 0,
    base_event_id       INTEGER NOT NULL DEFAULT 0,
    created_at          INTEGER NOT NULL,
    started_at          INTEGER,
    finished_at         INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_phone_jobs_inflight
    ON phone_jobs(persona_id)
    WHERE state IN ('pending', 'running');
CREATE INDEX IF NOT EXISTS idx_phone_jobs_reap
    ON phone_jobs(state, expires_at, lease_until)
    WHERE state IN ('pending', 'running');

CREATE TABLE IF NOT EXISTS phone_items (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id            INTEGER NOT NULL,
    persona_id          INTEGER NOT NULL,
    module              TEXT    NOT NULL CHECK(module IN ('memo', 'search', 'bank_tx', 'shop_item')),
    job_id              INTEGER NOT NULL,
    seq                 INTEGER NOT NULL,
    title               TEXT    NOT NULL,
    body                TEXT    NOT NULL DEFAULT '',
    meta_json           TEXT    NOT NULL DEFAULT '{}',
    display_at          INTEGER NOT NULL,
    event_id            INTEGER,
    event_rev           INTEGER,
    created_at          INTEGER NOT NULL,
    UNIQUE(job_id, module, seq)
);
CREATE INDEX IF NOT EXISTS idx_phone_items_feed
    ON phone_items(persona_id, module, display_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_phone_items_event
    ON phone_items(persona_id, event_id, event_rev)
    WHERE event_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS phone_contacts (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id            INTEGER NOT NULL,
    persona_id          INTEGER NOT NULL,
    contact_key         TEXT    NOT NULL,
    name                TEXT    NOT NULL,
    relation_tag        TEXT    NOT NULL,
    is_group            INTEGER NOT NULL DEFAULT 0,
    avatar_tone         TEXT    NOT NULL DEFAULT 'blue',
    last_message_at     INTEGER NOT NULL DEFAULT 0,
    last_preview        TEXT    NOT NULL DEFAULT '',
    unread_count        INTEGER NOT NULL DEFAULT 0,
    created_at          INTEGER NOT NULL,
    UNIQUE(persona_id, contact_key)
);
CREATE INDEX IF NOT EXISTS idx_phone_contacts_list
    ON phone_contacts(persona_id, last_message_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS phone_chat_messages (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id            INTEGER NOT NULL,
    persona_id          INTEGER NOT NULL,
    contact_id          INTEGER NOT NULL REFERENCES phone_contacts(id) ON DELETE CASCADE,
    job_id              INTEGER NOT NULL,
    seq                 INTEGER NOT NULL,
    sender_role         TEXT    NOT NULL CHECK(sender_role IN ('persona', 'other', 'system')),
    sender_name         TEXT    NOT NULL DEFAULT '',
    msg_type            TEXT    NOT NULL DEFAULT 'text' CHECK(msg_type IN ('text', 'image_desc', 'transfer_mock', 'recalled')),
    content             TEXT    NOT NULL,
    display_at          INTEGER NOT NULL,
    created_at          INTEGER NOT NULL,
    UNIQUE(job_id, contact_id, seq)
);
CREATE INDEX IF NOT EXISTS idx_phone_chat_msgs_thread
    ON phone_chat_messages(contact_id, display_at ASC, id ASC);

CREATE TABLE IF NOT EXISTS phone_live_sessions (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id            INTEGER NOT NULL,
    persona_id          INTEGER NOT NULL,
    live_enabled        INTEGER NOT NULL DEFAULT 1,
    per_call_cap_cents  INTEGER NOT NULL,
    max_live_count      INTEGER NOT NULL DEFAULT 4,
    used_live_count     INTEGER NOT NULL DEFAULT 0,
    max_budget_cents    INTEGER NOT NULL,
    spent_cents         INTEGER NOT NULL DEFAULT 0,
    last_triggered_at   INTEGER NOT NULL DEFAULT 0,
    expires_at          INTEGER NOT NULL,
    created_at          INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_phone_live_sessions_active
    ON phone_live_sessions(persona_id, expires_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS phone_reactions (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id            INTEGER NOT NULL,
    persona_id          INTEGER NOT NULL,
    source_mode         TEXT    NOT NULL CHECK(source_mode IN ('prebaked', 'live')),
    job_id              INTEGER,
    session_id          INTEGER,
    state               TEXT    NOT NULL CHECK(state IN ('pending', 'ready', 'failed')),
    trigger_type        TEXT    NOT NULL CHECK(trigger_type IN ('unlock', 'module_open', 'item_open', 'contact_open', 'bank_balance', 'shop_cart')),
    target_module       TEXT    NOT NULL DEFAULT '',
    target_id           INTEGER,
    target_summary      TEXT    NOT NULL DEFAULT '',
    popup_text          TEXT    NOT NULL DEFAULT '',
    tone_tag            TEXT    NOT NULL DEFAULT '',
    hold_cents          INTEGER NOT NULL DEFAULT 0,
    actual_cents        INTEGER NOT NULL DEFAULT 0,
    charged_cents       INTEGER NOT NULL DEFAULT 0,
    refunded_cents      INTEGER NOT NULL DEFAULT 0,
    triggered_at        INTEGER,
    handoff_message_id  INTEGER,
    handed_off_at       INTEGER,
    created_at          INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_phone_live_reaction_inflight
    ON phone_reactions(persona_id)
    WHERE source_mode = 'live' AND state = 'pending';
CREATE INDEX IF NOT EXISTS idx_phone_reactions_prebaked
    ON phone_reactions(persona_id, trigger_type, target_module, target_id)
    WHERE source_mode = 'prebaked' AND state = 'ready' AND triggered_at IS NULL;

CREATE TABLE IF NOT EXISTS phone_item_sources (
    entity_type         TEXT    NOT NULL CHECK(entity_type IN ('item', 'chat_msg', 'reaction')),
    entity_id           INTEGER NOT NULL,
    message_id          INTEGER NOT NULL,
    PRIMARY KEY(entity_type, entity_id, message_id)
);
CREATE INDEX IF NOT EXISTS idx_phone_sources_msg ON phone_item_sources(message_id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ledger_phone_ref
    ON ledger(kind, ref)
    WHERE kind IN ('phone', 'phone_live') AND ref <> '';
"""


THEME_PRESETS: Dict[str, Dict[str, str]] = {
    "obsidian-silver": {
        "color_mode": "dark",
        "clock_weight": "light",
        "card_finish": "obsidian",
        "default_chat_wall": "blueprint-night",
    },
    "morning-blossom": {
        "color_mode": "light",
        "clock_weight": "bold",
        "card_finish": "pearl",
        "default_chat_wall": "camellia-paper",
    },
    "warm-titanium": {
        "color_mode": "light",
        "clock_weight": "regular",
        "card_finish": "titanium",
        "default_chat_wall": "journal-grid",
    },
    "cobalt-silk": {
        "color_mode": "dark",
        "clock_weight": "regular",
        "card_finish": "titanium",
        "default_chat_wall": "midnight-sea",
    },
    "forest-mist": {
        "color_mode": "dark",
        "clock_weight": "light",
        "card_finish": "obsidian",
        "default_chat_wall": "concrete-calm",
    },
}

VALID_CHAT_WALLPAPERS = {
    "blueprint-night",
    "concrete-calm",
    "midnight-sea",
    "camellia-paper",
    "snow-cloud",
    "journal-grid",
}

VALID_AVATAR_TONES = {"blue", "green", "orange", "purple", "rose", "slate", "teal", "amber"}

VALID_TRIGGER_TYPES = {
    "unlock",
    "module_open",
    "item_open",
    "contact_open",
    "bank_balance",
    "shop_cart",
}

# 整机补写输出上限与耗时/租约配置（支持环境变量覆盖以便自动化测试快速验证）
PHONE_JOB_OUTPUT_TOKENS = 2800
PHONE_LIVE_REACTION_OUTPUT_TOKENS = 120
PHONE_JOB_LEASE_SEC = int(os.environ.get("KY_PHONE_LEASE_SEC") or "90")
PHONE_JOB_TTL_SEC = int(os.environ.get("KY_PHONE_JOB_TTL_SEC") or "180")
PHONE_LIVE_PENDING_TTL_SEC = int(os.environ.get("KY_PHONE_LIVE_TTL_SEC") or "15")
PHONE_REACTION_COOLDOWN_SEC = int(os.environ.get("KY_PHONE_REACTION_COOLDOWN_SEC") or "20")
PHONE_LIVE_MAX_COUNT = 4
PHONE_LIVE_SESSION_TTL_SEC = 1800
PHONE_LIVE_UPSTREAM_TIMEOUT_SEC = float(os.environ.get("KY_PHONE_LIVE_TIMEOUT_SEC") or "4.5")


def init_phone_schema(conn: sqlite3.Connection) -> None:
    conn.executescript(PHONE_SCHEMA)
    mcols = {r[1] for r in conn.execute("PRAGMA table_info(messages)").fetchall()}
    if "meta_json" not in mcols:
        conn.execute("ALTER TABLE messages ADD COLUMN meta_json TEXT NOT NULL DEFAULT ''")


def _clean(val: Any, limit: int = 0) -> str:
    s = str(val if val is not None else "").replace("\x00", "").strip()
    if limit > 0 and len(s) > limit:
        s = s[:limit].rstrip()
    return s


def _table_exists(conn: sqlite3.Connection, table_name: str) -> bool:
    row = conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ? LIMIT 1",
        (table_name,),
    ).fetchone()
    return row is not None


def _contact_events_watermark(conn: sqlite3.Connection, pid: int) -> Tuple[int, Dict[int, int]]:
    """兼容尚未建表的主动来信 contact_events；若已建表则读取最大 id 与各事件 current_rev。"""
    if not _table_exists(conn, "contact_events"):
        return 0, {}
    try:
        cols = {r[1] for r in conn.execute("PRAGMA table_info(contact_events)").fetchall()}
        if "id" not in cols or "persona_id" not in cols:
            return 0, {}
        max_id = int(
            conn.execute(
                "SELECT COALESCE(MAX(id), 0) FROM contact_events WHERE persona_id = ?",
                (pid,),
            ).fetchone()[0]
        )
        rev_map: Dict[int, int] = {}
        if "current_rev" in cols:
            for r in conn.execute(
                "SELECT id, current_rev FROM contact_events WHERE persona_id = ?",
                (pid,),
            ).fetchall():
                rev_map[int(r["id"])] = int(r["current_rev"] or 0)
        return max_id, rev_map
    except Exception:
        return 0, {}


def _contact_events_for_prompt(conn: sqlite3.Connection, pid: int, base_event_id: int) -> List[Dict[str, Any]]:
    if base_event_id <= 0 or not _table_exists(conn, "contact_events"):
        return []
    try:
        rows = conn.execute(
            "SELECT * FROM contact_events WHERE persona_id = ? AND id <= ? ORDER BY id DESC LIMIT 8",
            (pid, base_event_id),
        ).fetchall()
        out: List[Dict[str, Any]] = []
        for r in rows:
            d = dict(r)
            out.append({
                "id": int(d.get("id") or 0),
                "current_rev": int(d.get("current_rev") or 1),
                "title": _clean(d.get("title") or d.get("topic") or d.get("summary") or "", 80),
                "when": _clean(d.get("scheduled_at") or d.get("window_text") or "", 60),
            })
        return out
    except Exception:
        return []


def _phone_voice_anchor(card: Dict[str, Any], limit: int = 2) -> str:
    """0.12.152：给手机的生成/实时吐槽带上角色自己的两句原口吻，只学语感不照抄。"""
    examples = card.get("examples") if isinstance(card.get("examples"), list) else []
    lines: List[str] = []
    for ex in examples[:limit]:
        if isinstance(ex, dict):
            txt = _clean(ex.get("assistant"), 130)
        elif isinstance(ex, str):
            txt = _clean(ex, 130)
        else:
            txt = ""
        if txt:
            lines.append("- " + txt.replace("\n", " "))
    if not lines:
        return ""
    return "\n【角色自己的口吻样本（只学语感与节奏，不许照抄或复述）】\n" + "\n".join(lines)

def infer_default_theme(card: Dict[str, Any], persona_id: int) -> Tuple[str, str]:
    """按角色性别/气质给一个高辨识度默认 Apple 主题与专属聊天背景。"""
    gender = _clean(card.get("gender"), 20)
    blob = " ".join([
        _clean(card.get("name"), 40),
        _clean(card.get("tagline"), 120),
        " ".join(card.get("personality") or []),
        _clean(card.get("background"), 300),
    ])
    if any(k in gender for k in ("女", "female", "Female", "F")):
        if any(k in blob for k in ("冷", "御", "杀", "夜", "黑", "暗", "总裁", "高岭")):
            return "cobalt-silk", "midnight-sea"
        if any(k in blob for k in ("书", "温", "知性", "茶", "木", "医", "师")):
            return "warm-titanium", "journal-grid"
        return "morning-blossom", "camellia-paper"
    if any(k in blob for k in ("温", "阳光", "少年", "奶", "甜", "犬", "暖", "花", "画")):
        return "warm-titanium", "snow-cloud"
    if any(k in blob for k in ("森", "医", "茶", "古", "山", "松", "静")):
        return "forest-mist", "concrete-calm"
    choices = [
        ("obsidian-silver", "blueprint-night"),
        ("cobalt-silk", "midnight-sea"),
        ("forest-mist", "concrete-calm"),
    ]
    return choices[persona_id % len(choices)]


def reap_expired_phone_holds(conn: sqlite3.Connection, now: Optional[int] = None) -> int:
    """惰性 + 定时双用清道夫：把超时悬挂的整机任务或实时吐槽原子转 failed 并全额退回预扣。"""
    ts = int(now if now is not None else time.time())
    reaped = 0

    stale_jobs = conn.execute(
        """
        SELECT id, owner_id, hold_cents
          FROM phone_jobs
         WHERE state IN ('pending', 'running')
           AND (
                expires_at <= ?
                OR (state = 'running' AND lease_until IS NOT NULL AND lease_until <= ?)
           )
        """,
        (ts, ts),
    ).fetchall()
    for j in stale_jobs:
        jid = int(j["id"])
        hold = max(0, int(j["hold_cents"] or 0))
        cur = conn.execute(
            """
            UPDATE phone_jobs
               SET state = 'failed',
                   error_code = 'lease_expired',
                   charged_cents = 0,
                   refunded_cents = hold_cents,
                   finished_at = ?
             WHERE id = ? AND state IN ('pending', 'running')
            """,
            (ts, jid),
        )
        if cur.rowcount == 1:
            if hold > 0:
                conn.execute(
                    "UPDATE users SET balance_cents = balance_cents + ? WHERE id = ?",
                    (hold, int(j["owner_id"])),
                )
            reaped += 1

    stale_live = conn.execute(
        """
        SELECT id, owner_id, hold_cents
          FROM phone_reactions
         WHERE source_mode = 'live'
           AND state = 'pending'
           AND created_at + ? <= ?
        """,
        (PHONE_LIVE_PENDING_TTL_SEC, ts),
    ).fetchall()
    for r in stale_live:
        rid = int(r["id"])
        hold = max(0, int(r["hold_cents"] or 0))
        cur = conn.execute(
            """
            UPDATE phone_reactions
               SET state = 'failed',
                   charged_cents = 0,
                   refunded_cents = hold_cents
             WHERE id = ? AND source_mode = 'live' AND state = 'pending'
            """,
            (rid,),
        )
        if cur.rowcount == 1:
            if hold > 0:
                conn.execute(
                    "UPDATE users SET balance_cents = balance_cents + ? WHERE id = ?",
                    (hold, int(r["owner_id"])),
                )
            reaped += 1

    return reaped


def on_messages_mutated(
    conn: sqlite3.Connection,
    persona_id: int,
    owner_id: int,
    affected_message_ids: Sequence[int],
    clear_all: bool = False,
) -> None:
    """当主聊天消息被编辑、删除、截断或重新生成时，在同一事务内精准清理引用条目并作废在途任务。"""
    mids = sorted({int(x) for x in affected_message_ids if int(x or 0) > 0})
    if not mids and not clear_all:
        return
    ts = int(time.time())
    min_mid = mids[0] if mids else 0

    # 1. 作废快照包含被改动消息的在途 phone_jobs，并全额退回 hold_cents
    if clear_all:
        inflight = conn.execute(
            "SELECT id, owner_id, hold_cents FROM phone_jobs "
            "WHERE persona_id = ? AND state IN ('pending', 'running')",
            (persona_id,),
        ).fetchall()
    else:
        inflight = conn.execute(
            "SELECT id, owner_id, hold_cents FROM phone_jobs "
            "WHERE persona_id = ? AND state IN ('pending', 'running') AND base_message_id >= ?",
            (persona_id, min_mid),
        ).fetchall()
    for j in inflight:
        cur = conn.execute(
            """
            UPDATE phone_jobs
               SET state = 'void',
                   error_code = 'source_mutated',
                   charged_cents = 0,
                   refunded_cents = hold_cents,
                   finished_at = ?
             WHERE id = ? AND state IN ('pending', 'running')
            """,
            (ts, int(j["id"])),
        )
        if cur.rowcount == 1 and int(j["hold_cents"] or 0) > 0:
            conn.execute(
                "UPDATE users SET balance_cents = balance_cents + ? WHERE id = ?",
                (int(j["hold_cents"]), int(j["owner_id"])),
            )

    if clear_all:
        conn.execute("DELETE FROM phone_items WHERE persona_id = ?", (persona_id,))
        conn.execute("DELETE FROM phone_chat_messages WHERE persona_id = ?", (persona_id,))
        conn.execute("DELETE FROM phone_reactions WHERE persona_id = ? AND source_mode = 'prebaked'", (persona_id,))
        conn.execute(
            "UPDATE phone_state SET through_message_id = 0, needs_refresh = 0, updated_at = ? WHERE persona_id = ?",
            (ts, persona_id),
        )
        return

    # 2. 通过 phone_item_sources 索引表 O(log N) 定位受影响的条目/生活圈消息/预埋反应
    removed_any = False
    for i in range(0, len(mids), 200):
        chunk = mids[i:i + 200]
        marks = ",".join("?" for _ in chunk)
        src_rows = conn.execute(
            f"SELECT entity_type, entity_id FROM phone_item_sources WHERE message_id IN ({marks})",
            chunk,
        ).fetchall()
        if not src_rows:
            continue
        item_ids = [int(r["entity_id"]) for r in src_rows if r["entity_type"] == "item"]
        cmsg_ids = [int(r["entity_id"]) for r in src_rows if r["entity_type"] == "chat_msg"]
        reac_ids = [int(r["entity_id"]) for r in src_rows if r["entity_type"] == "reaction"]

        if item_ids:
            imarks = ",".join("?" for _ in item_ids)
            rc = conn.execute(
                f"DELETE FROM phone_items WHERE persona_id = ? AND id IN ({imarks})",
                [persona_id] + item_ids,
            ).rowcount
            if rc > 0:
                removed_any = True
            conn.execute(
                f"DELETE FROM phone_item_sources WHERE entity_type = 'item' AND entity_id IN ({imarks})",
                item_ids,
            )
        if cmsg_ids:
            cmarks = ",".join("?" for _ in cmsg_ids)
            rc = conn.execute(
                f"DELETE FROM phone_chat_messages WHERE persona_id = ? AND id IN ({cmarks})",
                [persona_id] + cmsg_ids,
            ).rowcount
            if rc > 0:
                removed_any = True
            conn.execute(
                f"DELETE FROM phone_item_sources WHERE entity_type = 'chat_msg' AND entity_id IN ({cmarks})",
                cmsg_ids,
            )
        if reac_ids:
            rmarks = ",".join("?" for _ in reac_ids)
            conn.execute(
                f"DELETE FROM phone_reactions WHERE persona_id = ? AND source_mode = 'prebaked' AND id IN ({rmarks})",
                [persona_id] + reac_ids,
            )
            conn.execute(
                f"DELETE FROM phone_item_sources WHERE entity_type = 'reaction' AND entity_id IN ({rmarks})",
                reac_ids,
            )
        conn.execute(f"DELETE FROM phone_item_sources WHERE message_id IN ({marks})", chunk)

    # 同步刷新各联系人的最近消息预览
    if removed_any:
        _refresh_contact_previews(conn, persona_id)

    # 3. 若该角色已建过 phone_state 且被改动的消息处于已读水位内（如编辑旧消息），置 needs_refresh = 1
    st = conn.execute(
        "SELECT through_message_id FROM phone_state WHERE persona_id = ?",
        (persona_id,),
    ).fetchone()
    if st and (removed_any or min_mid <= int(st["through_message_id"] or 0)):
        conn.execute(
            "UPDATE phone_state SET needs_refresh = 1, updated_at = ? WHERE persona_id = ?",
            (ts, persona_id),
        )


def on_persona_deleting(conn: sqlite3.Connection, persona_id: int, owner_id: int) -> None:
    """删除角色前同一事务内退回所有在途预扣，并级联清空 phone_* 数据。"""
    ts = int(time.time())
    inflight_jobs = conn.execute(
        "SELECT id, owner_id, hold_cents FROM phone_jobs "
        "WHERE persona_id = ? AND state IN ('pending', 'running')",
        (persona_id,),
    ).fetchall()
    for j in inflight_jobs:
        hold = max(0, int(j["hold_cents"] or 0))
        cur = conn.execute(
            "UPDATE phone_jobs SET state = 'void', error_code = 'persona_deleted', "
            "charged_cents = 0, refunded_cents = hold_cents, finished_at = ? "
            "WHERE id = ? AND state IN ('pending', 'running')",
            (ts, int(j["id"])),
        )
        if cur.rowcount == 1 and hold > 0:
            conn.execute(
                "UPDATE users SET balance_cents = balance_cents + ? WHERE id = ?",
                (hold, int(j["owner_id"])),
            )

    inflight_live = conn.execute(
        "SELECT id, owner_id, hold_cents FROM phone_reactions "
        "WHERE persona_id = ? AND source_mode = 'live' AND state = 'pending'",
        (persona_id,),
    ).fetchall()
    for r in inflight_live:
        hold = max(0, int(r["hold_cents"] or 0))
        cur = conn.execute(
            "UPDATE phone_reactions SET state = 'failed', charged_cents = 0, refunded_cents = hold_cents "
            "WHERE id = ? AND state = 'pending'",
            (int(r["id"]),),
        )
        if cur.rowcount == 1 and hold > 0:
            conn.execute(
                "UPDATE users SET balance_cents = balance_cents + ? WHERE id = ?",
                (hold, int(r["owner_id"])),
            )

    # 清理关联索引与全部 phone_* 表
    conn.execute(
        "DELETE FROM phone_item_sources WHERE (entity_type = 'item' AND entity_id IN "
        "(SELECT id FROM phone_items WHERE persona_id = ?)) "
        "OR (entity_type = 'chat_msg' AND entity_id IN "
        "(SELECT id FROM phone_chat_messages WHERE persona_id = ?)) "
        "OR (entity_type = 'reaction' AND entity_id IN "
        "(SELECT id FROM phone_reactions WHERE persona_id = ?))",
        (persona_id, persona_id, persona_id),
    )
    conn.execute("DELETE FROM phone_chat_messages WHERE persona_id = ?", (persona_id,))
    conn.execute("DELETE FROM phone_contacts WHERE persona_id = ?", (persona_id,))
    conn.execute("DELETE FROM phone_items WHERE persona_id = ?", (persona_id,))
    conn.execute("DELETE FROM phone_reactions WHERE persona_id = ?", (persona_id,))
    conn.execute("DELETE FROM phone_live_sessions WHERE persona_id = ?", (persona_id,))
    conn.execute("DELETE FROM phone_jobs WHERE persona_id = ?", (persona_id,))
    conn.execute("DELETE FROM phone_state WHERE persona_id = ?", (persona_id,))
    conn.execute("DELETE FROM phone_profiles WHERE persona_id = ?", (persona_id,))


def _refresh_contact_previews(conn: sqlite3.Connection, persona_id: int) -> None:
    contacts = conn.execute(
        "SELECT id FROM phone_contacts WHERE persona_id = ?", (persona_id,)
    ).fetchall()
    for c in contacts:
        cid = int(c["id"])
        last = conn.execute(
            "SELECT content, display_at FROM phone_chat_messages "
            "WHERE contact_id = ? ORDER BY display_at DESC, id DESC LIMIT 1",
            (cid,),
        ).fetchone()
        if last:
            conn.execute(
                "UPDATE phone_contacts SET last_preview = ?, last_message_at = ? WHERE id = ?",
                (_clean(last["content"], 80), int(last["display_at"] or 0), cid),
            )
        else:
            conn.execute(
                "UPDATE phone_contacts SET last_preview = '', unread_count = 0 WHERE id = ?",
                (cid,),
            )


def _real_chat_max_message_id(conn: sqlite3.Connection, persona_id: int) -> int:
    """取主会话最大消息 id（忽略来自点击手机弹窗 handoff 的回灌消息，避免刚回灌就立刻误报手机有新内容）。"""
    rows = conn.execute(
        "SELECT id, meta_json FROM messages WHERE persona_id = ? ORDER BY id DESC LIMIT 30",
        (persona_id,),
    ).fetchall()
    for r in rows:
        meta_raw = str(r["meta_json"] or "").strip()
        if meta_raw:
            try:
                meta = json.loads(meta_raw)
                if isinstance(meta, dict) and meta.get("source") == "phone_reaction":
                    continue
            except Exception:
                pass
        return int(r["id"])
    row = conn.execute(
        "SELECT COALESCE(MAX(id), 0) FROM messages WHERE persona_id = ? AND (meta_json = '' OR meta_json NOT LIKE '%\"phone_reaction\"%')",
        (persona_id,),
    ).fetchone()
    return int(row[0] or 0)


def check_has_updates(conn: sqlite3.Connection, persona_id: int) -> Tuple[bool, int, int, Dict[int, int]]:
    """4 条廉价 DB 判定：是否有新内容可补写（不调用模型）。
    返回 (has_updates, base_message_id, base_event_id, event_rev_map)。
    """
    base_msg_id = _real_chat_max_message_id(conn, persona_id)
    base_evt_id, rev_map = _contact_events_watermark(conn, persona_id)
    st = conn.execute(
        "SELECT through_message_id, through_event_id, needs_refresh FROM phone_state WHERE persona_id = ?",
        (persona_id,),
    ).fetchone()
    if not st:
        return True, base_msg_id, base_evt_id, rev_map

    if int(st["needs_refresh"] or 0) == 1:
        return True, base_msg_id, base_evt_id, rev_map
    if base_msg_id > int(st["through_message_id"] or 0):
        return True, base_msg_id, base_evt_id, rev_map
    if base_evt_id > int(st["through_event_id"] or 0):
        return True, base_msg_id, base_evt_id, rev_map

    # 条件 3：按 event_id 聚合比较 MAX(event_rev) < contact_events.current_rev（无永久死循环）
    if rev_map:
        ev_rows = conn.execute(
            """
            SELECT event_id, MAX(COALESCE(event_rev, 0)) AS max_rev
              FROM phone_items
             WHERE persona_id = ? AND event_id IS NOT NULL
             GROUP BY event_id
            """,
            (persona_id,),
        ).fetchall()
        for r in ev_rows:
            eid = int(r["event_id"])
            if eid in rev_map and rev_map[eid] > int(r["max_rev"] or 0):
                return True, base_msg_id, base_evt_id, rev_map

    return False, base_msg_id, base_evt_id, rev_map


def is_phone_initialized(conn: sqlite3.Connection, persona_id: int) -> bool:
    row = conn.execute(
        "SELECT 1 FROM phone_state WHERE persona_id = ? LIMIT 1",
        (persona_id,),
    ).fetchone()
    return row is not None


def compute_phone_quotes(
    conn: sqlite3.Connection,
    persona_row: sqlite3.Row,
    card: Dict[str, Any],
    model: str,
    approx_tokens_fn: Callable[[str], int],
    token_cost_cents_fn: Callable[..., int],
    max_tokens_floor_fn: Callable[[str, int], int],
) -> Tuple[Dict[str, Any], Dict[str, Any], bool]:
    """计算整机补写报价上限 + 实时吐槽单次/会话封顶报价（只由服务端计算）。"""
    pid = int(persona_row["id"])
    initialized = is_phone_initialized(conn, pid)
    has_updates, base_msg_id, base_evt_id, _ = check_has_updates(conn, pid)

    st = conn.execute(
        "SELECT through_message_id FROM phone_state WHERE persona_id = ?", (pid,)
    ).fetchone()
    since_id = int(st["through_message_id"] or 0) if st else 0

    msg_rows = conn.execute(
        "SELECT content FROM messages WHERE persona_id = ? AND id > ? AND id <= ? ORDER BY id DESC LIMIT 40",
        (pid, since_id, base_msg_id),
    ).fetchall()
    chat_chars = sum(len(str(r["content"] or "")) for r in msg_rows)
    card_text = json.dumps(card, ensure_ascii=False)
    source_excerpt = str(persona_row["source_text"] or "")[:2400]
    mem_row = conn.execute(
        "SELECT summary, state, facts FROM memories WHERE persona_id = ?", (pid,)
    ).fetchone()
    mem_text = ""
    if mem_row:
        mem_text = f"{mem_row['summary']} {mem_row['state']} {mem_row['facts']}"

    prompt_est = (
        approx_tokens_fn(card_text)
        + approx_tokens_fn(source_excerpt)
        + approx_tokens_fn(mem_text)
        + max(300, chat_chars)
        + 1400  # 固定 schema 指令与既有条目去重摘要开销
    )
    out_budget = max_tokens_floor_fn(model, PHONE_JOB_OUTPUT_TOKENS if not initialized else 1900)
    max_cents = max(1, int(token_cost_cents_fn(model, prompt_est, out_budget)))

    raw_sig = f"{pid}:{model}:{int(initialized)}:{base_msg_id}:{base_evt_id}:{max_cents}"
    quote_hash = hashlib.sha256(raw_sig.encode("utf-8")).hexdigest()[:20]

    job_quote = {
        "max_cents": max_cents,
        "quote_hash": quote_hash,
        "model": model,
        "base_message_id": base_msg_id,
        "base_event_id": base_evt_id,
        "mode": "initial" if not initialized else "incremental",
    }

    live_out_budget = max_tokens_floor_fn(model, PHONE_LIVE_REACTION_OUTPUT_TOKENS)
    live_per_call = max(1, int(token_cost_cents_fn(model, 1600, live_out_budget)))
    live_quote = {
        "per_call_cap_cents": live_per_call,
        "max_live_count": PHONE_LIVE_MAX_COUNT,
        "max_budget_cents": live_per_call * PHONE_LIVE_MAX_COUNT,
        "cooldown_sec": PHONE_REACTION_COOLDOWN_SEC,
    }
    return job_quote, live_quote, has_updates


def job_payload(row: sqlite3.Row) -> Dict[str, Any]:
    return {
        "id": int(row["id"]),
        "persona_id": int(row["persona_id"]),
        "state": str(row["state"]),
        "stage": str(row["stage"] or "queued"),
        "error_code": str(row["error_code"] or ""),
        "quote_cents": int(row["quote_cents"] or 0),
        "hold_cents": int(row["hold_cents"] or 0),
        "charged_cents": int(row["charged_cents"] or 0),
        "refunded_cents": int(row["refunded_cents"] or 0),
        "base_message_id": int(row["base_message_id"] or 0),
        "created_at": int(row["created_at"] or 0),
        "started_at": int(row["started_at"] or 0),
        "finished_at": int(row["finished_at"] or 0),
    }


def profile_payload(conn: sqlite3.Connection, persona_id: int, owner_id: int, card: Dict[str, Any]) -> Dict[str, Any]:
    row = conn.execute(
        "SELECT * FROM phone_profiles WHERE persona_id = ?", (persona_id,)
    ).fetchone()
    if row:
        theme = str(row["theme_preset"])
        if theme not in THEME_PRESETS:
            theme = "obsidian-silver"
        cwall = str(row["chat_wallpaper"] or "")
        if cwall not in VALID_CHAT_WALLPAPERS:
            cwall = THEME_PRESETS[theme]["default_chat_wall"]
        pwall = str(row["pinned_chat_wall"] or "")
        if pwall and pwall not in VALID_CHAT_WALLPAPERS:
            pwall = ""
        return {
            "theme_preset": theme,
            "chat_wallpaper": cwall,
            "pinned_chat_wall": pwall,
            "color_mode": str(row["color_mode"] or THEME_PRESETS[theme]["color_mode"]),
            "clock_weight": str(row["clock_weight"] or THEME_PRESETS[theme]["clock_weight"]),
            "card_finish": str(row["card_finish"] or THEME_PRESETS[theme]["card_finish"]),
            "city_weather": str(row["city_weather"] or "晴 · 12°"),
            "lock_tagline": str(row["lock_tagline"] or ""),
            "bank_name": str(row["bank_name"] or "虚拟储蓄卡"),
            "bank_card_last4": str(row["bank_card_last4"] or "0418"),
            "bank_currency": str(row["bank_currency"] or "CNY"),
            "bank_balance_minor": int(row["bank_balance_minor"] or 0),
        }

    theme, cwall = infer_default_theme(card, persona_id)
    preset = THEME_PRESETS[theme]
    return {
        "theme_preset": theme,
        "chat_wallpaper": cwall,
        "pinned_chat_wall": "",
        "color_mode": preset["color_mode"],
        "clock_weight": preset["clock_weight"],
        "card_finish": preset["card_finish"],
        "city_weather": "晴 · 12°",
        "lock_tagline": _clean(card.get("tagline"), 28),
        "bank_name": "虚拟储蓄卡",
        "bank_card_last4": f"{(persona_id * 317 + 418) % 10000:04d}",
        "bank_currency": "CNY",
        "bank_balance_minor": 0,
    }


def build_phone_overview(
    conn: sqlite3.Connection,
    persona_row: sqlite3.Row,
    card: Dict[str, Any],
    model: str,
    approx_tokens_fn: Callable[[str], int],
    token_cost_cents_fn: Callable[..., int],
    max_tokens_floor_fn: Callable[[str, int], int],
) -> Dict[str, Any]:
    pid = int(persona_row["id"])
    uid = int(persona_row["owner_id"])
    initialized = is_phone_initialized(conn, pid)
    job_quote, live_quote, has_updates = compute_phone_quotes(
        conn, persona_row, card, model, approx_tokens_fn, token_cost_cents_fn, max_tokens_floor_fn
    )
    inflight_row = conn.execute(
        "SELECT * FROM phone_jobs WHERE persona_id = ? AND state IN ('pending', 'running') LIMIT 1",
        (pid,),
    ).fetchone()
    profile = profile_payload(conn, pid, uid, card)

    counts: Dict[str, int] = {"memo": 0, "search": 0, "bank_tx": 0, "shop_item": 0, "contacts": 0, "unread_chats": 0}
    for r in conn.execute(
        "SELECT module, COUNT(*) AS c FROM phone_items WHERE persona_id = ? GROUP BY module",
        (pid,),
    ).fetchall():
        counts[str(r["module"])] = int(r["c"])
    c_stat = conn.execute(
        "SELECT COUNT(*) AS c, COALESCE(SUM(unread_count), 0) AS u FROM phone_contacts WHERE persona_id = ?",
        (pid,),
    ).fetchone()
    counts["contacts"] = int(c_stat["c"] or 0)
    counts["unread_chats"] = int(c_stat["u"] or 0)

    # 锁屏通知预览（最多 2 条：1 条最新生活圈消息 + 1 条最新物流/备忘）
    lock_notifications: List[Dict[str, Any]] = []
    top_contact = conn.execute(
        "SELECT id, name, last_preview, last_message_at FROM phone_contacts "
        "WHERE persona_id = ? AND last_preview <> '' ORDER BY unread_count DESC, last_message_at DESC LIMIT 1",
        (pid,),
    ).fetchone()
    if top_contact:
        lock_notifications.append({
            "kind": "chat",
            "target_id": int(top_contact["id"]),
            "title": str(top_contact["name"]),
            "body": str(top_contact["last_preview"]),
            "display_at": int(top_contact["last_message_at"] or 0),
        })
    top_shop = conn.execute(
        "SELECT id, title, body, meta_json, display_at FROM phone_items "
        "WHERE persona_id = ? AND module = 'shop_item' ORDER BY display_at DESC, id DESC LIMIT 1",
        (pid,),
    ).fetchone()
    if top_shop:
        try:
            smeta = json.loads(top_shop["meta_json"] or "{}")
        except Exception:
            smeta = {}
        st_label = _clean(smeta.get("state_label") or "购物动态", 20)
        lock_notifications.append({
            "kind": "shop",
            "target_id": int(top_shop["id"]),
            "title": f"购物 · {st_label}",
            "body": str(top_shop["title"]),
            "display_at": int(top_shop["display_at"] or 0),
        })

    top_memo = conn.execute(
        "SELECT id, title, body, display_at FROM phone_items "
        "WHERE persona_id = ? AND module = 'memo' ORDER BY display_at DESC, id DESC LIMIT 1",
        (pid,),
    ).fetchone()
    pinned_memo = dict(top_memo) if top_memo else None

    # 当前活跃查手机实时吐槽会话
    now = int(time.time())
    sess = conn.execute(
        "SELECT * FROM phone_live_sessions WHERE persona_id = ? AND owner_id = ? AND expires_at > ? "
        "ORDER BY id DESC LIMIT 1",
        (pid, uid, now),
    ).fetchone()
    session_info = None
    if sess:
        session_info = {
            "id": int(sess["id"]),
            "live_enabled": bool(sess["live_enabled"]),
            "per_call_cap_cents": int(sess["per_call_cap_cents"]),
            "max_live_count": int(sess["max_live_count"]),
            "used_live_count": int(sess["used_live_count"]),
            "remaining_count": max(0, int(sess["max_live_count"]) - int(sess["used_live_count"])),
            "max_budget_cents": int(sess["max_budget_cents"]),
            "spent_cents": int(sess["spent_cents"]),
        }

    # 信息 App 的「我」这一行只需要最后一条预览；不要为了这一行拉整段主会话。
    last_me = conn.execute(
        "SELECT id, role, content, created_at FROM messages "
        "WHERE persona_id = ? ORDER BY id DESC LIMIT 1",
        (pid,),
    ).fetchone()
    last_me_message = None
    if last_me:
        last_me_message = {
            "id": int(last_me["id"]),
            "role": str(last_me["role"] or ""),
            "content": _clean(last_me["content"], 90),
            "created_at": int(last_me["created_at"] or 0),
        }

    return {
        "persona": {
            "id": pid,
            "name": str(persona_row["name"] or "角色"),
            "type": _clean(card.get("type") or "companion", 20),
        },
        "initialized": initialized,
        "has_updates": bool(has_updates) if initialized else False,
        "profile": profile,
        "counts": counts,
        "pinned_memo": pinned_memo,
        "last_me_message": last_me_message,
        "lock_notifications": lock_notifications,
        "inflight_job": job_payload(inflight_row) if inflight_row else None,
        "quote": job_quote,
        "live_reaction_quote": live_quote,
        "live_session": session_info,
        "wallpaper_options": sorted(VALID_CHAT_WALLPAPERS),
    }


def list_module_items(
    conn: sqlite3.Connection,
    persona_id: int,
    module: str,
    limit: int = 30,
    before_id: int = 0,
) -> List[Dict[str, Any]]:
    _, rev_map = _contact_events_watermark(conn, persona_id)
    lim = max(1, min(60, int(limit or 30)))
    if before_id > 0:
        rows = conn.execute(
            "SELECT * FROM phone_items WHERE persona_id = ? AND module = ? AND id < ? "
            "ORDER BY display_at DESC, id DESC LIMIT ?",
            (persona_id, module, before_id, lim),
        ).fetchall()
    else:
        rows = conn.execute(
            "SELECT * FROM phone_items WHERE persona_id = ? AND module = ? "
            "ORDER BY display_at DESC, id DESC LIMIT ?",
            (persona_id, module, lim),
        ).fetchall()
    out: List[Dict[str, Any]] = []
    for r in rows:
        try:
            meta = json.loads(r["meta_json"] or "{}")
            if not isinstance(meta, dict):
                meta = {}
        except Exception:
            meta = {}
        eid = r["event_id"]
        erev = r["event_rev"]
        outdated = False
        if eid is not None and erev is not None and int(eid) in rev_map:
            outdated = rev_map[int(eid)] > int(erev)
        out.append({
            "id": int(r["id"]),
            "module": str(r["module"]),
            "title": str(r["title"]),
            "body": str(r["body"] or ""),
            "meta": meta,
            "display_at": int(r["display_at"] or 0),
            "event_outdated": outdated,
        })
    return out


def get_single_item(conn: sqlite3.Connection, persona_id: int, module: str, item_id: int) -> Optional[Dict[str, Any]]:
    _, rev_map = _contact_events_watermark(conn, persona_id)
    r = conn.execute(
        "SELECT * FROM phone_items WHERE id = ? AND persona_id = ? AND module = ?",
        (item_id, persona_id, module),
    ).fetchone()
    if not r:
        return None
    try:
        meta = json.loads(r["meta_json"] or "{}")
    except Exception:
        meta = {}
    eid = r["event_id"]
    erev = r["event_rev"]
    outdated = bool(eid is not None and erev is not None and int(eid) in rev_map and rev_map[int(eid)] > int(erev))
    return {
        "id": int(r["id"]),
        "module": str(r["module"]),
        "title": str(r["title"]),
        "body": str(r["body"] or ""),
        "meta": meta if isinstance(meta, dict) else {},
        "display_at": int(r["display_at"] or 0),
        "event_outdated": outdated,
    }


def list_contacts_payload(conn: sqlite3.Connection, persona_id: int) -> List[Dict[str, Any]]:
    rows = conn.execute(
        "SELECT * FROM phone_contacts WHERE persona_id = ? ORDER BY last_message_at DESC, id ASC",
        (persona_id,),
    ).fetchall()
    return [
        {
            "id": int(r["id"]),
            "contact_key": str(r["contact_key"]),
            "name": str(r["name"]),
            "relation_tag": str(r["relation_tag"]),
            "is_group": bool(r["is_group"]),
            "avatar_tone": str(r["avatar_tone"] or "blue"),
            "last_message_at": int(r["last_message_at"] or 0),
            "last_preview": str(r["last_preview"] or ""),
            "unread_count": int(r["unread_count"] or 0),
        }
        for r in rows
    ]


def contact_messages_payload(
    conn: sqlite3.Connection,
    persona_id: int,
    contact_id: int,
    mark_read: bool = True,
) -> Optional[Dict[str, Any]]:
    c = conn.execute(
        "SELECT * FROM phone_contacts WHERE id = ? AND persona_id = ?",
        (contact_id, persona_id),
    ).fetchone()
    if not c:
        return None
    if mark_read and int(c["unread_count"] or 0) > 0:
        conn.execute("UPDATE phone_contacts SET unread_count = 0 WHERE id = ?", (contact_id,))
    rows = conn.execute(
        "SELECT id, sender_role, sender_name, msg_type, content, display_at "
        "FROM phone_chat_messages WHERE contact_id = ? AND persona_id = ? "
        "ORDER BY display_at ASC, id ASC",
        (contact_id, persona_id),
    ).fetchall()
    return {
        "contact": {
            "id": int(c["id"]),
            "contact_key": str(c["contact_key"]),
            "name": str(c["name"]),
            "relation_tag": str(c["relation_tag"]),
            "is_group": bool(c["is_group"]),
            "avatar_tone": str(c["avatar_tone"] or "blue"),
        },
        "messages": [
            {
                "id": int(r["id"]),
                "sender_role": str(r["sender_role"]),
                "sender_name": str(r["sender_name"] or ""),
                "msg_type": str(r["msg_type"] or "text"),
                "content": str(r["content"] or ""),
                "display_at": int(r["display_at"] or 0),
            }
            for r in rows
        ],
    }


# ---------------------------------------------------------------------------
# 整机一键补写 Prompt 与结构化 JSON 强校验
# ---------------------------------------------------------------------------


def build_phone_generation_messages(
    persona_name: str,
    card: Dict[str, Any],
    source_text: str,
    memory: Optional[Dict[str, Any]],
    snapshot_messages: List[Dict[str, Any]],
    events: List[Dict[str, Any]],
    existing_profile: Optional[Dict[str, Any]],
    existing_contacts: List[Dict[str, Any]],
    existing_titles: Dict[str, List[str]],
    is_initial: bool,
) -> List[Dict[str, str]]:
    personality = "；".join(card.get("personality") or []) or "未写明"
    card_summary = (
        f"角色名：{persona_name}\n"
        f"一句话：{_clean(card.get('tagline'), 140) or '无'}\n"
        f"性别/年龄：{_clean(card.get('gender'), 20)} / {_clean(card.get('age'), 20)}\n"
        f"与玩家关系：{_clean(card.get('relation'), 140) or '未写明'}\n"
        f"性格：{personality}\n"
        f"说话口吻：{_clean(card.get('voice'), 500) or '自然口语'}\n"
        f"背景与世界观：{_clean(card.get('background'), 1600) or '现代日常'}\n"
        f"当前目标/秘密：{_clean(card.get('goal_now'), 240)} / {_clean(card.get('secret'), 240)}\n"
    )
    if source_text:
        card_summary += f"原始设定摘录：{_clean(source_text, 1200)}\n"
    card_summary += _phone_voice_anchor(card)

    mem_block = ""
    if memory:
        facts = "；".join(_clean(x, 100) for x in (memory.get("facts") or [])[:12])
        mem_block = (
            f"\n【长期记忆摘要】\n{_clean(memory.get('summary'), 600)}\n"
            f"当前状态：{_clean(memory.get('state'), 300)}\n"
            f"关键事实：{facts}\n"
        )

    if snapshot_messages:
        lines = []
        for m in snapshot_messages[-24:]:
            who = "玩家" if m["role"] == "user" else persona_name
            lines.append(f"[msg_id={m['id']}] {who}：{_clean(m['content'], 220)}")
        chat_block = "\n【最近与玩家的真实对话（带 msg_id，可用于 source_message_ids）】\n" + "\n".join(lines)
    else:
        chat_block = "\n【最近与玩家的真实对话】\n（尚未开始聊天，请完全依据角色人设与世界观生成 TA 日常真实的手机内容）"

    evt_block = ""
    if events:
        evt_block = "\n【关联日程事件】\n" + "\n".join(
            f"[event_id={e['id']}, rev={e['current_rev']}] {e['title']} ({e['when']})"
            for e in events
        )

    exist_block = ""
    if not is_initial:
        c_desc = "、".join(f"{c['contact_key']}({c['name']}/{c['relation_tag']})" for c in existing_contacts)
        exist_block = (
            "\n【已有手机记录（本次是增量追加：不要重复已写过的标题/搜索词，沿用已有生活圈人物 key 延续新对话）】\n"
            f"已有生活圈联系人：{c_desc or '无'}\n"
            f"已有备忘标题：{' / '.join(existing_titles.get('memo', [])[:10])}\n"
            f"已有搜索词：{' / '.join(existing_titles.get('search', [])[:10])}\n"
            f"已有商品/流水：{' / '.join((existing_titles.get('shop_item', []) + existing_titles.get('bank_tx', []))[:10])}\n"
        )

    counts_rule = (
        "首次开箱数量要求：memos 3~4条；searches 4~5条；bank_transactions 4~5条；"
        "shop_items 3~4条（含 cart 与 shipping/delivered）；contacts 3~4个（含1个群聊 is_group=true），"
        "每个联系人 messages 2~4条；reactions 6~8条。"
        if is_initial
        else
        "增量追加数量要求：memos 1~2条；searches 1~3条；bank_transactions 1~2条；"
        "shop_items 1~2条；contacts 沿用已有 contact_key 追加 1~2 个会话的新消息（每个 1~3 条）；reactions 3~5条。"
    )

    sys_prompt = (
        "你是角色手机内容生成器。玩家正在查看角色自己的私人手机（只读）。"
        "你必须严格依据角色人设、世界观和已有对话，输出一个合法 JSON 对象（不要任何代码围栏或解释文字）。\n\n"
        "【硬性纪律】\n"
        "1. 绝对不能编造玩家没说过的话、未发生的考试/面试结果、或玩家未提及的线下行为；不确定就写「回头问问」。\n"
        "2. 去人机味、强活人感：\n"
        "   - 备忘录是写给自己看的碎片速记/待办/半截念头（标题<=24字，正文<=180字），严禁抒情散文或总结腔。\n"
        "   - 搜索词是口语短关键词（<=40字，不带句号），thought 是可选的一句当下碎念（<=70字，可为空串）。\n"
        "   - 生活圈聊天必须贴合角色世界观（家人/挚友/同事/群聊等），每人说话短促自然，符合各自身份。\n"
        "   - 银行余额与流水、购物车与订单要体现角色经济状况、职业日常与藏着的小心思（全为剧情虚构数字）。\n"
        "   - reactions 是玩家翻看手机某模块时，角色在手机顶部弹出的即时反应（<=55字，纯角色口语，不带括号动作）。\n"
        "3. source_message_ids 只能填写上面对话列表中真实出现过的整数 msg_id；如果该条只源自人设日常而非某句具体对话，填 []。\n"
        f"4. {counts_rule}\n\n"
        "【JSON 结构模版】\n"
        "{\n"
        '  "profile": {\n'
        '    "theme_preset": "obsidian-silver | morning-blossom | warm-titanium | cobalt-silk | forest-mist",\n'
        '    "chat_wallpaper": "blueprint-night | concrete-calm | midnight-sea | camellia-paper | snow-cloud | journal-grid",\n'
        '    "city_weather": "城市 · 气温天气（如 上海 · 6° 晴）",\n'
        '    "lock_tagline": "锁屏备忘短句(<=22字)",\n'
        '    "bank_name": "贴合世界观的虚构银行/账户名(<=18字)",\n'
        '    "bank_card_last4": "4位数字字符串",\n'
        '    "bank_currency": "CNY",\n'
        '    "bank_balance_minor": 8462050\n'
        "  },\n"
        '  "memos": [{"title": "...", "body": "...", "minutes_ago": 35, "source_message_ids": [], "event_id": null}],\n'
        '  "searches": [{"query": "...", "thought": "...", "minutes_ago": 20, "source_message_ids": []}],\n'
        '  "bank_transactions": [{"title": "商户或摘要", "note": "简短备注", "amount_minor": 68000, "direction": "out", "minutes_ago": 180, "source_message_ids": []}],\n'
        '  "shop_items": [{"title": "商品名", "note": "角色私密小备注", "price_minor": 59000, "shop_state": "cart", "state_label": "购物车", "minutes_ago": 90, "source_message_ids": []}],\n'
        '  "contacts": [{\n'
        '    "contact_key": "stable_ascii_key",\n'
        '    "name": "联系人或群名",\n'
        '    "relation_tag": "同事/闺蜜/家人/工作群",\n'
        '    "is_group": false,\n'
        '    "avatar_tone": "blue|green|orange|purple|rose|slate|teal|amber",\n'
        '    "unread_count": 1,\n'
        '    "messages": [{"sender_role": "other|persona", "sender_name": "发言人名", "content": "...", "minutes_ago": 25}],\n'
        '    "source_message_ids": []\n'
        "  }],\n"
        '  "reactions": [{\n'
        '    "trigger_type": "unlock | module_open | bank_balance | shop_cart | contact_open",\n'
        '    "target_module": "memo | search | bank | shop | chat_circle",\n'
        '    "contact_key": "",\n'
        '    "target_summary": "查看了某模块的简短描述(<=24字)",\n'
        '    "popup_text": "角色第一人称口语吐槽反应(<=55字)",\n'
        '    "tone_tag": "calm"\n'
        "  }]\n"
        "}"
    )

    user_prompt = card_summary + mem_block + chat_block + evt_block + exist_block
    return [
        {"role": "system", "content": sys_prompt},
        {"role": "user", "content": user_prompt},
    ]


def _filter_source_ids(raw_ids: Any, allowed_ids: set) -> List[int]:
    if not isinstance(raw_ids, list):
        return []
    out: List[int] = []
    for x in raw_ids:
        try:
            mid = int(x)
        except (TypeError, ValueError):
            continue
        if mid in allowed_ids and mid not in out:
            out.append(mid)
    return out[:8]


def _compute_display_at(raw_minutes_ago: Any, base_ts: int, min_ts: int, idx_jitter: int) -> int:
    try:
        mins = float(raw_minutes_ago)
    except (TypeError, ValueError):
        mins = float(15 + idx_jitter * 27)
    mins = max(1.0, min(60.0 * 24 * 14, mins))
    ts = int(base_ts - mins * 60 - (idx_jitter * 19) % 53)
    if min_ts > 0 and ts < min_ts - 86400 * 14:
        ts = max(min_ts - 3600, base_ts - 86400 * 3)
    return min(base_ts - max(1, idx_jitter), ts)


def validate_and_normalize_bundle(
    raw: Any,
    persona_id: int,
    card: Dict[str, Any],
    allowed_msg_ids: set,
    allowed_events: Dict[int, int],
    base_ts: int,
    min_msg_ts: int,
    is_initial: bool,
) -> Optional[Dict[str, Any]]:
    """严格校验模型返回的整机 JSON，任何核心结构残缺即返回 None（触发重试或失败全额退款）。"""
    if not isinstance(raw, dict):
        return None

    default_theme, default_cwall = infer_default_theme(card, persona_id)
    p_in = raw.get("profile") if isinstance(raw.get("profile"), dict) else {}
    theme = _clean(p_in.get("theme_preset"), 32)
    if theme not in THEME_PRESETS:
        theme = default_theme
    preset = THEME_PRESETS[theme]
    cwall = _clean(p_in.get("chat_wallpaper"), 32)
    if cwall not in VALID_CHAT_WALLPAPERS:
        cwall = default_cwall if default_cwall in VALID_CHAT_WALLPAPERS else preset["default_chat_wall"]

    last4_raw = re.sub(r"\D+", "", str(p_in.get("bank_card_last4") or ""))
    last4 = last4_raw[-4:] if len(last4_raw) >= 4 else f"{(persona_id * 317 + 418) % 10000:04d}"
    try:
        bal_minor = int(p_in.get("bank_balance_minor"))
    except (TypeError, ValueError):
        bal_minor = 3680000
    bal_minor = max(0, min(999_999_999_00, bal_minor))

    profile = {
        "theme_preset": theme,
        "chat_wallpaper": cwall,
        "color_mode": preset["color_mode"],
        "clock_weight": preset["clock_weight"],
        "card_finish": preset["card_finish"],
        "city_weather": _clean(p_in.get("city_weather"), 32) or "晴 · 12°",
        "lock_tagline": _clean(p_in.get("lock_tagline"), 28) or _clean(card.get("tagline"), 24) or "今日待办",
        "bank_name": _clean(p_in.get("bank_name"), 24) or "虚拟储蓄账户",
        "bank_card_last4": last4,
        "bank_currency": _clean(p_in.get("bank_currency"), 8).upper() or "CNY",
        "bank_balance_minor": bal_minor,
    }

    jitter = 1
    memos: List[Dict[str, Any]] = []
    for m in (raw.get("memos") if isinstance(raw.get("memos"), list) else [])[:6]:
        if not isinstance(m, dict):
            continue
        title = _clean(m.get("title"), 24)
        body = _clean(m.get("body"), 200)
        if not title or not body:
            continue
        eid = None
        erev = None
        if m.get("event_id") is not None:
            try:
                cand_eid = int(m.get("event_id"))
                if cand_eid in allowed_events:
                    eid = cand_eid
                    erev = allowed_events[cand_eid]
            except (TypeError, ValueError):
                pass
        memos.append({
            "title": title,
            "body": body,
            "display_at": _compute_display_at(m.get("minutes_ago"), base_ts, min_msg_ts, jitter),
            "source_ids": _filter_source_ids(m.get("source_message_ids"), allowed_msg_ids),
            "event_id": eid,
            "event_rev": erev,
        })
        jitter += 1

    searches: List[Dict[str, Any]] = []
    for s in (raw.get("searches") if isinstance(raw.get("searches"), list) else [])[:8]:
        if not isinstance(s, dict):
            continue
        q = _clean(s.get("query") or s.get("title"), 60).rstrip("。！？!?")
        if not q:
            continue
        searches.append({
            "title": q,
            "body": _clean(s.get("thought") or s.get("body"), 80),
            "display_at": _compute_display_at(s.get("minutes_ago"), base_ts, min_msg_ts, jitter),
            "source_ids": _filter_source_ids(s.get("source_message_ids"), allowed_msg_ids),
        })
        jitter += 1

    bank_txs: List[Dict[str, Any]] = []
    for tx in (raw.get("bank_transactions") if isinstance(raw.get("bank_transactions"), list) else [])[:8]:
        if not isinstance(tx, dict):
            continue
        title = _clean(tx.get("title"), 32)
        if not title:
            continue
        try:
            amt = abs(int(tx.get("amount_minor") or 0))
        except (TypeError, ValueError):
            amt = 2800
        amt = max(100, min(500_000_000, amt))
        direction = "in" if str(tx.get("direction") or "").lower() == "in" else "out"
        bank_txs.append({
            "title": title,
            "body": _clean(tx.get("note") or tx.get("body"), 80),
            "meta": {"amount_minor": amt, "direction": direction},
            "display_at": _compute_display_at(tx.get("minutes_ago"), base_ts, min_msg_ts, jitter),
            "source_ids": _filter_source_ids(tx.get("source_message_ids"), allowed_msg_ids),
        })
        jitter += 1

    shop_items: List[Dict[str, Any]] = []
    for sh in (raw.get("shop_items") if isinstance(raw.get("shop_items"), list) else [])[:8]:
        if not isinstance(sh, dict):
            continue
        title = _clean(sh.get("title") or sh.get("name"), 36)
        if not title:
            continue
        try:
            price = abs(int(sh.get("price_minor") or 0))
        except (TypeError, ValueError):
            price = 9900
        price = max(100, min(200_000_000, price))
        s_state = str(sh.get("shop_state") or "cart").lower()
        if s_state not in ("cart", "shipping", "delivered"):
            s_state = "cart"
        default_lbl = {"cart": "购物车", "shipping": "运输中", "delivered": "已签收"}[s_state]
        shop_items.append({
            "title": title,
            "body": _clean(sh.get("note") or sh.get("body"), 90),
            "meta": {
                "price_minor": price,
                "shop_state": s_state,
                "state_label": _clean(sh.get("state_label"), 16) or default_lbl,
            },
            "display_at": _compute_display_at(sh.get("minutes_ago"), base_ts, min_msg_ts, jitter),
            "source_ids": _filter_source_ids(sh.get("source_message_ids"), allowed_msg_ids),
        })
        jitter += 1

    contacts: List[Dict[str, Any]] = []
    for idx_c, c in enumerate((raw.get("contacts") if isinstance(raw.get("contacts"), list) else [])[:6]):
        if not isinstance(c, dict):
            continue
        cname = _clean(c.get("name"), 24)
        if not cname:
            continue
        raw_key = re.sub(r"[^a-zA-Z0-9_]+", "_", str(c.get("contact_key") or "")).strip("_").lower()
        if not raw_key:
            raw_key = "c_" + hashlib.sha1(cname.encode("utf-8")).hexdigest()[:8]
        tone = _clean(c.get("avatar_tone"), 16).lower()
        if tone not in VALID_AVATAR_TONES:
            tone = sorted(VALID_AVATAR_TONES)[idx_c % len(VALID_AVATAR_TONES)]
        is_grp = bool(c.get("is_group"))
        c_msgs: List[Dict[str, Any]] = []
        raw_msgs = c.get("messages") if isinstance(c.get("messages"), list) else []
        for idx_m, cm in enumerate(raw_msgs[:6]):
            if not isinstance(cm, dict):
                continue
            txt = _clean(cm.get("content") or cm.get("text"), 180)
            if not txt:
                continue
            s_role = "persona" if str(cm.get("sender_role") or "").lower() == "persona" else "other"
            s_name = _clean(cm.get("sender_name"), 20) or (cname if not is_grp else "群成员")
            # 保持同一会话内部时间递增
            base_mins = cm.get("minutes_ago")
            try:
                bm = float(base_mins)
            except (TypeError, ValueError):
                bm = float(40 - idx_m * 3)
            msg_ts = _compute_display_at(max(1.0, bm), base_ts, min_msg_ts, jitter + (6 - idx_m))
            c_msgs.append({
                "sender_role": s_role,
                "sender_name": s_name,
                "content": txt,
                "display_at": msg_ts,
            })
        if not c_msgs:
            continue
        c_msgs.sort(key=lambda x: x["display_at"])
        for i_fix in range(1, len(c_msgs)):
            if c_msgs[i_fix]["display_at"] <= c_msgs[i_fix - 1]["display_at"]:
                c_msgs[i_fix]["display_at"] = min(base_ts, c_msgs[i_fix - 1]["display_at"] + 15)
        try:
            unread = max(0, min(9, int(c.get("unread_count") or 0)))
        except (TypeError, ValueError):
            unread = 0
        contacts.append({
            "contact_key": raw_key[:32],
            "name": cname,
            "relation_tag": _clean(c.get("relation_tag"), 16) or ("群聊" if is_grp else "朋友"),
            "is_group": is_grp,
            "avatar_tone": tone,
            "unread_count": unread,
            "messages": c_msgs,
            "source_ids": _filter_source_ids(c.get("source_message_ids"), allowed_msg_ids),
        })
        jitter += 3

    reactions: List[Dict[str, Any]] = []
    for r in (raw.get("reactions") if isinstance(raw.get("reactions"), list) else [])[:12]:
        if not isinstance(r, dict):
            continue
        ptext = _clean(r.get("popup_text") or r.get("text"), 64).strip("“”\"'")
        if not ptext:
            continue
        ttype = _clean(r.get("trigger_type"), 24)
        if ttype not in VALID_TRIGGER_TYPES:
            ttype = "module_open"
        tmod = _clean(r.get("target_module"), 24)
        if tmod not in ("memo", "search", "bank", "shop", "chat_circle", ""):
            tmod = ""
        reactions.append({
            "trigger_type": ttype,
            "target_module": tmod,
            "contact_key": _clean(r.get("contact_key"), 32).lower(),
            "target_summary": _clean(r.get("target_summary"), 36) or "翻看了 TA 的手机",
            "popup_text": ptext,
            "tone_tag": _clean(r.get("tone_tag"), 16) or "calm",
            "source_ids": _filter_source_ids(r.get("source_message_ids"), allowed_msg_ids),
        })

    # 完整性门槛：首次开箱必须至少有备忘录、搜索、银行或购物、以及生活圈联系人
    if is_initial:
        if not memos or not searches or not contacts or (not bank_txs and not shop_items):
            return None
    else:
        if not (memos or searches or bank_txs or shop_items or contacts):
            return None

    return {
        "profile": profile,
        "memos": memos,
        "searches": searches,
        "bank_txs": bank_txs,
        "shop_items": shop_items,
        "contacts": contacts,
        "reactions": reactions,
    }


# ---------------------------------------------------------------------------
# 实时调模型吐槽 Prompt 与清洗
# ---------------------------------------------------------------------------


def build_live_reaction_messages(
    persona_name: str,
    card: Dict[str, Any],
    recent_chat: List[Dict[str, str]],
    target_summary: str,
    target_detail: str,
    recent_popups: List[str],
) -> List[Dict[str, str]]:
    personality = "；".join(card.get("personality") or []) or "自然真实"
    voice = _clean(card.get("voice"), 320) or "自然口语"
    relation = _clean(card.get("relation"), 100) or "熟悉的人"
    avoid = ""
    if recent_popups:
        avoid = "\n刚才已经弹过的句子（不要重复句式）：" + " / ".join(recent_popups[:3])

    chat_ctx = ""
    if recent_chat:
        lines = []
        for m in recent_chat[-4:]:
            who = "玩家" if m["role"] == "user" else persona_name
            lines.append(f"{who}：{_clean(m['content'], 120)}")
        chat_ctx = "\n最近几句主聊天：\n" + "\n".join(lines)

    voice_anchor = _phone_voice_anchor(card)
    sys_prompt = (
        f"你现在扮演「{persona_name}」（关系：{relation}；性格：{personality}；口吻：{voice}）。{voice_anchor}\n"
        "玩家此刻正在拿你的手机翻看，并且刚刚点开了下面这项内容。"
        "请你以第一人称发一条简短的手机顶部弹窗消息给玩家，做出符合你人设性格的即时反应（比如护短、嘴硬、害羞、坦然、调侃或叮嘱）。\n"
        "硬性要求：\n"
        "1. 只输出一句纯口语台词本身，严格控制在 10~52 字以内；\n"
        "2. 严禁带引号、严禁括号动作或心理旁白、严禁换行、严禁解释！"
    )
    user_prompt = (
        f"玩家刚刚在你的手机里：{target_summary}\n"
        f"看到的条目内容：{target_detail}"
        f"{chat_ctx}{avoid}"
    )
    return [
        {"role": "system", "content": sys_prompt},
        {"role": "user", "content": user_prompt},
    ]


def clean_live_popup_text(raw: str) -> str:
    s = _clean(raw, 200)
    if not s:
        return ""
    # 去掉模型偶发包裹的引号、括号旁白或前缀「角色名：」
    s = re.sub(r"<zh[\s\S]*?(?:</zh>|$)", "", s, flags=re.I)
    s = re.sub(r"（[^）]{1,40}）|\([^)]{1,40}\)|\*[^*]{1,40}\*", "", s)
    s = s.splitlines()[0].strip()
    s = re.sub(r"^[^：:]{1,10}[：:]\s*", "", s) if "：" in s[:8] else s
    s = s.strip("“”\"' 「」")
    if len(s) > 62:
        s = s[:61].rstrip("，,、 ") + "…"
    return s


def describe_trigger_target(
    conn: sqlite3.Connection,
    persona_id: int,
    trigger_type: str,
    target_module: str,
    target_id: Optional[int],
) -> Tuple[str, str]:
    """根据前端上报的触发点，从服务端数据库提取真实摘要（绝不盲信前端伪造文本）。"""
    if trigger_type == "unlock":
        return "解锁查看了手机桌面", "刚刚打开手机主屏幕"
    if trigger_type == "bank_balance" or (target_module == "bank" and not target_id):
        p = conn.execute(
            "SELECT bank_name, bank_balance_minor FROM phone_profiles WHERE persona_id = ?",
            (persona_id,),
        ).fetchone()
        if p:
            yuan = int(p["bank_balance_minor"] or 0) / 100.0
            return "打开钱包查看了账户余额", f"{p['bank_name']} 余额 ¥{yuan:,.2f}"
        return "打开钱包查看了账户余额", "钱包首页"
    if trigger_type == "contact_open" or target_module == "chat_circle":
        if target_id:
            c = conn.execute(
                "SELECT name, relation_tag, last_preview FROM phone_contacts WHERE id = ? AND persona_id = ?",
                (target_id, persona_id),
            ).fetchone()
            if c:
                return f"点开了与「{c['name']}」的聊天记录", f"关系：{c['relation_tag']}；最近一句：{c['last_preview']}"
        return "翻看了手机里的生活圈聊天列表", "聊天列表"
    if target_id and target_module in ("memo", "search", "bank_tx", "shop_item", "bank", "shop"):
        db_mod = {"bank": "bank_tx", "shop": "shop_item"}.get(target_module, target_module)
        it = conn.execute(
            "SELECT title, body FROM phone_items WHERE id = ? AND persona_id = ? AND module = ?",
            (target_id, persona_id, db_mod),
        ).fetchone()
        if it:
            mod_cn = {"memo": "备忘录", "search": "搜索记录", "bank_tx": "账单流水", "shop_item": "购物清单"}.get(db_mod, "记录")
            return f"点开了{mod_cn}「{it['title']}」", f"{it['title']} —— {it['body']}"
    mod_map = {
        "memo": ("翻看了备忘录", "备忘录列表"),
        "search": ("查看了搜索记录", "最近搜索关键词列表"),
        "shop": ("翻看了购物软件", "购物车与近期订单"),
        "shop_item": ("翻看了购物软件", "购物车与近期订单"),
        "bank": ("查看了钱包账单", "近期收支流水"),
    }
    if trigger_type == "shop_cart":
        top_cart = conn.execute(
            "SELECT title, body FROM phone_items WHERE persona_id = ? AND module = 'shop_item' "
            "ORDER BY display_at DESC, id DESC LIMIT 1",
            (persona_id,),
        ).fetchone()
        if top_cart:
            return f"翻看了购物车里的「{top_cart['title']}」", f"{top_cart['title']}（{top_cart['body']}）"
        return "翻看了购物车", "购物车商品列表"
    return mod_map.get(target_module, ("翻看了手机记录", "手机内容"))


def match_prebaked_fallback(
    conn: sqlite3.Connection,
    persona_id: int,
    trigger_type: str,
    target_module: str,
    target_id: Optional[int],
    now: int,
) -> Optional[Dict[str, Any]]:
    """匹配一条尚未触发过的预埋反应（条目级优先，其次模块级，最后通用兜底），0 扣费。"""
    norm_mod = {"bank_tx": "bank", "shop_item": "shop"}.get(target_module, target_module)
    row = None
    if target_id:
        row = conn.execute(
            """
            SELECT * FROM phone_reactions
             WHERE persona_id = ? AND source_mode = 'prebaked' AND state = 'ready'
               AND triggered_at IS NULL AND target_id = ?
             ORDER BY id DESC LIMIT 1
            """,
            (persona_id, int(target_id)),
        ).fetchone()
    if not row:
        row = conn.execute(
            """
            SELECT * FROM phone_reactions
             WHERE persona_id = ? AND source_mode = 'prebaked' AND state = 'ready'
               AND triggered_at IS NULL
               AND (trigger_type = ? OR (target_module <> '' AND target_module = ?))
             ORDER BY (trigger_type = ?) DESC, id DESC LIMIT 1
            """,
            (persona_id, trigger_type, norm_mod, trigger_type),
        ).fetchone()
    if not row:
        row = conn.execute(
            """
            SELECT * FROM phone_reactions
             WHERE persona_id = ? AND source_mode = 'prebaked' AND state = 'ready'
               AND triggered_at IS NULL
             ORDER BY id DESC LIMIT 1
            """,
            (persona_id,),
        ).fetchone()
    if not row:
        return None
    rid = int(row["id"])
    conn.execute("UPDATE phone_reactions SET triggered_at = ? WHERE id = ?", (now, rid))
    return {
        "id": rid,
        "source_mode": "prebaked",
        "popup_text": str(row["popup_text"]),
        "tone_tag": str(row["tone_tag"] or "calm"),
        "target_summary": str(row["target_summary"] or "翻看了手机"),
        "charged_cents": 0,
    }


# ---------------------------------------------------------------------------
# 主聊天「玩家说查手机」意图识别 + 角色按人设同意/拒绝递出手机协议
# ---------------------------------------------------------------------------

_PHONE_GRANT_TAG_RE = re.compile(
    r"<\s*phone(?:\s*:\s*|\s+status\s*=\s*[\"']?|\s*>)\s*(allow|deny)\s*(?:/\s*>|<\s*/\s*phone\s*>|>)",
    re.I,
)
_PHONE_STRAY_TAG_RE = re.compile(r"<\s*/?\s*phone(?:\s*:[^>]*)?\s*/?\s*>", re.I)


def looks_like_phone_inspect_request(text: str) -> bool:
    """识别玩家是否在主聊天里提出查看/翻看/检查角色的手机。

    只匹配明确向角色索看手机或手机内记录的话术，排除「我手机没电了」「你在玩手机吗」
    「手机号多少」「换新手机」等日常闲聊，确保平时普通对话 0 额外提示词开销。
    """
    s = re.sub(r"\s+", " ", str(text or "")).strip()[:400]
    if not s:
        return False

    # 排除讨论号码、配件、买换修手机等非查岗话题（除非同句明确说了查手机/交出来）
    if re.search(r"手机号|电话号|微信号|号码|手机壳|手机膜|贴膜|充电器|充电宝|换手机|买手机|修手机|新手机", s):
        if not re.search(r"查.{0,4}手机|手机.{0,6}(?:交出来|拿来|给我看|让我看)", s):
            return False

    # 排除仅谈论玩家自己手机（未要求看对方手机）
    if re.search(r"(?:我|自己)的?手机", s) and not re.search(
        r"(?:你|你的)手机|查(?:一下|下|查)?手机|手机.{0,6}(?:交出来|拿来|给我看|让我看)", s
    ):
        return False

    # 排除「你在玩手机吗 / 别看手机了 / 放下手机」等日常提醒
    if re.search(r"(?:你在|在不在|怎么一直|别|不要|少|不准).{0,4}(?:玩|刷|看|盯)手机|放下手机", s):
        if not re.search(r"给我看|让我看|拿来|交出来|递给我|借我看|查", s):
            return False

    # 1. 直接说「查手机 / 查你手机 / 突击检查手机 / 查岗手机」
    if re.search(r"查(?:一下|下|一查|查|岗)?(?:你的|你)?手机", s):
        return True
    if re.search(r"(?:突击检查|查岗).{0,10}手机", s):
        return True

    # 2. 索要或要求查看角色的手机（「把手机拿来」「手机交出来」「让我翻翻你手机」）
    if re.search(
        r"(?:给我|让我|我要|我想|借我|拿来|交出来).{0,6}(?:看|看看|看一下|看下|瞧瞧|翻|翻翻|翻一下|翻下|查|查查|检查).{0,6}(?:你的|你)?手机",
        s,
    ):
        return True
    if re.search(r"(?:看|看看|看一下|看下|瞧瞧|翻|翻翻|翻一下|翻下|检查).{0,4}(?:你的|你)手机", s):
        return True
    if re.search(
        r"(?:把)?(?:你的|你)?手机.{0,8}(?:拿来|交出来|递给我|给我看|让我看|借我看|给我翻|给我查|解锁给我|打开给我|掏出来|亮出来|给我检查)",
        s,
    ):
        return True
    if re.fullmatch(
        r"(?:来[，,\s]*)?(?:看看|看一下|看下|翻翻|翻一下|检查一下|检查)(?:你的|你)?手机[！!。？?～~呀吧呗嘛]*",
        s,
    ):
        return True

    # 3. 明确索看角色手机里的私密模块（聊天记录 / 备忘录 / 搜索记录 / 购物车 / 账单）
    if re.search(
        r"(?:查|查查|翻|翻翻|检查|给我看|让我看|我要看).{0,6}(?:你的|你)(?:微信|聊天记录|备忘录|搜索记录|浏览器记录|购物车|消费记录|钱包账单)",
        s,
    ):
        return True

    return False


def build_phone_inspect_instruction(persona_type: str = "companion") -> str:
    """仅在玩家本轮提出查手机时拼入 system prompt，让角色按人设与当前关系决定给不给看。"""
    is_story = str(persona_type or "").strip().lower() == "story"
    mode_note = (
        "保持你当前的剧情演绎风格与动作/台词节奏。"
        if is_story
        else "保持纯打字聊天口吻（只写发出去的聊天文字，不加括号动作或当面递物的旁白，例如直接说「行，解锁给你了」「密码你生日」或直接回绝）。"
    )
    return (
        "【本轮情境提示 · 玩家想看你的手机】\n"
        "界面支持向玩家展示你的专属手机（锁屏、生活圈聊天、钱包余额与流水、购物清单、备忘录、搜索记录）。"
        "绝不要说「我是 AI 没有手机」之类出戏的话。\n"
        "请完全根据你的人设性格、秘密，以及当前与玩家的亲疏关系和当下气氛，决定此刻给不给玩家看手机：\n"
        "1. 若你同意给玩家看（无论是坦荡大方、宠溺配合，还是嘴上傲娇吐槽/叮嘱别乱翻但实际还是给看），"
        "在正常回复的最末尾附标签：<phone:allow/>\n"
        "2. 若按你们目前的关系距离、争执冷战或你的戒备心，你此刻明确拒绝把手机给玩家看，"
        "在正常回绝的最末尾附标签：<phone:deny/>\n"
        + mode_note
        + "回复正文中绝不要提到标签、「卡片」或「系统」字样；标签只写在整段回复最后。"
    )


def extract_phone_grant_tag(text: str) -> Tuple[str, Optional[bool]]:
    """剥离模型回复末尾的 <phone:allow/> 或 <phone:deny/> 标签，返回 (干净正文, 显式决定)。"""
    raw = str(text or "")
    matches = list(_PHONE_GRANT_TAG_RE.finditer(raw))
    decision: Optional[bool] = None
    if matches:
        last_word = matches[-1].group(1).strip().lower()
        decision = (last_word == "allow")
        raw = _PHONE_GRANT_TAG_RE.sub("", raw)
    if _PHONE_STRAY_TAG_RE.search(raw):
        raw = _PHONE_STRAY_TAG_RE.sub("", raw)
    return raw.strip(), decision


def infer_phone_grant_from_reply(reply_text: str) -> bool:
    """当个别模型漏写 <phone:allow/deny/> 标签时，按回复语义兜底判断是否同意递出手机。"""
    s = re.sub(r"\s+", " ", str(reply_text or "")).strip()
    if not s:
        return False
    # 先识别「嘴硬心软 / 双重否定给看」
    if re.search(
        r"(?:又不是|谁说|也没说|哪有).{0,4}不给(?:你)?(?:看|翻|查)|"
        r"拿去(?:看|翻|查|吧)?|给你看|随便(?:你)?(?:看|翻|查)|密码(?:是|你生日)|解锁(?:了|给你)|自己(?:看|翻)",
        s,
    ):
        return True
    # 再识别明确拒绝
    if re.search(
        r"不给(?:你)?(?:看|翻|查)|不能(?:给你)?(?:看|翻|查)|不准(?:看|翻|查|碰)|别碰(?:我|我的)?手机|"
        r"想都别想|没门|不可能(?:给你)?|凭什么给(?:你)?|现在不行|还不可以|(?:还)?没熟到|不方便给(?:你)?|"
        r"个人隐私|隐私不|收起来了|锁上了|不借(?:给你)?|免谈|休想",
        s,
    ):
        return False
    return True


def resolve_phone_card_grant(
    reply_text: str,
    explicit_grant: Optional[bool],
    is_inspect_turn: bool,
) -> bool:
    """综合模型显式标签与语义兜底，决定本条回复下方是否递出「TA 的手机」交互卡片。"""
    if explicit_grant is not None:
        return bool(explicit_grant)
    if not is_inspect_turn:
        return False
    return infer_phone_grant_from_reply(reply_text)
