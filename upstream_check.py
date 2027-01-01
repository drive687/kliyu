#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""跨领域 · 上游体检 + 利润通知（香港正式主机 cron，每 30 分钟）

看三样东西：
  1. 领域上游还能不能访问：/api/pricing（当前账号价：fan 或大客户 partner）、/api/service-status、
     以及站内三把 key（ZL / 破甲 / 不鸣）的 /v1/models 权限；
  2. 站内在用的模型有没有 unhealthy、掉出上游目录、或 token 权限被收回；
     上游有没有新增文本模型（未定价，还没上架）；
  3. 上游成本变了没有；按站内现价重算每个模型的毛利率（文本按输入/输出，
     Gemini 4 Argon 按次；MOJO 的 45 个对话模型 + 7 个图片型号 / 16 SKU 全部按实时成本算）。低于预警线 → 利润通知。
     上游成本一变动，就按 pricing_policy.json 里的「上一次设价时的成本」锚点，
     用 新售价=ceil(旧售价×新成本/锚点成本) 自动改 chat_prices.json 并轮转
     baseline（下一次请求就生效，不用重启、不用人拉价格表）。

告警走和 health_check.py 同一条路：SSH 到无限主机调 notify.py → 同一个
企业微信机器人；标题与正文都带「跨领域」。不依赖站长电脑 / DSH 会话。

同一问题 6 小时内只推一次，恢复后清掉状态、下次再犯立刻推。
利润预警同一模型同一成本 24 小时最多提醒一次；上游涨价/降价会在下一次
检查时立即通知，并给出按原加价倍数的参考售价。

用法：
  python3 upstream_check.py                   # 检查；有问题才推
  python3 upstream_check.py --json            # 只输出 JSON（不写状态、不推送）
  python3 upstream_check.py --dry-run         # 打印本次会推的文字，不写状态
  python3 upstream_check.py --force           # 跳过 6 小时节流（测试用）
  python3 upstream_check.py --test            # 发一条测试消息
  python3 upstream_check.py --set-threshold 55       # 文本毛利率预警线（%）
  python3 upstream_check.py --set-image-threshold 55 # 图片毛利率预警线（%）
  python3 upstream_check.py --set-balance-threshold 30 # 上游余额预警线（元）

阈值在 /opt/kliyu/data/margin_alert_config.json（不进仓库）。默认文本 55%、
图片 55%、上游余额 30 元。上游一涨价，毛利率掉到阈值下面就会推到企业微信。

