#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""跨领域 · 企业微信机器人通知通道（私聊 / 群聊分流）

2027-01-02 从无限通知模块迁入香港，由本机 wecom_bot 长连接发送：
  - 检查、利润提醒 → 私聊（wecom_routes.json 的 private，站长 userid）
  - 充值订单确认 → 群聊（wecom_routes.json 的 group，群 chatid）

标题就是路由键：调用方不用改，新提醒的标题要加进下面的集合。
路由文件：<本目录>/data/wecom_routes.json（可用 WECOM_ROUTES_FILE 覆盖）
  {"private": "<userid>", "group": "<群 chatid>"}

环境文件：<本目录>/wecom.env（可用 APP_ENV 覆盖），只需
WECOM_BOT_PORT（默认 8891）。密钥只供 wecom_bot.py 连接长连接使用，
本模块通过 http://127.0.0.1:8891/send 发消息。

备用 Server酱 / PushPlus / 群 webhook 仍为可选，从同一环境文件读取。
"""

import json
import os
import sys
import urllib.parse
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
ENV_PATH = os.environ.get("APP_ENV", str(HERE / "wecom.env"))
ROUTES_FILE = os.environ.get("WECOM_ROUTES_FILE", str(HERE / "data" / "wecom_routes.json"))

# 只有标题在这两个集合里的提醒才会发。群只放订单确认；检查 / 利润走私聊。
# 没列出来的标题（☀️ 早间检查、🌙 晚间对账、无限提醒…）继续静默。
GROUP_TITLES = {
    "跨领域 · 充值订单",
    "无限 · 充值订单",
}
PRIVATE_TITLES = {
    "跨领域 · 站点体检",
    "跨领域 · 上游体检",
    "站点体检告警",
    "利润监控",
    "利润监控失败",
}

MORNING = """**☀️ 早间检查（3 分钟）**

1. 服务状态：浏览器打开 mywuxian.com/api/health — ok / key / oss / green 四项都要 true
2. 待确认订单：浏览器打开 mywuxian.com/#admin-orders — 按实付金额核对支付宝账单后通过
3. 微信有没有人转账留言

（企业微信里点本站链接会被拦，请复制地址到浏览器打开）

没有要处理的就直接关掉。"""

EVENING = """**🌙 晚间对账（10 分钟）**

1. 对账：支付宝/微信当天收款总额 = 系统今天通过的订单总额
2. 充值审核：浏览器打开 mywuxian.com/#admin-orders — 把剩下的「已付款·待确认」处理完
3. 发码与加余额：浏览器打开 mywuxian.com/#admin-codes — 微信转账用户发码或直接充

（企业微信里点本站链接会被拦，请复制地址到浏览器打开）
4. 看一眼余额，有没有异常消耗

