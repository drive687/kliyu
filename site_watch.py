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

0.12.161：5xx 按「已经推送过的具体事件」去重；窗口滚动让旧的 5xx 掉出去时
（问题列表变短、signature 变了）不算新问题，不再重复推送旧账。
"""
from __future__ import annotations

import ast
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
# 2027-01-01：同一次 5xx 事故每 10 分钟就换一组「新事件」再推一次（17:40/17:50/18:00
# 连推 3 条）；而且 17:55 已经恢复，18:00 还把 17:50–17:55 的旧 5xx 当「异常」再报。
# 5xx 类问题改成：同一场事故 30 分钟内只提醒一次；最后一条 5xx 后安静 2 分钟且
# 数据库里已经有新的 assistant 回复，就认定已恢复，不再补发迟到的告警。
FIVE_ALERT_COOLDOWN_SEC = int(os.environ.get("KY_SITE_WATCH_5XX_COOLDOWN") or "1800")
RECOVERY_QUIET_SEC = int(os.environ.get("KY_SITE_WATCH_RECOVERY_QUIET") or "120")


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
    last_assistant_ts = max(
        (int(r["created_at"] or 0) for r in rows if r["role"] == "assistant"),
        default=0,
    )
    issues = []
    if dups:
        issues.append("连续相同用户消息 %d 对：%s" % (len(dups), dups[:3]))
    stats = {
        "users": sum(1 for r in rows if r["role"] == "user"),
        "assistants": sum(1 for r in rows if r["role"] == "assistant"),
        "duplicates": len(dups),
        "last_message_at": dt.datetime.fromtimestamp(last["created_at"]).strftime("%H:%M:%S") if last else "",
        "last_assistant_ts": last_assistant_ts,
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


def _events_from_old_state(state: dict) -> set:
    """旧版 state 没有 http5 字段：从 issues 的 "业务 5xx：[...]" 里把旧事件读回来。"""
    out: set = set()
    for it in state.get("issues") or []:
        if isinstance(it, str) and it.startswith("业务 5xx："):
            try:
                vals = ast.literal_eval(it.split("：", 1)[1])
                if isinstance(vals, (list, tuple)):
                    out.update(str(x) for x in vals)
            except Exception:
                pass
    return out


def _hms_epoch(text: str, now: float) -> int:
    """把 journal 5xx 行的 HH:MM:SS 补成今天的 Unix 时间（跨零点时减一天）。"""
    m = re.match(r"(\d{2}):(\d{2}):(\d{2}) ", str(text))
    if not m:
        return 0
    h, mi, se = (int(x) for x in m.groups())
    lt = time.localtime(now)
    ts = int(time.mktime((lt.tm_year, lt.tm_mon, lt.tm_mday, h, mi, se, 0, 0, -1)))
    return ts - 86400 if ts > now + 60 else ts


def _recovered_after_last_5xx(http5: list, stats: dict, now: float) -> bool:
    """最后一次 5xx 之后已经安静 2 分钟，且数据库里已经有新的 assistant 回复。"""
    if not http5:
        return False
    last5 = max((_hms_epoch(x, now) for x in http5), default=0)
    if not last5 or now - last5 < RECOVERY_QUIET_SEC:
        return False
    try:
        last_ok = float(stats.get("last_assistant_ts") or 0)
    except (TypeError, ValueError):
        last_ok = 0.0
    return last_ok > last5


def _http5_status(event: str) -> str:
    m = re.search(r" -> (\d{3})$", str(event))
    return m.group(1) if m else "unknown"


def _five_alert_map(state: dict) -> dict:
    """按状态码分开记 5xx 冷却：500（幂等回放）和 502（上游故障）不是同一场事故。

    0.12.180 曾用一个标量 five_alert_at，实测 21:53 的 500 会压住 22:09 的新 502；
    0.12.182 改成 {status: ts}，旧的标量按 state 里出现过的状态码迁移。
    """
    raw = state.get("five_alerts")
    out = {}
    if isinstance(raw, dict):
        for key, val in raw.items():
            try:
                out[str(key)] = float(val or 0)
            except (TypeError, ValueError):
                continue
        return out
    try:
        old = float(state.get("five_alert_at") or 0)
    except (TypeError, ValueError):
        old = 0.0
    if old:
        # 只在真正发过提醒的 issues 事件里认状态；http5 可能是后来被节流进来的
        # 另一种状态码（22:10 的 502 曾这样被塞进 state），不能也继承旧冷却。
        migrated = _events_from_old_state(state) or set(state.get("http5") or [])
        for ev in migrated:
            st = _http5_status(ev)
            out[st] = max(out.get(st, 0.0), old)
    return out


def main() -> int:
    now = time.time()
    since_ts = max(SINCE, int(now - WINDOW_SEC))
    db_issues, stats = _db_checks(since_ts)
    _log_issues, http5 = _log_checks(since_ts)
    stats["http5"] = len(http5)
    if not db_issues and not http5:
        _save_state({})
        print(now_text(), "OK", json.dumps(stats, ensure_ascii=False), flush=True)
        return 0

    state = _load_state()
    sent_at = float(state.get("sent_at") or 0)
    if "http5" in state:
        old5 = set(state.get("http5") or [])
    else:
        old5 = _events_from_old_state(state)   # 升级前旧格式
    new5 = [x for x in http5 if x not in old5]
    five_recovered = _recovered_after_last_5xx(http5, stats, now) if new5 else False
    five_alerts = _five_alert_map(state)
    alert5 = []
    for ev in new5:
        st = _http5_status(ev)
        last = five_alerts.get(st, 0.0)
        if not last or now - last >= FIVE_ALERT_COOLDOWN_SEC:
            alert5.append(ev)
    if five_recovered:
        five_alerts = {}
    five_alert = bool(alert5) and not five_recovered

    # 分类型判断：5xx 只看「新冒出来的具体事件」；窗口滚动掉出去的不算新问题。
    # 其它问题（例如连续相同用户消息）仍旧按 signature + 6 小时节流。
    db_sig = _signature(db_issues) if db_issues else ""
    db_throttled = bool(db_issues) and state.get("dup_sig") == db_sig \
        and sent_at and now - sent_at < THROTTLE_SEC
    send_issues: list[str] = []
    if five_alert:
        send_issues.append("业务 5xx：%s" % alert5[:10])
    if db_issues and not db_throttled:
        send_issues.extend(db_issues)

    if not send_issues:
        # 没有新东西，只是 5xx 列表因窗口滚动变短：更新 seen，别再推一次。
        state.pop("five_alert_at", None)  # 旧标量迁移成 five_alerts
        state["five_alerts"] = five_alerts
        state["http5"] = http5
        state["dup_sig"] = db_sig
        _save_state(state)
        shown = (["业务 5xx：%s" % http5] if http5 else []) + db_issues
        print(now_text(), "ALERT THROTTLED", json.dumps(shown, ensure_ascii=False)[:500], flush=True)
        return 1

    sig = _signature(send_issues)
    ok = _notify(_message(send_issues, stats))
    if ok:
        new_state = {"signature": sig, "sent_at": now, "issues": send_issues[:10],
                     "http5": http5, "dup_sig": db_sig}
        if five_alert:
            for ev in alert5:
                five_alerts[_http5_status(ev)] = now
        new_state["five_alerts"] = five_alerts
        _save_state(new_state)
        print(now_text(), "ALERT SENT_TO_WUXIAN", json.dumps(send_issues, ensure_ascii=False)[:500], flush=True)
    else:
        print(now_text(), "ALERT NOTIFY_FAILED", json.dumps(send_issues, ensure_ascii=False)[:500], flush=True)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
