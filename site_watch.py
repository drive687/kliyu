#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""跨领域 0.12.112 服务器侧巡检（香港主机 cron，每 10 分钟）。

和本地 DSH 会话里的检查不同：这台脚本跑在服务器上，不依赖站长电脑联网。
发现问题直接调用服务器上现有的 health_check._send_via_wuxian()，走无限主机
notify.py → 同一个企业微信机器人；告警正文带【跨领域】前缀。

检查：
- 0.12.112 上线后出现“连续两条相同用户消息”（前端发后不见/重发 bug 回归）；
- 0.12.112 上线后出现业务 5xx（外网扫描器对不存在路径发 PUT 得到的 501 不算）；
- 写入结果到 /var/log/kliyu_site_watch.log（cron 重定向）。
health_check.py 的 5 分钟 cron 继续负责通用站点/服务/磁盘/证书健康。

同一组告警 6 小时内只推一次，恢复正常后自动清掉，下一次新问题会立刻推。
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json
import os
import re
import sqlite3
import subprocess
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
DB = Path("/opt/kliyu/data/kuayulingyu.db")
STATE = Path(os.environ.get("KY_SITE_WATCH_STATE") or "/opt/kliyu/data/site_watch_state.json")
SINCE = int(dt.datetime(2026, 12, 27, 2, 40, 58).timestamp())  # 0.12.112 prod restart (CST)
SINCE_TEXT = "2026-12-27 02:40:58"
THROTTLE_SEC = 6 * 3600


def now_text() -> str:
    return dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def _db_checks() -> tuple[list[str], dict]:
    c = sqlite3.connect("file:%s?mode=ro" % DB, uri=True, timeout=20)
    c.row_factory = sqlite3.Row
    rows = c.execute(
        "SELECT id, persona_id, role, content, created_at FROM messages "
        "WHERE created_at >= ? ORDER BY persona_id, id", (SINCE,)
    ).fetchall()
    dups = []
    prev = None
    for r in rows:
        if (prev and r["persona_id"] == prev["persona_id"] and r["role"] == "user"
                and prev["role"] == "user"
                and str(r["content"] or "").strip() == str(prev["content"] or "").strip()):
            dups.append({
                "persona_id": int(r["persona_id"]),
                "first_id": int(prev["id"]),
                "second_id": int(r["id"]),
                "at": dt.datetime.fromtimestamp(r["created_at"]).strftime("%m-%d %H:%M:%S"),
            })
        prev = r
    last = c.execute("SELECT id, created_at FROM messages ORDER BY id DESC LIMIT 1").fetchone()
    c.close()
    issues = []
    if dups:
        issues.append("连续相同用户消息 %d 对：%s" % (len(dups), dups[:3]))
    stats = {
        "users": sum(1 for r in rows if r["role"] == "user"),
        "assistants": sum(1 for r in rows if r["role"] == "assistant"),
        "duplicates": len(dups),
        "last_message_at": dt.datetime.fromtimestamp(last["created_at"]).strftime("%H:%M:%S") if last else "",
    }
    return issues, stats


def _log_checks() -> tuple[list[str], list[str]]:
    out = subprocess.check_output(
        ["journalctl", "-u", "kliyu.service", "--since", SINCE_TEXT,
         "--no-pager", "-o", "cat"], text=True, errors="replace"
    )
    http5 = []
    for line in out.splitlines():
        mm = re.search(r'"([A-Z]+) ([^ ]+) HTTP/1\.[01]" (5\d\d) -', line)
        if not mm:
            continue
        method, path, status = mm.groups()
        # 外网扫描器对不存在路径发 PUT/OPTIONS 等得到 501，不是业务接口故障。
        if status == "501" and method not in ("GET", "POST", "PATCH", "DELETE"):
            continue
        http5.append(method + " " + path + " -> " + status)
    return (["业务 5xx：%s" % http5[:10]] if http5 else []), http5


def _signature(issues: list[str]) -> str:
    return hashlib.sha256(json.dumps(issues, ensure_ascii=False, sort_keys=True).encode()).hexdigest()


def _load_state() -> dict:
    try:
        s = json.loads(STATE.read_text(encoding="utf-8"))
        return s if isinstance(s, dict) else {}
    except Exception:
        return {}


def _save_state(s: dict) -> None:
    try:
        STATE.parent.mkdir(parents=True, exist_ok=True)
        tmp = STATE.with_name(STATE.name + ".tmp")
        tmp.write_text(json.dumps(s, ensure_ascii=False), encoding="utf-8")
        tmp.replace(STATE)
    except OSError:
        pass


def _notify(text: str) -> bool:
    # 和现有 health_check 共用无限这台主机上的 notify.py / 企业微信机器人。
    import sys
    sys.path.insert(0, str(HERE))
    import health_check  # noqa: E402
    return bool(health_check._send_via_wuxian(text))


def _message(issues: list[str], stats: dict) -> str:
    lines = [
        "**🚨【跨领域】站点监测异常**",
        "> 时间：" + now_text(),
        "> 当前版本：0.12.112-2026-12-27",
        "> 上线后用户消息：" + str(stats.get("users", "?")) + " · 重复对：" + str(stats.get("duplicates", "?")) + " · 最后一条：" + str(stats.get("last_message_at", "")),
        "> 问题：",
    ]
    for x in issues[:6]:
        lines.append("- " + str(x).replace("\n", " ")[:260])
    if len(issues) > 6:
        lines.append("- ……还有 %d 项" % (len(issues) - 6))
    lines.append("")
    lines.append("服务器每 10 分钟自动巡检；请查看跨领域站点与日志。")
    return "\n".join(lines)


def main() -> int:
    issues, stats = _db_checks()
    log_issues, http5 = _log_checks()
    issues.extend(log_issues)
    stats["http5"] = len(http5)
    if not issues:
        _save_state({})
        print(now_text(), "OK", json.dumps(stats, ensure_ascii=False), flush=True)
        return 0

    sig = _signature(issues)
    now = time.time()
    state = _load_state()
    if state.get("signature") == sig and now - float(state.get("sent_at") or 0) < THROTTLE_SEC:
        print(now_text(), "ALERT THROTTLED", json.dumps(issues, ensure_ascii=False)[:500], flush=True)
        return 1

    ok = _notify(_message(issues, stats))
    if ok:
        _save_state({"signature": sig, "sent_at": now, "issues": issues[:10]})
        print(now_text(), "ALERT SENT_TO_WUXIAN", json.dumps(issues, ensure_ascii=False)[:500], flush=True)
    else:
        print(now_text(), "ALERT NOTIFY_FAILED", json.dumps(issues, ensure_ascii=False)[:500], flush=True)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
