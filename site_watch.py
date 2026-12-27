#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""跨领域 0.12.112 服务器侧巡检（香港主机 cron，每 10 分钟）。

和本地 DSH 会话里的检查不同：这台脚本跑在服务器上，不依赖站长电脑联网。
发现问题直接调用服务器上现有的 health_check._send_via_wuxian()，走无限主机
notify.py → 同一个企业微信机器人；告警正文带【跨领域】前缀。

检查（**只看最近 60 分钟**，更早的历史错误不再反复算）：
- 最近出现“连续两条相同用户消息”（前端发后不见/重发 bug 回归）；
- 最近出现业务 5xx（外网扫描器对不存在路径发 PUT 得到的 501 不算）；
- 写入结果到 /var/log/kliyu_site_watch.log（cron 重定向）。
health_check.py 的 5 分钟 cron 继续负责通用站点/服务/磁盘/证书健康。

同一组告警 6 小时内只推一次；问题出了 60 分钟滚动窗口就自动清掉状态，
下一次新问题会立刻推。不会因为一条旧的 5xx 留在全天日志里而每 6 小时重推。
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
WINDOW_SEC = int(os.environ.get("KY_SITE_WATCH_WINDOW") or "3600")  # 最近 60 分钟


def now_text() -> str:
    return dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def _db_checks(since_ts: int | None = None) -> tuple[list[str], dict]:
    since_ts = SINCE if since_ts is None else since_ts
    c = sqlite3.connect("file:%s?mode=ro" % DB, uri=True, timeout=20)
    c.row_factory = sqlite3.Row
    rows = c.execute(
        "SELECT id, persona_id, role, content, created_at FROM messages "
        "WHERE created_at >= ? ORDER BY persona_id, id", (since_ts,)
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


def _log_checks(since_ts: int | None = None) -> tuple[list[str], list[str]]:
    since_ts = SINCE if since_ts is None else since_ts
    since_text = dt.datetime.fromtimestamp(since_ts).strftime("%Y-%m-%d %H:%M:%S")
    out = subprocess.check_output(
        ["journalctl", "-u", "kliyu.service", "--since", since_text,
         "--no-pager", "-o", "short-iso"], text=True, errors="replace"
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
        tm = re.match(r"^\d{4}-\d{2}-\d{2}T(\d{2}:\d{2}:\d{2})", line)
        hhmmss = (tm.group(1) if tm else "")
        http5.append(((hhmmss + " ") if hhmmss else "") + method + " " + path + " -> " + status)
    return (["业务 5xx：%s" % http5[:10]] if http5 else []), http5


def _local_build() -> str:
    try:
        m = re.search(r'^BUILD = "([^"]+)"', (HERE / "app.py").read_text(encoding="utf-8"), re.M)
        return m.group(1) if m else ""
    except Exception:
        return ""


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
    build = _local_build() or "0.12.112-2026-12-27"
    lines = [
        "**🚨【跨领域】站点监测异常**",
        "> 时间：" + now_text(),
        "> 当前版本：" + build,
        "> 最近 %d 分钟：用户消息 %s · 重复对 %s · 最后一条 %s" % (
            max(1, WINDOW_SEC // 60), stats.get("users", "?"),
            stats.get("duplicates", "?"), stats.get("last_message_at", "")),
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
    now = time.time()
    since_ts = max(SINCE, int(now - WINDOW_SEC))
    issues, stats = _db_checks(since_ts)
    log_issues, http5 = _log_checks(since_ts)
    issues.extend(log_issues)
    stats["http5"] = len(http5)
    if not issues:
        _save_state({})
        print(now_text(), "OK", json.dumps(stats, ensure_ascii=False), flush=True)
        return 0

    sig = _signature(issues)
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