2027-01-01：service-status 的 basis=recent_logs_6h 是「近 6 小时日志失败占多数」，
有 6 小时滞后。遇到这类不健康项会先做一次最小的直连探活；探活 200 就不再当故障，
避免上游充值后还被旧状态连续误报。余额也会单独查，低于阈值提前提醒充值。
"""
from __future__ import annotations

import ast
import copy
import json
import math
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request
from decimal import Decimal, ROUND_CEILING
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import image_models
import mojo_channel
import mojo_pricing

HERE = Path(__file__).resolve().parent
APP_FILE = HERE / "app.py"
PRICES_FILE = HERE / "chat_prices.json"
BASELINE_FILE = HERE / "chat_prices_baseline.json"
POLICY_FILE = Path(
    os.environ.get("KY_PRICING_POLICY") or (HERE / "pricing_policy.json")
)
STATE_FILE = Path(
    os.environ.get("KY_UPSTREAM_CHECK_STATE") or (HERE / "data" / "upstream_check_state.json")
)
CONFIG_FILE = Path(
    os.environ.get("KY_MARGIN_CONFIG") or (HERE / "data" / "margin_alert_config.json")
)
ENV_FILE = Path(os.environ.get("KY_UPSTREAM_CHECK_ENV") or (HERE / "app.env"))

UA = "kliyu-upstream-check/1.0"
THROTTLE_H = 6.0                 # 上游/权限类问题同一 key 的重复提醒间隔
MARGIN_THROTTLE_H = 24.0         # 利润预警次日再提醒一次
NEW_MODEL_THROTTLE_H = 12.0
STATUS_STALE_H = 2.0             # service-status 生成时间超过多久算过期
DEFAULT_TEXT_THRESHOLD = 55.0
DEFAULT_IMAGE_THRESHOLD = 55.0
DEFAULT_BALANCE_ALERT_CNY = 30.0
PROBE_TIMEOUT_SEC = 90

# 0.12.147：不鸣 AI（qwen3.7-plus）已下架，手工成本表清空。
DEFAULT_MANUAL_COSTS = {}

_FALLBACK_CONSTANTS = {
    "disabled": {
        "claude-opus-5-5", "kimi-k3.1-pro-uncensored", "qwen3.7-plus",
        "glm-5.3-flash", "glm-5.3-flashx",
        "gemini-3.8-flash", "gemini-4-neon", "gpt-6-astra", "claude-sonnet-5-5",
        "gemini-4-hydrogen", "mimo-v2.6-pro", "gpt-6.3-astra", "kimi-k3.1-pro",
        "glm-5.3", "deepseek-flash", "deepseek-v4-pro",
        "deepseek-v4.1-flash-1017",
    },
    "aliases": {},
    "pojia": {
        "deepseek-v4.1-flash-abliterated",
        "deepseek-v4.1-flash-1214-abliterated",
        "glm-5.3-abliterated",
        "glm-5.3-flash-uncensored",
    },
    "image_model": "gpt-image-2.6",
    "image_prices": {"1K": 23},
}


# --------------------------------------------------------------------------
# 配置 / 常量
# --------------------------------------------------------------------------


def _read_kv_file(path: Path) -> Dict[str, str]:
    out: Dict[str, str] = {}
    try:
        text = path.read_text(encoding="utf-8")
    except OSError:
        return out
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        v = v.strip()
        if len(v) >= 2 and v[0] == v[-1] and v[0] in "\"'":
            v = v[1:-1]
        out[k.strip()] = v
    return out


def load_env() -> Dict[str, str]:
    """进程环境 + /opt/kliyu/app.env（文件里的值优先，和 systemd 一致）。"""
    env = dict(os.environ)
    env.update(_read_kv_file(ENV_FILE))
    return env


def load_chat_prices() -> Dict[str, Dict[str, Any]]:
    try:
        d = json.loads(PRICES_FILE.read_text(encoding="utf-8"))
        chat = d.get("chat") if isinstance(d, dict) else None
        return chat if isinstance(chat, dict) else {}
    except Exception:
        return {}


def load_pricing_policy() -> Dict[str, Any]:
    """定价锚点：最近一次设价时的上游成本，用来在上游调价时按原比例自动改价。"""
    try:
        d = json.loads(POLICY_FILE.read_text(encoding="utf-8"))
        return d if isinstance(d, dict) else {}
    except Exception:
        return {}


def _write_json_atomic(path: Path, obj: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, path)


def _reprice_from_ratio(old_price: Any, old_cost: Any, new_cost: Any) -> Optional[int]:
    """新售价 = ceil(旧售价 × 新成本 / 旧成本)，向上取整到分。"""
    try:
        op = Decimal(str(old_price))
        oc = Decimal(str(old_cost))
        nc = Decimal(str(new_cost))
    except Exception:
        return None
    if op <= 0 or oc <= 0 or nc < 0:
        return None
    val = op * nc / oc
    try:
        return int(val.to_integral_value(rounding=ROUND_CEILING))
    except Exception:
        return None


def plan_auto_reprice(
    prices: Dict[str, Dict[str, Any]],
    current_costs: Dict[str, Any],
    policy: Dict[str, Any],
) -> Tuple[Dict[str, Dict[str, Any]], List[Dict[str, Any]], Dict[str, Any]]:
    """按 pricing_policy.json 的锚点成本，对上游成本变动的模型按原比例自动改售价。

    返回 (新价格的 deep copy, 变动列表, 已更新锚点的 policy deep copy)。
    没有锚点 / 改价后不合法 / 型别不符的模型不碰——不会把新模型乱定价。
    """
    new_prices = copy.deepcopy(prices)
    new_policy = copy.deepcopy(policy)
    anchors = new_policy.get("models")
    if not isinstance(anchors, dict):
        anchors = {}
    changes: List[Dict[str, Any]] = []

    for model in sorted(prices):
        pcfg = prices.get(model) or {}
        cur = current_costs.get(model)
        anchor = anchors.get(model)
        if not isinstance(cur, dict) or not isinstance(anchor, dict):
            continue
        kind = str(cur.get("kind") or "")
        if str(anchor.get("kind") or kind) != kind:
            continue
        cur_cost = cur.get("cost") or {}
        anchor_cost = anchor.get("cost")
        if not isinstance(cur_cost, dict) or not isinstance(anchor_cost, dict):
            continue
        if kind == "token":
            pairs = (("in", "in", "输入"), ("out", "out", "输出"))
        elif kind == "per_call":
            pairs = (("standard", "per_call", "标准"), ("long", "per_call_long", "长上下文"))
        else:
            continue

        for cost_key, price_key, label in pairs:
            if cost_key not in cur_cost or cost_key not in anchor_cost:
                continue
            try:
                oc = Decimal(str(anchor_cost[cost_key]))
                nc = Decimal(str(cur_cost[cost_key]))
            except Exception:
                continue
            if oc <= 0 or nc < 0 or nc == oc:
                continue
            # 成本变了：锚点用新成本（即使四舍五入后售价暂时没变，也要记住这个成本）。
            anchor_cost[cost_key] = cur_cost[cost_key]
            old_price = pcfg.get(price_key)
            np = _reprice_from_ratio(old_price, oc, nc)
            if np is None or np <= 0:
                continue
            try:
                old_int = int(round(float(old_price)))
            except (TypeError, ValueError):
                old_int = None
            if np == old_int:
                continue
            new_prices[model][price_key] = np
            try:
                margin = (Decimal(np) - nc * 100) / Decimal(np) * 100
            except Exception:
                margin = None
            changes.append({
                "model": model, "field": cost_key, "label": label,
                "old_price": old_int, "new_price": np,
                "old_cost": float(oc), "new_cost": float(nc),
                "margin_pct": round(float(margin), 2) if margin is not None else None,
            })

    return new_prices, changes, new_policy


def plan_image_auto_reprice(
    catalog: Dict[str, Any],
    current_costs: Dict[str, Any],
    policy: Dict[str, Any],
) -> Tuple[Dict[str, Any], List[Dict[str, Any]], Dict[str, Any]]:
    """MOJO 图片调价：按锚点成本的同比例，改每个型号/档位的 price_cents。"""
    new_catalog = copy.deepcopy(catalog)
    new_policy = copy.deepcopy(policy)
    anchors = new_policy.get("image_models")
    if not isinstance(anchors, dict):
        anchors = {}
        new_policy["image_models"] = anchors
    changes: List[Dict[str, Any]] = []
    for model in new_catalog.get("models") or []:
        if not isinstance(model, dict):
            continue
        mid = str(model.get("id") or "")
        anchor_model = anchors.get(mid)
        if not isinstance(anchor_model, dict):
            anchor_model = {}
            anchors[mid] = anchor_model
        for variant in model.get("variants") or []:
            if not isinstance(variant, dict):
                continue
            key = str(variant.get("key") or "")
            sku = "image:%s/%s" % (mid, key)
            cur = current_costs.get(sku)
            cur_cost = ((cur or {}).get("cost") or {}).get("per_image") if isinstance(cur, dict) else None
            if cur_cost is None:
                continue
            try:
                nc = Decimal(str(cur_cost))
                oc = Decimal(str(anchor_model.get(key))) if anchor_model.get(key) is not None else None
            except Exception:
                continue
            if oc is None:
                anchor_model[key] = float(nc)
                continue
            anchor_model[key] = float(nc)
            if oc <= 0 or nc < 0 or oc == nc:
                continue
            old_price = variant.get("price_cents")
            np = _reprice_from_ratio(old_price, oc, nc)
            if np is None or np <= 0 or np == old_price:
                continue
            variant["price_cents"] = int(np)
            try:
                margin = (Decimal(np) - nc * 100) / Decimal(np) * 100
            except Exception:
                margin = None
            changes.append({
                "model": sku, "field": key, "label": "图 %s/%s" % (mid, key),
                "old_price": old_price, "new_price": int(np),
                "old_cost": float(oc), "new_cost": float(nc),
                "margin_pct": round(float(margin), 2) if margin is not None else None,
                "kind": "image",
            })
    return new_catalog, changes, new_policy


def load_config() -> Dict[str, Any]:
    cfg: Dict[str, Any] = {
        "text_threshold_pct": DEFAULT_TEXT_THRESHOLD,
        "image_threshold_pct": DEFAULT_IMAGE_THRESHOLD,
        "balance_alert_cny": DEFAULT_BALANCE_ALERT_CNY,
        "auto_reprice": True,
        "manual_costs": dict(DEFAULT_MANUAL_COSTS),
    }
    try:
        raw = json.loads(CONFIG_FILE.read_text(encoding="utf-8"))
        if isinstance(raw, dict):
            for k in ("text_threshold_pct", "image_threshold_pct", "balance_alert_cny"):
                if k in raw:
                    try:
                        cfg[k] = float(raw[k])
                    except (TypeError, ValueError):
                        pass
            if "auto_reprice" in raw:
                cfg["auto_reprice"] = bool(raw["auto_reprice"])
            if isinstance(raw.get("manual_costs"), dict):
                cfg["manual_costs"] = raw["manual_costs"]
    except Exception:
        pass
    return cfg


def save_config(cfg: Dict[str, Any]) -> None:
    CONFIG_FILE.parent.mkdir(parents=True, exist_ok=True)
    tmp = CONFIG_FILE.with_name(CONFIG_FILE.name + ".tmp")
    tmp.write_text(json.dumps(cfg, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, CONFIG_FILE)


def read_app_constants() -> Dict[str, Any]:
    """从 app.py 读站内常量（不用 import app，避免拉起整个服务）。"""
    out = dict(_FALLBACK_CONSTANTS)
    names = {
        "DISABLED_CHAT_MODELS": "disabled",
        "DOMAIN_MODEL_ALIASES": "aliases",
        "POJIA_CHAT_MODELS": "pojia",
        "IMAGE_MODEL": "image_model",
        "IMAGE_PRICES_CENTS": "image_prices",
    }
    try:
        tree = ast.parse(APP_FILE.read_text(encoding="utf-8"))
        for node in tree.body:
            if not isinstance(node, ast.Assign) or len(node.targets) != 1:
                continue
            t = node.targets[0]
            if isinstance(t, ast.Name) and t.id in names:
                try:
                    out[names[t.id]] = ast.literal_eval(node.value)
                except Exception:
                    pass
    except Exception:
        pass
    return out


def _short(exc: BaseException) -> str:
    if isinstance(exc, urllib.error.HTTPError):
        return "HTTP %s" % exc.code
    text = str(exc).strip().replace("\n", " ")
    return text[:140] or exc.__class__.__name__


_ENDPOINT_ERROR_KEYS = ("balance", "pricing", "status", "models:zl", "models:pojia")


def _is_transport_error(msg: Any) -> bool:
    """URL 打不开（TLS 握手/连接/解析超时）与 HTTP 401/403 这类业务报错分开看。"""
    s = str(msg or "").lower()
    return any(x in s for x in (
        "handshake", "timed out", "timeout", "name or service not known",
        "temporary failure in name resolution", "connection refused",
        "connection reset", "connection aborted", "remote end closed",
        "urlopen error", "ssl",
    ))


def _all_endpoints_transport_failed(errors: Any) -> bool:
    """5 个上游接口是否全都卡在网络/TLS 层。

    2027-01-01 17:42 的 5 items 就是同一场 TLS 握手超时：/v1/balance、pricing、
    service-status 和两把 key 的 /v1/models 全部 urlopen timeout。不是 5 个故障，
    也不代表余额不足或 key 失效；合成 1 条上游网络告警，避免把人叫去查错方向。
    """
    e = errors if isinstance(errors, dict) else {}
    if not all(k in e for k in _ENDPOINT_ERROR_KEYS):
        return False
    return all(_is_transport_error(e[k]) for k in _ENDPOINT_ERROR_KEYS)


def _probe_error_text(e: Exception) -> str:
    """最小探活失败时，带出上游返回的「余额或额度不足」这类短原因。"""
    if isinstance(e, urllib.error.HTTPError):
        raw = ""
        try:
            raw = e.read().decode("utf-8", "replace")[:500]
            obj = json.loads(raw)
            err = obj.get("error") if isinstance(obj, dict) else None
            if isinstance(err, dict):
                return "HTTP %s：%s" % (e.code, str(err.get("message") or err.get("code") or raw)[:120])
            if isinstance(err, str):
                return "HTTP %s：%s" % (e.code, err[:120])
        except Exception:
            pass
        return "HTTP %s：%s" % (e.code, (raw or str(e))[:120])
    return str(e).strip().replace("\n", " ")[:140] or e.__class__.__name__


# --------------------------------------------------------------------------
# 拉上游
# --------------------------------------------------------------------------


def fetch_json(url: str, key: str = "", timeout: int = 25) -> Any:
    headers = {"User-Agent": UA, "Accept": "application/json"}
    if key:
        headers["Authorization"] = "Bearer " + key
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        raw = r.read()
    return json.loads(raw.decode("utf-8", "replace"))


def probe_model(env: Dict[str, str], upstream_model: str,
                is_pojia: bool = False) -> Dict[str, Any]:
    """对 service-status 的滞后不健康标记做一次最小直连探活。

    只发一条 4 token 的短消息，200 且有 choices 即说明凭证/余额/模型通道可用。
    这里不用并发：2027-01-01 实测 4 并发时上游会把请求拖到 60 秒超时。
    """
    base = (env.get("KY_UPSTREAM_BASE") or env.get("ZL_BASE")
            or "https://api.zhankaiai.cn").rstrip("/")
    if is_pojia:
        base = (env.get("KY_POJIA_BASE") or base).rstrip("/")
        key = env.get("KY_POJIA_KEY") or ""
    else:
        key = env.get("KY_ZL_KEY") or env.get("ZL_KEY") or ""
    out: Dict[str, Any] = {"ok": False, "status": 0, "ms": 0, "error": ""}
    if not key:
        out["error"] = "未配置上游 key"
        return out
    payload = {
        "model": upstream_model,
        "messages": [{"role": "user", "content": "Reply OK only."}],
        "max_tokens": 4,
        "stream": False,
    }
    req = urllib.request.Request(
        base + "/v1/chat/completions",
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        headers={
            "Authorization": "Bearer " + key,
            "Content-Type": "application/json",
            "Accept-Encoding": "identity",
            "User-Agent": UA,
        },
        method="POST",
    )
    started = time.monotonic()
    try:
        with urllib.request.urlopen(req, timeout=PROBE_TIMEOUT_SEC) as r:
            raw = r.read()
            out["status"] = int(r.status)
            data = json.loads(raw.decode("utf-8", "replace"))
            out["ok"] = bool(r.status == 200 and isinstance(data, dict) and data.get("choices"))
            if not out["ok"]:
                out["error"] = "HTTP 200 但不是正常的 chat completion"
    except Exception as e:
        out["error"] = _probe_error_text(e)
        try:
            out["status"] = int(getattr(e, "code", 0) or 0)
        except (TypeError, ValueError):
            pass
    out["ms"] = int((time.monotonic() - started) * 1000)
    return out


def fetch_live(env: Dict[str, str]) -> Dict[str, Any]:
    """返回 {pricing,status,models:{zl,pojia},errors:{...}}（不鸣已下架）。"""
    base = (env.get("KY_UPSTREAM_BASE") or env.get("ZL_BASE") or "https://api.zhankaiai.cn").rstrip("/")
    pojia_base = (env.get("KY_POJIA_BASE") or base).rstrip("/")
    zl_key = env.get("KY_ZL_KEY") or env.get("ZL_KEY") or ""
    pojia_key = env.get("KY_POJIA_KEY") or ""

    ctx: Dict[str, Any] = {
        "pricing": None, "status": None, "balance": None,
        "mojo_pricing": None, "models": {}, "probes": {}, "errors": {},
    }

    try:
        ctx["pricing"] = fetch_json(base + "/api/pricing", zl_key)
    except Exception as e:
        ctx["errors"]["pricing"] = _short(e)
    try:
        ctx["status"] = fetch_json(base + "/api/service-status", zl_key)
    except Exception as e:
        ctx["errors"]["status"] = _short(e)
    try:
        ctx["balance"] = fetch_json(base + "/v1/balance", zl_key)
    except Exception as e:
        ctx["errors"]["balance"] = _short(e)

    for group, gbase, gkey in (
        ("zl", base, zl_key),
        ("pojia", pojia_base, pojia_key),
    ):
        if not gkey:
            ctx["errors"]["models:" + group] = "未配置 key"
            continue
        try:
            d = fetch_json(gbase + "/v1/models", gkey)
            data = d.get("data") if isinstance(d, dict) else None
            ids = []
            if isinstance(data, list):
                for row in data:
                    if isinstance(row, dict) and row.get("id"):
                        ids.append(str(row["id"]))
            ctx["models"][group] = ids
        except Exception as e:
            ctx["errors"]["models:" + group] = _short(e)

    # 0.12.184：MOJO 的文本 / 图片模型都走新渠道。成本从 MOJO /api/pricing
    # 读；权限从 MOJO /v1/models 读。它的 /api 价目是公开接口，但也带 key。
    mojo_base = (
        env.get("KY_MOJO_BASE") or env.get("MOJO_API_BASE")
        or mojo_channel.DEFAULT_API_BASE
    ).rstrip("/")
    if not mojo_base.endswith("/v1"):
        mojo_base += "/v1"
    mojo_root = mojo_base[:-3] if mojo_base.endswith("/v1") else mojo_base
    mojo_key = env.get("KY_MOJO_KEY") or env.get("MOJO_API_KEY") or ""
    try:
        ctx["mojo_pricing"] = fetch_json(mojo_root + "/api/pricing", mojo_key)
    except Exception as e:
        ctx["errors"]["mojo_pricing"] = _short(e)
    if not mojo_key:
        ctx["errors"]["models:mojo"] = "未配置 key"
    else:
        try:
            d = fetch_json(mojo_base + "/models", mojo_key)
            data = d.get("data") if isinstance(d, dict) else None
            ids = []
            if isinstance(data, list):
                for row in data:
                    if isinstance(row, dict) and row.get("id"):
                        ids.append(str(row["id"]))
            ctx["models"]["mojo"] = ids
        except Exception as e:
            ctx["errors"]["models:mojo"] = _short(e)

    # service-status 的 recent_logs_6h 是「近 6 小时日志失败占多数」，充值恢复后
    # 还会继续显示 unhealthy。这类条目逐个直连探活一次，成功就不当成故障。
    status = ctx.get("status")
    models = status.get("models") if isinstance(status, dict) else None
    if isinstance(models, dict):
        try:
            constants = read_app_constants()
        except Exception:
            constants = {}
        pojia = set(constants.get("pojia") or ())
        aliases = dict(constants.get("aliases") or {})
        pojia_ids = set(pojia)
        for name in pojia:
            try:
                pojia_ids.add(str(aliases.get(name) or name))
            except Exception:
                pass
        probes: Dict[str, Any] = {}
        for uid in sorted(models):
            st = models.get(uid)
            if not isinstance(st, dict) or st.get("healthy") is not False:
                continue
            if st.get("maintenance") or str(st.get("basis") or "") != "recent_logs_6h":
                continue
            probes[str(uid)] = probe_model(env, str(uid), str(uid) in pojia_ids)
        ctx["probes"] = probes
    return ctx


def fetch_live_with_retry(env: Dict[str, str]) -> Dict[str, Any]:
    """全接口网络失败时等 2 秒再完整拉一次；仍失败才交给 analyze 报 1 条网络告警。

    一次 TLS 握手超时可能只是瞬时抖动。这里只重试「5 个接口都是连接层失败」这种
    场景；HTTP 401/403、单接口错误不重试，马上按原来的细分告警走。
    """
    ctx = fetch_live(env)
    if _all_endpoints_transport_failed(ctx.get("errors") or {}):
        time.sleep(float(os.environ.get("KY_UPSTREAM_CHECK_RETRY_SEC") or "2"))
        ctx = fetch_live(env)
    return ctx


# --------------------------------------------------------------------------
# 计费表达式解析
# --------------------------------------------------------------------------

_NUM = r"([0-9]+(?:\.[0-9]+)?)"


def _mul_coef(expr: str, var: str) -> Optional[float]:
    """取 `p * 0.45` / `0.45 * p` 的数字（var 要有完整单词边界，不能把 cr 当 c）。"""
    m = re.search(r"(?<![A-Za-z0-9_])" + re.escape(var) + r"\s*\*\s*" + _NUM, expr)
    if m:
        return float(m.group(1))
    m = re.search(_NUM + r"\s*\*\s*" + re.escape(var) + r"(?![A-Za-z0-9_])", expr)
    if m:
        return float(m.group(1))
    return None


def parse_token_expr(expr: str) -> Optional[Dict[str, float]]:
    """`tier(\"text\", p * 0.45 + c * 2.25 + cr * 0.45)` → 元/百万 token。"""
    if not expr:
        return None
    inn = _mul_coef(expr, "p")
    out = _mul_coef(expr, "c")
    if inn is None or out is None:
        return None
    # 缓存读（cr）用多少、站内也按完整输入价收费，只会让实际毛利更高；
    # 这里只按最保守的 p / c 原价核算，cr 不参与调价比对。
    return {"in": inn, "out": out}


def parse_per_call_expr(expr: str) -> Optional[Dict[str, float]]:
    """Gemini 4 Argon 的表达式：tier(\"long\", 0.25*1000000) / tier(\"standard\", 0.16*1000000)。"""
    if not expr:
        return None
    out: Dict[str, float] = {}
    for label, key in (("standard", "standard"), ("long", "long")):
        m = re.search(
            r'tier\(\s*["\']' + label + r'["\']\s*,\s*' + _NUM + r"\s*\*\s*1_?0{6}\s*\)",
            expr,
        )
        if m:
            out[key] = float(m.group(1))
    if "standard" in out and "long" in out:
        return out
    return None


def parse_image_expr(row: Dict[str, Any]) -> Optional[float]:
    """GPT Image 2.5 的单张成本（元）。

    领域返回 billing_expr: (u(\"image_count\") * 0.31) * 1.0869565217。
    把 image_count 当 1，做一次只含数字和四则运算的求值。
    """
    expr = str(row.get("billing_expr") or "")
    if expr:
        e = re.sub(r'u\(\s*["\']image_count["\']\s*\)', "1", expr)
        if re.fullmatch(r"[0-9eE.+*/()\- ]+", e):
            try:
                val = eval(e, {"__builtins__": {}}, {})  # noqa: S307 - 只含数字和四则运算
                if isinstance(val, (int, float)) and val > 0:
                    return float(val)
            except Exception:
                pass
    try:
        mp = float(row.get("model_price") or 0)
        return mp if mp > 0 else None
    except (TypeError, ValueError):
        return None


# --------------------------------------------------------------------------
# 分析
# --------------------------------------------------------------------------


def _margin_fields_for_token(cfg: Dict[str, Any], costs: Dict[str, float]) -> List[Dict[str, Any]]:
    fields = []
    for key, label in (("in", "输入"), ("out", "输出")):
        sell = float(cfg.get(key) or 0)
        cost = float(costs.get(key) or 0)
        fields.append({
            "key": key, "label": label,
            "cost_yuan": cost, "sell_cents": sell,
            "margin_pct": (sell - cost * 100.0) / sell * 100.0 if sell else None,
        })
    return fields


def _margin_fields_for_per_call(cfg: Dict[str, Any], costs: Dict[str, float]) -> List[Dict[str, Any]]:
    fields = []
    for key, label, sell_key in (
        ("standard", "标准", "per_call"),
        ("long", "长上下文", "per_call_long"),
    ):
        sell = float(cfg.get(sell_key) or 0)
        cost = float(costs.get(key) or 0)
        fields.append({
            "key": key, "label": label,
            "cost_yuan": cost, "sell_cents": sell,
            "margin_pct": (sell - cost * 100.0) / sell * 100.0 if sell else None,
        })
    return fields


def _margin_fields_for_image(cfg: Dict[str, Any], cost: float, sell: float) -> List[Dict[str, Any]]:
    return [{
        "key": "per_image", "label": "每张",
        "cost_yuan": cost, "sell_cents": sell,
        "margin_pct": (sell - cost * 100.0) / sell * 100.0 if sell else None,
    }]


def _worst_margin(record: Dict[str, Any]) -> Optional[float]:
    vals = [f.get("margin_pct") for f in record.get("fields", []) if f.get("margin_pct") is not None]
    return min(vals) if vals else None


def _ref_price(new_cost: float, old_cost: float, old_sell: float) -> Optional[float]:
    """按原来的加价倍数，给一个参考售价（分）。"""
    if old_cost <= 0 or old_sell <= 0:
        return None
    return math.ceil(new_cost * 100.0 * (old_sell / (old_cost * 100.0)))


def analyze(
    ctx: Dict[str, Any],
    prices: Dict[str, Dict[str, Any]],
    cfg: Dict[str, Any],
    constants: Dict[str, Any],
    prev_costs: Optional[Dict[str, Any]] = None,
    now: Optional[float] = None,
) -> Dict[str, Any]:
    now = time.time() if now is None else now
    disabled = set(constants.get("disabled") or ())
    aliases = dict(constants.get("aliases") or {})
    pojia = set(constants.get("pojia") or ())
    buming = set(constants.get("buming") or ())
    mojo_chat_ids = set(mojo_channel.CHAT_MODEL_IDS)
    image_model = str(constants.get("image_model") or "gpt-image-2.5")
    image_prices = constants.get("image_prices") or {}

    issues: List[Dict[str, str]] = []

    def add(key: str, kind: str, msg: str) -> None:
        issues.append({"key": key, "kind": kind, "msg": msg})

    errors = ctx.get("errors") or {}
    network_down = _all_endpoints_transport_failed(errors)
    if network_down:
        detail = "；".join(
            dict.fromkeys(str(errors[k])[:120] for k in _ENDPOINT_ERROR_KEYS)
        )[:260]
        add("upstream_network_down", "upstream",
            "领域上游 5 个接口全部连不上（/v1/balance、/api/pricing、"
            "/api/service-status、ZL /v1/models、POJIA /v1/models）：%s"
            "。这是上游网络 / TLS 握手的连接异常，不是余额不足，也不是 key 失效；"
            "下一轮（30 分钟后）会自动复检。" % detail)

    # ---- 0. 上游账户余额 ----
    balance = ctx.get("balance")
    if isinstance(balance, dict):
        try:
            available = float(balance.get("available"))
        except (TypeError, ValueError):
            available = None
        if available is not None:
            balance_threshold = float(cfg.get("balance_alert_cny", DEFAULT_BALANCE_ALERT_CNY))
            if available <= 0:
                add("upstream_balance_empty", "upstream",
                    "领域上游账户余额已用尽（¥%.2f）。所有模型都会 403「余额或额度不足」，"
                    "业务会连带 502；请立即充值。" % available)
            elif available < balance_threshold:
                add("upstream_balance_low", "upstream",
                    "领域上游账户余额偏低（¥%.2f，低于 ¥%.2f 预警线）。"
                    "余额耗尽会让所有模型 403、业务 502，请尽快充值。"
                    % (available, balance_threshold))
    elif "balance" in errors and not network_down:
        add("upstream_balance_down", "upstream",
            "领域 /v1/balance 拉取失败：%s（无法确认上游余额）" % errors["balance"])

    # ---- 1. 上游接口 / 鉴权 ----
    pricing = ctx.get("pricing")
    pricing_usable = False
    if "pricing" in errors:
        if not network_down:
            add("upstream_pricing_down", "upstream",
                "领域 /api/pricing 拉取失败：%s（拿不到上游价目，利润暂无法核算）" % errors["pricing"])
    elif not isinstance(pricing, dict):
        add("upstream_pricing_bad", "upstream", "领域 /api/pricing 返回的不是 JSON 对象")
    else:
        tier = str(pricing.get("pricing_tier") or "")
        if pricing.get("success") is False:
            add("upstream_pricing_success", "upstream", "领域 /api/pricing success=false")
        if pricing.get("authenticated") is not True:
            add("upstream_pricing_auth", "upstream",
                "领域 /api/pricing 不是登录后的价目（authenticated=%r, tier=%r）—— 上游 key 可能失效，利润核算已跳过"
                % (pricing.get("authenticated"), pricing.get("pricing_tier")))
        elif tier not in ("fan", "partner", ""):
            add("upstream_pricing_tier", "upstream",
                "领域 /api/pricing 的 pricing_tier=%r，不认识（只认 fan / partner）—— 利润核算已跳过"
                % pricing.get("pricing_tier"))
        else:
            pricing_usable = isinstance(pricing.get("data"), list) and bool(pricing.get("data"))
            if not pricing_usable:
                add("upstream_pricing_empty", "upstream", "领域 /api/pricing 没有 data 列表")

    text_rows: Dict[str, Dict[str, Any]] = {}
    if pricing_usable:
        for row in pricing.get("data") or []:
            if not isinstance(row, dict):
                continue
            if "文本" in str(row.get("tags") or ""):
                name = str(row.get("model_name") or row.get("id") or "")
                if name:
                    text_rows[name] = row

    mojo_pricing_data = ctx.get("mojo_pricing")
    mojo_usable = isinstance(mojo_pricing_data, dict) and isinstance(
        mojo_pricing_data.get("data"), list
    )
    mojo_rows: Dict[str, Dict[str, Any]] = {}
    if mojo_usable:
        for row in mojo_pricing_data.get("data") or []:
            if isinstance(row, dict) and row.get("model_name"):
                mojo_rows[str(row["model_name"])] = row
    if "mojo_pricing" in errors:
        add("mojo_pricing_down", "upstream",
            "MOJO /api/pricing 拉取失败：%s（新渠道的成本 / 利润 / 自动跟价暂不可用）"
            % errors["mojo_pricing"])
    elif not mojo_usable and any(m in mojo_chat_ids for m in prices):
        add("mojo_pricing_bad", "upstream", "MOJO /api/pricing 返回的不是有效 JSON")
    try:
        image_catalog_data = image_models.load()
    except Exception as exc:
        image_catalog_data = {"models": [], "default_model": "", "default_variant": ""}
        add("mojo_image_catalog", "upstream", "image_models.json 读取失败：%s" % str(exc)[:120])

    status = ctx.get("status")
    status_models: Dict[str, Any] = {}
    status_ok = False
    if "status" in errors:
        if not network_down:
            add("upstream_status_down", "upstream",
                "领域 /api/service-status 拉取失败：%s" % errors["status"])
    elif not isinstance(status, dict):
        add("upstream_status_bad", "upstream", "领域 /api/service-status 返回的不是 JSON 对象")
    else:
        status_models = status.get("models") if isinstance(status.get("models"), dict) else {}
        status_ok = bool(status_models)
        if not status_models:
            add("upstream_status_empty", "upstream", "领域 /api/service-status 的 models 为空")
        gen = status.get("generated_at")
        try:
            age_h = (now - float(gen)) / 3600.0
            if age_h > STATUS_STALE_H:
                add("upstream_status_stale", "upstream",
                    "领域 /api/service-status 已 %.1f 小时未更新（生成于 %s）"
                    % (age_h, time.strftime("%m-%d %H:%M", time.localtime(float(gen)))))
        except (TypeError, ValueError, OSError):
            pass

    # ---- 2. 站内在售的模型清单 ----
    active = [m for m in prices if m not in disabled]

    def group_of(model: str) -> str:
        if model in mojo_chat_ids:
            return "mojo"
        if model in pojia:
            return "pojia"
        if model in buming:
            return "buming"
        return "zl"

    def upstream_id(model: str) -> str:
        return str(aliases.get(model) or model)

    expected_models: Dict[str, List[str]] = {"zl": [], "pojia": [], "buming": [], "mojo": []}
    for m in active:
        expected_models[group_of(m)].append(m)
    # 图片模型现在也走 MOJO，由 image_models.json 单独管。

    # ---- 3. /v1/models 权限 ----
    for group in ("zl", "pojia", "mojo"):
        if "models:" + group in errors:
            if network_down:
                continue
            add("upstream_models_down_" + group, "upstream",
                "%s key 的 /v1/models 拉取失败：%s" % (group.upper(), errors["models:" + group]))
            continue
        ids = set(ctx.get("models", {}).get(group) or [])
        if not ids:
            add("upstream_models_empty_" + group, "upstream",
                "%s key 的 /v1/models 是空的" % group.upper())
            continue
        for m in expected_models[group]:
            uid = m if group != "zl" else upstream_id(m)
            if uid not in ids:
                add("upstream_no_permission:" + m, "permission",
                    "%s 不在 %s key 的 /v1/models 里 —— 上游 token 可能被收回权限"
                    % (m, group.upper()))

    # ---- 4. service-status 健康 ----
    probes = ctx.get("probes") if isinstance(ctx.get("probes"), dict) else {}
    probe_recovered: List[str] = []
    if status_ok:
        used_for_status: List[Tuple[str, str]] = []
        for m in active:
            if group_of(m) in ("buming", "mojo"):
                continue
            uid = upstream_id(m)
            used_for_status.append((m, uid))
        for site_name, uid in used_for_status:
            st = status_models.get(uid)
            if st is None:
                add("upstream_status_missing:" + site_name, "upstream",
                    "%s 不在领域 /api/service-status 里" % site_name)
            elif isinstance(st, dict) and st.get("healthy") is False:
                probe = probes.get(uid)
                if isinstance(probe, dict) and probe.get("ok"):
                    probe_recovered.append(site_name)
                    continue
                extra = ""
                if isinstance(probe, dict) and probe:
                    extra = "（刚直连实测仍失败：%s）" % str(
                        probe.get("error") or ("HTTP %s" % probe.get("status") or "无响应")
                    )[:120]
                add("upstream_unhealthy:" + site_name, "upstream",
                    "%s 上游 service-status = 不健康%s" % (site_name, extra))

    # ---- 5. 上游文本目录：站内在售的还在吗 / 有没有新模型 ----
    if pricing_usable:
        for m in active:
            if group_of(m) in ("buming", "mojo"):
                continue  # 不鸣 / MOJO 模型不在领域 /api/pricing 里
            uid = upstream_id(m)
            if uid not in text_rows and m not in text_rows:
                add("upstream_pricing_missing:" + m, "permission",
                    "%s 已不在领域 /api/pricing 的文本目录里" % m)

        known = set(prices) | set(aliases.values()) | disabled
        for uid in sorted(text_rows):
            if uid not in known:
                row = text_rows[uid]
                info = ""
                c = parse_token_expr(str(row.get("billing_expr") or ""))
                if c:
                    info = "；上游价 %.4g / %.4g 元每百万" % (c["in"], c["out"])
                add("upstream_new_model:" + uid, "new_model",
                    "上游新增文本模型 %s（未定价，未上架）%s" % (uid, info))

    # ---- 6. 解析成本，算毛利率 ----
    margins: List[Dict[str, Any]] = []
    current_costs: Dict[str, Any] = {}
    expr_bad: List[str] = []
    manual = cfg.get("manual_costs") or {}

    for m in active:
        pcfg = prices.get(m) or {}
        kind = "per_call" if str(pcfg.get("mode") or "") == "per_call" else "token"
        costs: Optional[Dict[str, float]] = None
        source = "live"

        if group_of(m) == "mojo":
            if not mojo_usable:
                continue
            source = "mojo"
            row = mojo_rows.get(m)
            if row is None:
                add("mojo_pricing_missing:" + m, "permission",
                    "%s 已不在 MOJO /api/pricing 的文本目录里" % m)
                continue
            expr = str(row.get("billing_expr") or "")
            costs = mojo_pricing.chat_cost(row, kind)
            if not costs:
                expr_bad.append(m)
                add("mojo_billing_expr:" + m, "pricing",
                    "%s 的 MOJO 计费表达式解析失败：%s" % (m, expr[:160] or "(空)"))
                continue
        elif group_of(m) == "buming":
            source = "manual"
            mc = manual.get(m)
            if isinstance(mc, dict) and mc.get("in") is not None and mc.get("out") is not None:
                costs = {"in": float(mc["in"]), "out": float(mc["out"])}
            else:
                add("upstream_manual_cost_missing:" + m, "pricing",
                    "%s 是不鸣 AI 模型，没有公开价目，也没配手工成本" % m)
                continue
        else:
            row = text_rows.get(upstream_id(m)) or text_rows.get(m)
            if row is None:
                continue
            expr = str(row.get("billing_expr") or "")
            if kind == "per_call":
                costs = parse_per_call_expr(expr)
            else:
                costs = parse_token_expr(expr)
            if not costs:
                expr_bad.append(m)
                add("upstream_billing_expr:" + m, "pricing",
                    "%s 的上游计费表达式解析失败：%s" % (m, expr[:160] or "(空)"))
                continue

        fields = (
            _margin_fields_for_per_call(pcfg, costs)
            if kind == "per_call"
            else _margin_fields_for_token(pcfg, costs)
        )
        rec = {
            "model": m, "kind": kind, "source": source,
            "threshold_pct": float(cfg.get("text_threshold_pct", DEFAULT_TEXT_THRESHOLD)),
            "fields": fields,
        }
        worst = _worst_margin(rec)
        rec["worst_margin_pct"] = worst
        rec["below_threshold"] = bool(worst is not None and worst < rec["threshold_pct"])
        margins.append(rec)
        current_costs[m] = {"kind": kind, "cost": costs}

    # ---- 7. 图片（MOJO 7 个型号 / 16 个 SKU） ----
    # 图片价格在 image_models.json，成本从 MOJO /api/pricing 的 billing_expr 求值。
    # 每个 SKU 写一条 — 自动跟价会按变体一一对应改 price_cents。
    if image_catalog_data.get("models") and mojo_usable:
        img_costs, bad_skus = mojo_pricing.image_cost_map(image_catalog_data, mojo_pricing_data)
        for im in image_catalog_data.get("models") or []:
            if not isinstance(im, dict):
                continue
            mid = str(im.get("id") or "")
            for variant in im.get("variants") or []:
                if not isinstance(variant, dict):
                    continue
                key = str(variant.get("key") or "")
                sku = "image:%s/%s" % (mid, key)
                icost = float((img_costs.get(mid) or {}).get(key) or 0)
                sell = float(variant.get("price_cents") or 0)
                if icost <= 0:
                    if ("%s/%s" % (mid, key)) in bad_skus:
                        add("mojo_image_billing_expr:" + sku, "pricing",
                            "%s 的 MOJO 图片计费表达式无法解析" % sku)
                    else:
                        add("mojo_image_pricing_missing:" + sku, "permission",
                            "%s 已不在 MOJO /api/pricing 目录里" % mid)
                    continue
                count = int(im.get("count_per_request") or 1)
                label = "每次（%d 张）" % count if count > 1 else "每张"
                rec = {
                    "model": sku, "kind": "image", "source": "mojo",
                    "threshold_pct": float(cfg.get("image_threshold_pct", DEFAULT_IMAGE_THRESHOLD)),
                    "fields": [{
                        "key": "per_image", "label": label,
                        "cost_yuan": icost, "sell_cents": sell,
                        "margin_pct": ((sell - icost * 100.0) / sell * 100.0) if sell else None,
                    }],
                }
                rec["worst_margin_pct"] = _worst_margin(rec)
                rec["below_threshold"] = bool(
                    rec["worst_margin_pct"] is not None
                    and rec["worst_margin_pct"] < rec["threshold_pct"]
                )
                margins.append(rec)
                current_costs[sku] = {"kind": "image", "cost": {"per_image": icost}}

    # ---- 8. 上游调价（和上次快照比）----
    price_changes: List[Dict[str, Any]] = []
    if prev_costs:
        by_model = {r["model"]: r for r in margins}
        for m, cur in current_costs.items():
            old = prev_costs.get(m)
            if not isinstance(old, dict):
                continue
            oldc = old.get("cost") or {}
            newc = cur.get("cost") or {}
            for field, nv in newc.items():
                ov = oldc.get(field)
                try:
                    if ov is None or abs(float(ov) - float(nv)) <= 1e-9:
                        continue
                except (TypeError, ValueError):
                    if ov == nv:
                        continue
                pct = ((float(nv) - float(ov)) / float(ov) * 100.0) if float(ov or 0) else 0.0
                rec = by_model.get(m)
                fld = None
                if rec:
                    for f in rec["fields"]:
                        if f["key"] == field:
                            fld = f
                            break
                price_changes.append({
                    "model": m, "field": field,
                    "old": float(ov), "new": float(nv), "pct": pct,
                    "sell_cents": fld["sell_cents"] if fld else None,
                    "margin_after_pct": fld.get("margin_pct") if fld else None,
                })
                label = (fld or {}).get("label") or field
                unit = "元/张" if cur.get("kind") == "image" else (
                    "元/次" if cur.get("kind") == "per_call" else "元/百万")
                txt = "%s %s %.4g → %.4g %s（%+.1f%%）" % (m, label, float(ov), float(nv), unit, pct)
                if fld and fld.get("margin_pct") is not None:
                    txt += "；按现价 %g 分，毛利率 %.1f%%" % (fld["sell_cents"], fld["margin_pct"])
                    ref = _ref_price(float(nv), float(ov), float(fld["sell_cents"]))
                    if ref is not None:
                        txt += "（原加价 %.2f×，参考售价 %g 分）" % (
                            fld["sell_cents"] / (float(ov) * 100.0), ref)
                add("upstream_price_change:%s:%s:%s" % (m, field, ("%.6g" % float(nv))),
                    "price_change", txt)

    # ---- 9. 毛利率低于阈值 ----
    for rec in margins:
        if not rec.get("below_threshold"):
            continue
        m = rec["model"]
        th = rec["threshold_pct"]
        parts = []
        for f in rec["fields"]:
            if f.get("margin_pct") is None:
                continue
            if f["margin_pct"] < th:
                if rec["kind"] == "image":
                    parts.append("%.1f%%（成本 %.2f → 售价 %g 分/张）"
                                 % (f["margin_pct"], f["cost_yuan"] * 100, f["sell_cents"]))
                elif rec["kind"] == "per_call":
                    parts.append("%s %.1f%%（成本 %g → 售价 %g 分/次）"
                                 % (f["label"], f["margin_pct"],
                                    f["cost_yuan"] * 100, f["sell_cents"]))
                else:
                    parts.append("%s %.1f%%（成本 %g → 售价 %g 分/百万）"
                                 % (f["label"], f["margin_pct"],
                                    f["cost_yuan"] * 100, f["sell_cents"]))
        if not parts:
            continue
        msg = "%s 毛利率低于 %.0f%%：%s" % (m, th, "；".join(parts))
        # 想回到预警线，售价至少应该是多少（用最差的那一项算）
        worst_field = min(rec["fields"], key=lambda f: f.get("margin_pct") or 1e9)
        if worst_field.get("cost_yuan") and 0 < th < 100:
            floor_price = math.ceil(worst_field["cost_yuan"] * 100.0 / (1.0 - th / 100.0))
            unit = {"image": "分/张", "per_call": "分/次"}.get(rec["kind"], "分/百万")
            msg += "；要回到 %.0f%% 以上，%s 至少该卖 %g %s" % (th, worst_field["label"], floor_price, unit)
        add("upstream_margin_low:%s:%s" % (m, rec["kind"]), "margin", msg)

    # sort for stable output
    order = {"upstream": 0, "permission": 1, "pricing": 2, "new_model": 3,
             "price_change": 4, "margin": 5}
    issues.sort(key=lambda x: (order.get(x.get("kind"), 9), x.get("key", "")))
    return {
        "checked_at": now,
        "balance": balance if isinstance(balance, dict) else None,
        "probes": probes,
        "probe_recovered": probe_recovered,
        "issues": issues,
        "margins": margins,
        "price_changes": price_changes,
        "current_costs": current_costs,
        "n_active": len(active),
        "n_priced": len(margins),
        "thresholds": {
            "text": float(cfg.get("text_threshold_pct", DEFAULT_TEXT_THRESHOLD)),
            "image": float(cfg.get("image_threshold_pct", DEFAULT_IMAGE_THRESHOLD)),
            "balance_cny": float(cfg.get("balance_alert_cny", DEFAULT_BALANCE_ALERT_CNY)),
        },
        "network_down": network_down,
        "expr_bad": expr_bad,
    }


def compose_message(report: Dict[str, Any]) -> str:
    order = ["upstream", "permission", "pricing", "new_model", "price_change",
             "auto_price", "margin"]
    titles = {
        "upstream": "🩺 上游服务",
        "permission": "🔐 上游目录 / 权限",
        "pricing": "💱 上游价目",
        "new_model": "🆕 上游新增文本模型",
        "price_change": "💸 上游调价 / 利润变化",
        "auto_price": "🤖 已按当前配置自动调价",
        "margin": "📉 利润预警",
    }
    issues = report.get("issues") or []
    lines = ["**【跨领域】🩺 上游体检发现 %d 项问题**" % len(issues), ""]
    for kind in order:
        group = [i for i in issues if i.get("kind") == kind]
        if not group:
            continue
        lines.append("**%s**" % titles.get(kind, kind))
        for i in group:
            lines.append("- " + i["msg"])
        lines.append("")
    lines.append("（每 30 分钟自动看一次；上游成本变动会按当前配置自动改售价；"
                 "同样的 6 小时内不重复推，恢复后下次再有会立刻推）")
    return "\n".join(lines).strip()


# --------------------------------------------------------------------------
# 状态 / 通知
# --------------------------------------------------------------------------


def _load_state() -> Dict[str, Any]:
    try:
        d = json.loads(STATE_FILE.read_text(encoding="utf-8"))
        if isinstance(d, dict):
            return d
    except Exception:
        pass
    return {}


def _save_state(state: Dict[str, Any]) -> None:
    STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
    tmp = STATE_FILE.with_name(STATE_FILE.name + ".tmp")
    tmp.write_text(json.dumps(state, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, STATE_FILE)


def _cooldown_h(issue: Dict[str, str]) -> float:
    if issue.get("kind") == "margin":
        return MARGIN_THROTTLE_H
    if issue.get("kind") == "new_model":
        return NEW_MODEL_THROTTLE_H
    return THROTTLE_H


def _send_notice(text: str) -> bool:
    """走无限主机的 notify.py → 同一个企业微信机器人。"""
    script = (
        "import sys\n"
        "sys.path.insert(0, '/opt/new-api')\n"
        "import notify\n"
        "notify.load_env(notify.ENV_PATH)\n"
        "text = " + repr(text) + "\n"
        "rc = notify.send(text, '跨领域 · 上游体检')\n"
        "raise SystemExit(0 if rc == 0 else 1)\n"
    )
    try:
        r = subprocess.run(
            ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10",
             "wuxian-cn", "/usr/bin/python3", "-"],
            input=script.encode("utf-8"), capture_output=True, timeout=45,
        )
    except Exception as e:
        print("notify ssh failed:", str(e)[:160], flush=True)
        return False
    if r.returncode != 0:
        tail = (r.stderr or r.stdout or b"").decode("utf-8", "replace").strip()
        print("notify failed rc=%s: %s" % (r.returncode, tail[-200:]), flush=True)
        return False
    return True


def _summary_line(report: Dict[str, Any]) -> str:
    ms = [r for r in report.get("margins") or [] if r.get("worst_margin_pct") is not None]
    if not ms:
        return "已核 0 个模型"
    lo = min(ms, key=lambda r: r["worst_margin_pct"])
    return "%d 个在售模型/SKU 已核，最低毛利率 %.1f%%（%s）" % (
        report.get("n_priced", 0), lo["worst_margin_pct"], lo["model"])


def main(argv: Optional[List[str]] = None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    if "--help" in argv or "-h" in argv:
        print(__doc__)
        return 0
    as_json = "--json" in argv
    dry = "--dry-run" in argv
    force = "--force" in argv
    as_test = "--test" in argv

    cfg = load_config()

    if "--set-threshold" in argv:
        idx = argv.index("--set-threshold")
        try:
            val = float(argv[idx + 1])
            if not (0 < val < 100):
                raise ValueError
        except Exception:
            print("用法：--set-threshold 50（0–100 的百分比）", file=sys.stderr)
            return 2
        cfg["text_threshold_pct"] = val
        save_config(cfg)
        print("文本毛利率预警线已设为 %.1f%%（%s）" % (val, CONFIG_FILE))
        return 0

    if "--set-image-threshold" in argv:
        idx = argv.index("--set-image-threshold")
        try:
            val = float(argv[idx + 1])
            if not (0 < val < 100):
                raise ValueError
        except Exception:
            print("用法：--set-image-threshold 15（0–100 的百分比）", file=sys.stderr)
            return 2
        cfg["image_threshold_pct"] = val
        save_config(cfg)
        print("图片毛利率预警线已设为 %.1f%%（%s）" % (val, CONFIG_FILE))
        return 0

    if "--set-balance-threshold" in argv:
        idx = argv.index("--set-balance-threshold")
        try:
            val = float(argv[idx + 1])
            if not (0 < val < 100000):
                raise ValueError
        except Exception:
            print("用法：--set-balance-threshold 30（大于 0、小于 100000 的元数）", file=sys.stderr)
            return 2
        cfg["balance_alert_cny"] = val
        save_config(cfg)
        print("上游余额预警线已设为 ¥%.2f（%s）" % (val, CONFIG_FILE))
        return 0

    if as_test:
        ok = _send_notice(
            "**【跨领域】🧪 上游体检通知通道自测**\n\n"
            "收到这条说明：跨领域上游体检 → 无限 notify.py → 企业微信 这条通道正常。")
        print("test sent" if ok else "test failed")
        return 0 if ok else 1

    env = load_env()
    prices = load_chat_prices()
    constants = read_app_constants()
    state = _load_state()
    prev_costs = state.get("costs") if isinstance(state.get("costs"), dict) else None

    ctx = fetch_live_with_retry(env)
    report = analyze(ctx, prices, cfg, constants, prev_costs=prev_costs)

    if as_json:
        out = {k: report[k] for k in ("checked_at", "balance", "probes",
                                       "probe_recovered", "issues", "margins",
                                       "price_changes", "n_active", "n_priced",
                                       "network_down",
                                       "thresholds")}
        print(json.dumps(out, ensure_ascii=False, indent=2, default=str))
        return 1 if report["issues"] else 0

    if dry:
        print(compose_message(report) if report["issues"] else "OK " + _summary_line(report))
        return 1 if report["issues"] else 0

    auto_repriced: List[Dict[str, Any]] = []
    if cfg.get("auto_reprice", True) and report.get("current_costs"):
        try:
            policy = load_pricing_policy()
            if isinstance(policy.get("models"), dict):
                new_prices, auto_repriced, new_policy = plan_auto_reprice(
                    prices, report["current_costs"], policy)
                if new_policy != policy:
                    _write_json_atomic(POLICY_FILE, new_policy)
                if auto_repriced:
                    old_doc = json.loads(PRICES_FILE.read_text(encoding="utf-8"))
                    _write_json_atomic(BASELINE_FILE, {
                        "date": time.strftime("%Y-%m-%d"),
                        "source": "上一轮价目（自动调价前，%s）"
                                  % time.strftime("%Y-%m-%d %H:%M:%S"),
                        "chat": old_doc.get("chat") or {},
                    })
                    new_doc = dict(old_doc)
                    new_doc["chat"] = new_prices
                    new_doc["auto_updated_at"] = time.strftime("%Y-%m-%d %H:%M:%S")
                    _write_json_atomic(PRICES_FILE, new_doc)
                    prices = load_chat_prices()
                    report = analyze(ctx, prices, cfg, constants, prev_costs=prev_costs)
                    report["auto_repriced"] = auto_repriced
                    bits = []
                    for c in auto_repriced:
                        bit = "%s %s %s→%s 分（成本 %.4g→%.4g）" % (
                            c["model"], c["label"], c["old_price"], c["new_price"],
                            c["old_cost"], c["new_cost"])
                        if c.get("margin_pct") is not None:
                            bit += "，毛利 %.1f%%" % c["margin_pct"]
                        bits.append(bit)
                    report["issues"].append({
                        "key": "auto_price:" + ",".join(sorted(
                            "%s:%s:%.7g" % (c["model"], c["field"], c["new_cost"])
                            for c in auto_repriced
                        )),
                        "kind": "auto_price",
                        "msg": "上游成本变了，已按当前配置自动调价：" + "；".join(bits),
                    })
                    print(time.strftime("%F %T"), "auto repriced:",
                          [(c["model"], c["field"], c["old_price"], c["new_price"])
                           for c in auto_repriced], flush=True)
        except Exception as e:
            print(time.strftime("%F %T"), "auto reprice failed:", str(e)[:200], flush=True)

    # 0.12.184：MOJO 图片模型也自动跟价（7 个型号 / 16 个 SKU）。
    if cfg.get("auto_reprice", True) and report.get("current_costs"):
        try:
            chat_auto_repriced = list(report.get("auto_repriced") or [])
            image_catalog = image_models.load()
            image_policy = load_pricing_policy()
            new_image_catalog, image_auto, new_image_policy = plan_image_auto_reprice(
                image_catalog, report["current_costs"], image_policy
            )
            if new_image_policy != image_policy:
                _write_json_atomic(POLICY_FILE, new_image_policy)
            if image_auto:
                _write_json_atomic(image_models.CATALOG_FILE, new_image_catalog)
                report = analyze(ctx, prices, cfg, constants, prev_costs=prev_costs)
                all_auto = chat_auto_repriced + image_auto
                report["auto_repriced"] = all_auto
                bits = []
                for c in all_auto:
                    bit = "%s %s %s→%s 分（成本 %.4g→%.4g）" % (
                        c["model"], c["label"], c["old_price"], c["new_price"],
                        c["old_cost"], c["new_cost"])
                    if c.get("margin_pct") is not None:
                        bit += "，毛利 %.1f%%" % c["margin_pct"]
                    bits.append(bit)
                report["issues"].append({
                    "key": "auto_price:" + ",".join(sorted(
                        "%s:%s:%.7g" % (c["model"], c["field"], c["new_cost"])
                        for c in all_auto
                    )),
                    "kind": "auto_price",
                    "msg": "上游成本变了，已按当前配置自动调价：" + "；".join(bits),
                })
                print(time.strftime("%F %T"), "image auto repriced:",
                      [(c["model"], c["field"], c["old_price"], c["new_price"])
                       for c in image_auto], flush=True)
        except Exception as e:
            print(time.strftime("%F %T"), "image auto reprice failed:", str(e)[:200], flush=True)

    now = time.time()
    if "checked_at" in report:
        report["checked_at"] = now

    alerts = state.get("alerts") if isinstance(state.get("alerts"), dict) else {}
    issues = report["issues"]
    current_keys = {i["key"] for i in issues}
    fresh = []
    for it in issues:
        last = alerts.get(it["key"])
        try:
            last = float(last) if last is not None else 0.0
        except (TypeError, ValueError):
            last = 0.0
        if force or not last or now - last >= _cooldown_h(it) * 3600.0:
            fresh.append(it)

    sent_ok = True
    if fresh:
        text = compose_message({"issues": fresh})
        if len(fresh) < len(issues):
            text += "\n\n（另有 %d 项在静默期内，本次不重复推）" % (len(issues) - len(fresh))
        sent_ok = _send_notice(text)
        print(time.strftime("%F %T"), "issue(s):", [i["key"] for i in fresh],
              "sent" if sent_ok else "send FAILED", flush=True)
    elif issues:
        print(time.strftime("%F %T"), "still %d issue(s), in quiet period" % len(issues), flush=True)
    else:
        print(time.strftime("%F %T"), "OK", _summary_line(report), flush=True)

    # 报警状态：只保留还在的问题；本轮真正推出去的才记时间
    new_alerts = {k: v for k, v in alerts.items() if k in current_keys}
    if sent_ok:
        for i in fresh:
            new_alerts[i["key"]] = now
    state["alerts"] = new_alerts

    # 首次运行 / 成功通知之后，才把这次成本写成下一轮的「上次价」。
    # 这样发送失败时下一轮还能重新抓到调价。
    costs = report.get("current_costs") or {}
    if sent_ok:
        merged = dict(prev_costs or {})
        merged.update(costs)
        state["costs"] = merged
        state["checked_at"] = now
    elif not prev_costs:
        # 第一次拿不到通知也先不写基线，下一轮继续当首次。
        pass
    state["last_result"] = {
        "at": now,
        "issues": [i["key"] for i in issues],
        "n_priced": report.get("n_priced", 0),
        "min_margin_pct": min(
            [r["worst_margin_pct"] for r in report.get("margins") or []
             if r.get("worst_margin_pct") is not None], default=None),
    }
    try:
        _save_state(state)
    except Exception as e:
        print("save state failed:", str(e)[:160], flush=True)
    return 1 if issues else 0


if __name__ == "__main__":
    sys.exit(main())