对不上账才看日志。做完就休息，别深夜改线上代码。"""


def load_env(path):
    if not os.path.exists(path):
        return
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def send_serverchan(title, text):
    """Server酱：推送到个人微信（关注「方糖」服务号）"""
    key = os.environ.get("SERVERCHAN_KEY", "").strip()
    if not key:
        return None
    url = "https://sctapi.ftqq.com/%s.send?title=%s&desp=%s" % (
        key, urllib.parse.quote(title), urllib.parse.quote(text))
    try:
        with urllib.request.urlopen(url, timeout=15) as r:
            reply = r.read().decode(errors="replace")
        print("serverchan:", reply[:200])
        return 0 if '"code":0' in reply else 2
    except Exception as e:
        print("serverchan failed:", str(e)[:160], file=sys.stderr)
        return 3


def send_pushplus(title, text):
    """PushPlus：推送到个人微信（关注「pushplus」公众号）"""
    token = os.environ.get("PUSHPLUS_TOKEN", "").strip()
    if not token:
        return None
    body = json.dumps({"token": token, "title": title, "content": text,
                       "template": "markdown"}, ensure_ascii=False).encode()
    req = urllib.request.Request("https://www.pushplus.plus/send", data=body,
                                 headers={"Content-Type": "application/json"}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            reply = r.read().decode(errors="replace")
        print("pushplus:", reply[:200])
        return 0 if '"code":200' in reply else 2
    except Exception as e:
        print("pushplus failed:", str(e)[:160], file=sys.stderr)
        return 3


def load_routes():
    """读私聊 / 群聊两个 chatid。私聊填 userid，群聊填群的 chatid。"""
    routes = {}
    try:
        with open(ROUTES_FILE, encoding="utf-8") as f:
            d = json.load(f)
        if isinstance(d, dict):
            for k in ("private", "group"):
                v = str(d.get(k) or "").strip()
                if v:
                    routes[k] = v
    except Exception:
        pass
    for key, env_key in (("private", "WECOM_PRIVATE_CHATID"), ("group", "WECOM_GROUP_CHATID")):
        v = os.environ.get(env_key, "").strip()
        if v:
            routes[key] = v
    return routes


def route_for(title):
    """标题 -> private / group / None（未分类，继续静默）。"""
    t = str(title or "").strip()
    if t in GROUP_TITLES:
        return "group"
    if t in PRIVATE_TITLES:
        return "private"
    return None


def send_via_bot(text, chatid=None):
    """走本机 wecom_bot.py 的 /send 接口（企业微信智能机器人长连接）"""
    port = os.environ.get("WECOM_BOT_PORT", "8891")
    payload = {"text": text}
    if chatid:
        payload["chatid"] = chatid
    body = json.dumps(payload, ensure_ascii=False).encode()
    req = urllib.request.Request(
        "http://127.0.0.1:%s/send" % port, data=body,
        headers={"Content-Type": "application/json"}, method="POST")
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read().decode())


def send(text, title="无限画布提醒", target=None):
    """按标题分流到私聊 / 群聊；未分类标题继续静默。

    机器人长连接不可用时，私聊还兼容原来的 Server酱 / PushPlus / 群 webhook。
    """
    load_env(ENV_PATH)
    target = str(target or route_for(title) or "")
    if target not in ("private", "group"):
        print("跳过未分类提醒:", title, file=sys.stderr)
        return 0
    chatid = load_routes().get(target)
    if not chatid:
        print("没有 %s 的 chatid 路由（%s）" % (target, ROUTES_FILE), file=sys.stderr)
        return 1
    try:
        r = send_via_bot(text, chatid)
        if r.get("ok"):
            print("sent via bot -> %s" % target)
            return 0
        print("bot 未就绪:", r.get("detail"), file=sys.stderr)
    except Exception as e:
        print("bot 不可达:", str(e)[:80], file=sys.stderr)

    if target == "group":
        return send_wecom(text)
    results = [send_serverchan(title, text), send_pushplus(title, text)]
    if any(r == 0 for r in results):
        return 0
    return send_wecom(text)


def send_wecom(text):
    hook = os.environ.get("WECOM_WEBHOOK", "").strip()
    if not hook.startswith("http"):
        print("WECOM_WEBHOOK 未配置，跳过", file=sys.stderr)
        return 1
    body = json.dumps(
        {"msgtype": "markdown", "markdown": {"content": text}}, ensure_ascii=False
    ).encode()
    req = urllib.request.Request(
        hook, data=body, headers={"Content-Type": "application/json"}, method="POST"
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            reply = r.read().decode(errors="replace")
        print("sent:", reply[:200])
        return 0 if '"errcode":0' in reply or '"errcode": 0' in reply else 2
    except Exception as e:
        print("send failed:", str(e)[:160], file=sys.stderr)
        return 3


def main():
    load_env(ENV_PATH)
    arg = (sys.argv[1] if len(sys.argv) > 1 else "").lower()
    if arg == "morning":
        return send(MORNING, "☀️ 早间检查")
    if arg == "evening":
        return send(EVENING, "🌙 晚间对账")
    if arg == "test":
        return send("**✅ 无限通知通道已接通**\n\n检查 / 利润提醒走私聊，订单确认走群聊。",
                    "提醒测试", target="private")
    print(__doc__)
    return 0


if __name__ == "__main__":
    sys.exit(main())
