#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""跨领域 · 站点体检（cron 用）

用法：
  python3 health_check.py          # 有问题才告警；正常打印 OK
  python3 health_check.py --json   # 只输出 JSON（不推送）

检查：/api/health、首页与静态资源、模型目录、角色接口、HTTPS 证书、
systemd 服务、磁盘 / 可用内存、SQLite 可读性。

和无限一样：同一问题 6 小时内只告警一次。告警通过 SSH 调用无限主机上的
notify.py，走同一个企业微信机器人；每条跨领域消息开头都带【跨领域】。
也仍支持 KY_ALERT_WEBHOOK（企业微信群机器人 webhook）。
"""
import datetime
import json
import os
import re
import shutil
import socket
import sqlite3
import ssl
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
SITE = (os.environ.get("KY_HEALTH_SITE") or "https://kliyu.cn").rstrip("/")
HEALTH_SERVICE = os.environ.get("KY_HEALTH_SERVICE") or "kliyu.service"
if os.environ.get("KY_HEALTH_CERT_HOSTS"):
    CERT_HOSTS = [x.strip() for x in os.environ["KY_HEALTH_CERT_HOSTS"].split(",") if x.strip()]
elif SITE == "https://kliyu.cn":
    CERT_HOSTS = ["kliyu.cn", "www.kliyu.cn"]
else:
    CERT_HOSTS = [SITE.split("//", 1)[-1].split("/", 1)[0].split(":", 1)[0]]
STATE = Path(os.environ.get("KY_HEALTH_STATE") or (HERE / "data" / "health_state.json"))
THROTTLE_H = 6
UA = "kliyu-health/1.0"
try:
    CERT_WARN_DAYS = int(os.environ.get("KY_HEALTH_CERT_MIN_DAYS") or "14")
except ValueError:
    CERT_WARN_DAYS = 14


def http(url, timeout=20):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Cache-Control": "no-cache"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.status, r.read()


def http_json(url, timeout=20):
    st, body = http(url, timeout=timeout)
    return st, json.loads(body.decode("utf-8", "replace"))


def cert_days(host):
    ctx = ssl.create_default_context()
    with socket.create_connection((host, 443), timeout=10) as s:
        with ctx.wrap_socket(s, server_hostname=host) as ss:
            der = ss.getpeercert()["notAfter"]
    exp = datetime.datetime.strptime(der, "%b %d %H:%M:%S %Y %Z").replace(tzinfo=datetime.timezone.utc)
    return (exp - datetime.datetime.now(datetime.timezone.utc)).days


def local_build():
    try:
        m = re.search(r'^BUILD = "([^"]+)"', (HERE / "app.py").read_text(encoding="utf-8"), re.M)
        return m.group(1) if m else ""
    except Exception:
        return ""


def local_frontend_version():
    try:
        html = (HERE / "static" / "index.html").read_text(encoding="utf-8")
        m = re.search(r'/static/app\.js\?v=([^"&\s]+)', html)
        return m.group(1) if m else ""
    except Exception:
        return ""


def check():
    issues = []

    def add(key, msg):
        issues.append((key, msg))

    # 1. 站点的 /api/health 与本地代码 build 一致
    health = None
    try:
        st, health = http_json(SITE + "/api/health")
        if st != 200:
            add("health_http", "/api/health HTTP %s" % st)
        if not health.get("ok"):
            add("health_ok", "/api/health ok 不是 true")
        if not health.get("upstream_configured"):
            add("health_upstream", "upstream_configured 不是 true —— key 可能没配上")
        if "pojia_configured" in health and not health.get("pojia_configured"):
            add("health_pojia", "pojia_configured 不是 true —— 破甲组 key 可能没配上")
        if "mojo_configured" in health and not health.get("mojo_configured"):
            add("health_mojo", "mojo_configured 不是 true —— MOJO 渠道 key 可能没配上")
        lb = local_build()
        if lb and health.get("build") != lb:
            add(
                "build_mismatch",
                "服务 build=%s，本地代码 build=%s —— 可能部署后没重启" % (health.get("build"), lb),
            )
        lf = local_frontend_version()
        if lf and health.get("frontend_version") != lf:
            add(
                "frontend_version_mismatch",
                "服务 frontend_version=%s，本地 index 的 app.js?v=%s —— 可能前端没更新或部署没重启"
                % (health.get("frontend_version"), lf),
            )
        su = str(health.get("site_url") or "").rstrip("/")
        if su and su != SITE:
            add(
                "health_site_url",
                "服务 site_url=%s 与正在检查的站点 %s 不一致 —— 验证邮件里的链接可能指错地方" % (su, SITE),
            )
    except Exception as e:
        add("health_down", "%s 访问失败: %s" % (SITE, str(e)[:120]))

    # 2. 首页与静态资源
    for path, must in (("/", "跨领域"), ("/static/app.js", "model-btn"), ("/static/styles.css", "--bg")):
        try:
            st, body = http(SITE + path)
            if st != 200:
                add("page" + path, "%s HTTP %s" % (path, st))
            elif must.encode() not in body:
                add("page_content" + path, "%s 内容里找不到 %s" % (path, must))
        except Exception as e:
            add("page_err" + path, "%s 访问失败: %s" % (path, str(e)[:100]))

    # 3. 模型目录 + 角色接口
    try:
        st, d = http_json(SITE + "/api/models")
        items = d.get("items") or []
        if not items:
            add("models_empty", "/api/models 没有模型")
        elif d.get("default") and not any(x.get("id") == d.get("default") for x in items):
            add("models_default", "默认模型 %s 不在可选列表里" % d.get("default"))
        if any(not x.get("note") for x in items):
            add("models_no_intro", "有对话模型没有中文介绍")
        if any(not isinstance(x.get("turns_short"), int) for x in items):
            add("models_no_estimate", "有对话模型没有 ¥10 约算")
    except Exception as e:
        add("models_err", "/api/models 失败: %s" % str(e)[:100])
    try:
        st, d = http_json(SITE + "/api/me")
        if "user" not in d:
            add("me_bad", "/api/me 没有 user 字段")
    except Exception as e:
        add("me_err", "/api/me 失败: %s" % str(e)[:100])
    try:
        st, d = http_json(SITE + "/api/pricing")
        if not (d.get("chat") or {}):
            add("pricing_empty", "/api/pricing 没价格")
        if not ((d.get("images") or {}).get("models")):
            add("pricing_images_empty", "/api/pricing 没有图片模型价目")
    except Exception as e:
        add("pricing_err", "/api/pricing 失败: %s" % str(e)[:100])
    try:
        st, d = http_json(SITE + "/api/image-models")
        imag = d.get("models") or []
        if len(imag) != 7:
            add("image_models_count", "/api/image-models 有 %d 个，应为 7" % len(imag))
        if not any(x.get("id") == d.get("default_model") for x in imag):
            add("image_models_default", "图片默认模型不在列表里")
        if any(not x.get("note") or not x.get("variants") for x in imag):
            add("image_models_meta", "有图片模型没有介绍或档位")
    except Exception as e:
        add("image_models_err", "/api/image-models 失败: %s" % str(e)[:100])
    try:
        http_json(SITE + "/api/personas")
        add("auth_guard", "/api/personas 未登录居然可以直接访问")
    except urllib.error.HTTPError as e:
        if e.code != 401:
            add("auth_guard", "/api/personas 未登录返回 %s，应该是 401" % e.code)
    except Exception as e:
        add("auth_guard_err", "鉴权越界检查失败: %s" % str(e)[:100])

    # 4. 证书
    for h in CERT_HOSTS:
        try:
            days = cert_days(h)
            if days < CERT_WARN_DAYS:
                add("cert_" + h, "%s 证书只剩 %d 天" % (h, days))
        except Exception as e:
            add("cert_err_" + h, "%s 证书检查失败: %s" % (h, str(e)[:80]))

    # 5. systemd 服务（服务器本机跑时有效）
    try:
        r = subprocess.run(["systemctl", "is-active", HEALTH_SERVICE], capture_output=True, timeout=5)
        if r.returncode != 0:
            add("service", "%s 不是 active" % HEALTH_SERVICE)
    except Exception:
        pass

    # 6. 磁盘 / 可用内存
    try:
        du = shutil.disk_usage("/")
        pct = du.used / du.total * 100
        if pct > 88:
            add("disk", "磁盘使用 %.0f%%（剩 %.1fG）" % (pct, du.free / 1e9))
    except Exception as e:
        add("disk_err", "磁盘检查失败: %s" % str(e)[:80])
    try:
        mem = {}
        with open("/proc/meminfo") as f:
            for line in f:
                k, v = line.split(":", 1)
                mem[k] = int(v.strip().split()[0])
        available_mb = mem.get("MemAvailable", 0) / 1024
        if available_mb < 150:
            add("mem", "可用内存只剩 %.0f MB" % available_mb)
    except Exception as e:
        add("mem_err", "内存检查失败: %s" % str(e)[:80])

    # 7. 数据库能读，quick_check 正常
    try:
        dbp = HERE / "data" / "kuayulingyu.db"
        con = sqlite3.connect("file:%s?mode=ro" % dbp, uri=True, timeout=5)
        q = con.execute("PRAGMA quick_check").fetchone()[0]
        pcount = con.execute("SELECT COUNT(*) FROM personas").fetchone()[0]
        con.close()
        if q != "ok":
            add("db_check", "SQLite quick_check: %s" % q)
        if pcount < 1:
            add("db_empty", "personas 表是空的")
    except Exception as e:
        add("db_err", "数据库检查失败: %s" % str(e)[:100])

    return issues


def _send_via_wuxian(text):
    """走无限主机的 notify.py → 同一个企业微信机器人（消息正文带【跨领域】）。"""
    script = (
        "import sys\n"
        "sys.path.insert(0, '/opt/new-api')\n"
        "import notify\n"
        "notify.load_env(notify.ENV_PATH)\n"
        "text = " + repr(text) + "\n"
        "rc = notify.send(text, '跨领域 · 站点体检')\n"
        "raise SystemExit(0 if rc == 0 else 1)\n"
    )
    try:
        r = subprocess.run(
            ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10", "wuxian-cn", "/usr/bin/python3 -"],
            input=script.encode("utf-8"),
            capture_output=True,
            timeout=45,
        )
        return r.returncode == 0
    except Exception:
        return False


def _send_alert(text):
    hook = os.environ.get("KY_ALERT_WEBHOOK", "").strip()
    if hook.startswith("http"):
        try:
            payload = json.dumps({"msgtype": "markdown", "markdown": {"content": text}}, ensure_ascii=False).encode()
            req = urllib.request.Request(
                hook, data=payload, headers={"Content-Type": "application/json"}, method="POST"
            )
            with urllib.request.urlopen(req, timeout=15) as r:
                reply = r.read().decode(errors="replace")
            if '"errcode":0' in reply or '"errcode": 0' in reply:
                return True
        except Exception:
            pass
    return _send_via_wuxian(text)


def main():
    as_json = "--json" in sys.argv
    issues = check()
    if as_json:
        print(json.dumps([{"key": k, "msg": m} for k, m in issues], ensure_ascii=False, indent=2))
        return 0 if not issues else 1

    if not issues:
        print(time.strftime("%F %T"), "OK")
        try:
            STATE.parent.mkdir(parents=True, exist_ok=True)
            STATE.write_text("{}", encoding="utf-8")
        except Exception:
            pass
        return 0

    # 同一问题 6 小时只告警一次；恢复后清掉
    state = {}
    try:
        state = json.loads(STATE.read_text(encoding="utf-8"))
        if not isinstance(state, dict):
            state = {}
    except Exception:
        pass
    now = time.time()
    fresh, current = [], {}
    for k, m in issues:
        if now - float(state.get(k) or 0) > THROTTLE_H * 3600:
            fresh.append((k, m))
            current[k] = now
        else:
            current[k] = state[k]
    try:
        STATE.parent.mkdir(parents=True, exist_ok=True)
        STATE.write_text(json.dumps(current), encoding="utf-8")
    except Exception:
        pass
    print(time.strftime("%F %T"), "问题:", [k for k, _ in issues])
    if fresh:
        text = "**【跨领域】🚨 站点体检发现问题**\n\n" + "\n".join("- " + m for _, m in fresh)
        if _send_alert(text):
            print("sent alert")
    return 1


if __name__ == "__main__":
    sys.exit(main())
