#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""跨领域 · 站点提醒（cron 每分钟）

推送两类订单：
  1. 用户已点「我已付款」、等站长审核的订单（优先）
  2. 刚下单、还没点「我已付款」的订单（15 分钟内有效）
新注册用户不逐条推：`--user-summary` 模式由 cron 在每天 10:30 / 21:00
汇总一次（有新增才发），按 users.id 增量。

去重状态：data/order_alerts_state.json
推送：SSH 到无限主机调 notify.py → 和无限共用同一个企业微信机器人，
正文都带【跨领域】前缀。
"""
from __future__ import annotations

import argparse
import json
import os
import sqlite3
import subprocess
import time
from pathlib import Path
from typing import Any, Dict, List

HERE = Path(__file__).resolve().parent
DB_PATH = Path(os.environ.get("KY_DB") or (HERE / "data" / "kuayulingyu.db"))
STATE_PATH = Path(
    os.environ.get("KY_ORDER_ALERTS_STATE") or (HERE / "data" / "order_alerts_state.json")
)
SITE = (os.environ.get("KY_SITE_URL") or "https://kliyu.cn").rstrip("/")
UNPAID_TTL_MIN = int(os.environ.get("KY_ORDER_UNPAID_MIN") or 15)
PAID_TTL_HOURS = int(os.environ.get("KY_ORDER_PAID_HOURS") or 24)
CHANNEL_NAMES = {"alipay": "支付宝", "wechat": "微信"}


def log(*args: Any) -> None:
    print(time.strftime("%Y-%m-%d %H:%M:%S"), *args, flush=True)


def load_state() -> Dict[str, Any]:
    state: Any = None
    try:
        state = json.loads(STATE_PATH.read_text(encoding="utf-8"))
    except Exception:
        pass
    if not isinstance(state, dict):
        state = {}
    for key in ("unpaid", "paid"):
        if not isinstance(state.get(key), dict):
            state[key] = {}
    return state


def save_state(state: Dict[str, Any]) -> None:
    try:
        STATE_PATH.parent.mkdir(parents=True, exist_ok=True)
        temp = STATE_PATH.with_name(STATE_PATH.name + ".tmp")
        temp.write_text(json.dumps(state, ensure_ascii=False), encoding="utf-8")
        os.replace(temp, STATE_PATH)
    except Exception as e:
        log("save state failed:", str(e)[:160])


def _age_seconds(value: str) -> float:
    try:
        return time.time() - time.mktime(time.strptime(str(value), "%Y-%m-%d %H:%M:%S"))
    except Exception:
        return 1e12


def _send_via_wuxian(text: str) -> bool:
    """走无限主机的 notify.py → 同一个企业微信机器人（正文带【跨领域】）。"""
    script = (
        "import sys\n"
        "sys.path.insert(0, '/opt/new-api')\n"
        "import notify\n"
        "notify.load_env(notify.ENV_PATH)\n"
        "text = " + repr(text) + "\n"
        "rc = notify.send(text, '跨领域 · 充值订单')\n"
        "raise SystemExit(0 if rc == 0 else 1)\n"
    )
    try:
        r = subprocess.run(
            ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10", "wuxian-cn",
             "/usr/bin/python3", "-"],
            input=script.encode("utf-8"),
            capture_output=True,
            timeout=45,
        )
    except Exception as e:
        log("notify ssh failed:", str(e)[:160])
        return False
    if r.returncode != 0:
        tail = (r.stderr or r.stdout or b"").decode("utf-8", "replace").strip()
        log("notify failed rc=%s: %s" % (r.returncode, tail[-200:]))
        return False
    out = (r.stdout or b"").decode("utf-8", "replace").strip()
    if out:
        log("notify ok:", out[-120:])
    return True


def _paid_text(row: sqlite3.Row) -> str:
    channel = CHANNEL_NAMES.get(str(row["channel"] or ""), str(row["channel"] or ""))
    amount = (row["amount_cents"] or 0) / 100.0
    pay = (row["pay_cents"] or row["amount_cents"] or 0) / 100.0
    who = row["email"] or ("用户%s" % row["user_id"])
    return (
        "**💳【跨领域】有已付款订单待确认**\n\n"
        "> 用户：%s（#%s）\n"
        "> 充值 ¥%.2f / 实付 ¥%.2f · %s\n"
        "> 订单：`%s`\n"
        "> 标记付款：%s\n\n"
        "审核：浏览器打开 %s/#/admin\n"
        "（企业微信里站内链接可能被拦，复制地址到浏览器）"
    ) % (who, row["user_id"], amount, pay, channel, row["id"],
         str(row["paid_at"])[5:16], SITE)


def _unpaid_text(row: sqlite3.Row) -> str:
    channel = CHANNEL_NAMES.get(str(row["channel"] or ""), str(row["channel"] or ""))
    amount = (row["amount_cents"] or 0) / 100.0
    pay = (row["pay_cents"] or row["amount_cents"] or 0) / 100.0
    who = row["email"] or ("用户%s" % row["user_id"])
    return (
        "**🆕【跨领域】有新充值订单**\n\n"
        "> 用户：%s（#%s）\n"
        "> 充值 ¥%.2f / 实付 ¥%.2f · %s\n"
        "> 订单：`%s`\n"
        "> 下单：%s\n"
        "> 用户还没点「我已付款」，未标记付款 15 分钟内有效。\n\n"
        "查看：浏览器打开 %s/#/admin"
    ) % (who, row["user_id"], amount, pay, channel, row["id"],
         str(row["created_at"])[5:16], SITE)


def _new_user_line(row: sqlite3.Row) -> str:
    verified = "已验证邮箱" if row["verified"] else "还没验证邮箱"
    who = row["email"] or ("用户%s" % row["id"])
    try:
        created = time.strftime("%m-%d %H:%M", time.localtime(int(row["created_at"])))
    except Exception:
        created = str(row["created_at"] or "")
    return "- #%s %s（%s，%s）" % (row["id"], who, verified, created)


def _user_summary_text(rows: List[sqlite3.Row], total_users: int) -> str:
    new_count = len(rows)
    verified_count = sum(1 for row in rows if row["verified"])
    lines = [_new_user_line(row) for row in rows[:20]]
    if new_count > 20:
        lines.append("- 另有 %d 人，去后台看完整名单" % (new_count - 20))
    return (
        "**👥【跨领域】新注册用户汇总**（%s）\n\n"
        "> 上次汇总以来新增 **%d 人**（已验证 %d / 未验证 %d）\n"
        "> 累计注册 **%d 人**\n\n"
        "%s\n\n"
        "查看：浏览器打开 %s/#/admin"
    ) % (time.strftime("%m-%d %H:%M"), new_count, verified_count,
         new_count - verified_count, total_users, "\n".join(lines), SITE)


def _push(text: str, dry_run: bool) -> bool:
    if dry_run:
        log("[dry-run]", text.replace("\n", " | ")[:600])
        return True
    return _send_via_wuxian(text)


def send_user_summary(dry_run: bool) -> int:
    """每天 10:30 / 21:00 汇总新增注册用户；没有新增就不发。"""
    state = load_state()
    try:
        conn = sqlite3.connect("file:%s?mode=ro" % DB_PATH, uri=True, timeout=5)
        conn.row_factory = sqlite3.Row
        total_users = int(conn.execute("SELECT COUNT(*) FROM users").fetchone()[0])
        try:
            last_user_id = int(state.get("user_max_id") or 0)
        except Exception:
            last_user_id = 0
        if last_user_id <= 0:
            state["user_max_id"] = int(
                conn.execute("SELECT COALESCE(MAX(id), 0) FROM users").fetchone()[0]
            )
            conn.close()
            save_state(state)
            log("user summary baseline max_id=%s" % state["user_max_id"])
            return 0
        rows = conn.execute(
            "SELECT id, email, verified, created_at FROM users "
            "WHERE id > ? ORDER BY id ASC",
            (last_user_id,),
        ).fetchall()
        conn.close()
    except Exception as e:
        log("user summary read failed:", str(e)[:160])
        return 1

    if not rows:
        log("user summary: 0 new (max_id=%s)" % last_user_id)
        return 0
    if not _push(_user_summary_text(rows, total_users), dry_run):
        log("user summary push failed, user_max_id stays %s" % last_user_id)
        return 1
    state["user_max_id"] = int(rows[-1]["id"])
    save_state(state)
    log("user summary sent: %d new, max_id=%s" % (len(rows), state["user_max_id"]))
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="跨领域站点即时提醒")
    parser.add_argument("--dry-run", action="store_true", help="只打印，不推送")
    parser.add_argument("--test", action="store_true", help="发一条测试消息")
    parser.add_argument("--user-summary", action="store_true",
                        help="汇总新注册用户（cron 每天 10:30 / 21:00）")
    args = parser.parse_args()

    if args.user_summary:
        return send_user_summary(args.dry_run)

    if args.test:
        text = (
            "**✅【跨领域】站点提醒已接入**\n\n"
            "以后有新充值订单、或用户点「我已付款」，会即时推到这里；"
            "新注册用户每天 10:30 / 21:00 汇总一次。\n\n"
            "审核：浏览器打开 %s/#/admin" % SITE
        )
        if _push(text, args.dry_run):
            log("test message sent")
            return 0
        return 1

    state = load_state()
    try:
        conn = sqlite3.connect("file:%s?mode=ro" % DB_PATH, uri=True, timeout=5)
        conn.row_factory = sqlite3.Row
        rows = conn.execute(
            "SELECT o.id, o.user_id, o.amount_cents, o.pay_cents, o.channel, "
            "o.created_at, o.paid_at, u.email FROM orders o "
            "LEFT JOIN users u ON u.id = o.user_id "
            "WHERE o.status = 'pending' ORDER BY o.created_at ASC"
        ).fetchall()
        conn.close()
    except Exception as e:
        log("read orders failed:", str(e)[:160])
        return 1

    paid_rows: List[sqlite3.Row] = []
    unpaid_rows: List[sqlite3.Row] = []
    for row in rows:
        paid_at = str(row["paid_at"] or "")
        if paid_at:
            if _age_seconds(paid_at) < PAID_TTL_HOURS * 3600:
                paid_rows.append(row)
        elif _age_seconds(str(row["created_at"] or "")) < UNPAID_TTL_MIN * 60:
            unpaid_rows.append(row)

    # 已标记付款（等站长审核）先推。
    for row in paid_rows:
        oid = str(row["id"])
        if oid in state["paid"]:
            continue
        if _push(_paid_text(row), args.dry_run):
            state["paid"][oid] = int(time.time())

    for row in unpaid_rows:
        oid = str(row["id"])
        if oid in state["unpaid"]:
            continue
        if _push(_unpaid_text(row), args.dry_run):
            state["unpaid"][oid] = int(time.time())

    # 已处理/过期的清理掉；同一订单状态变化时还能再推一次。
    paid_ids = {str(r["id"]) for r in paid_rows}
    unpaid_ids = {str(r["id"]) for r in unpaid_rows}
    state["paid"] = {k: v for k, v in state["paid"].items() if k in paid_ids}
    state["unpaid"] = {k: v for k, v in state["unpaid"].items() if k in unpaid_ids}
    save_state(state)
    log("pending_paid=%d pending_unpaid=%d" % (len(paid_rows), len(unpaid_rows)))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
