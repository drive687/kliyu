#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""跨领域 · 企业微信智能机器人通知长连接（2027-01-02 迁入香港）

作用：
  1. 用 Bot ID + Secret 建立 WebSocket 长连接（发通知必需）
  2. 在 127.0.0.1:8891 开一个小接口，供跨领域告警主动推送
     /send 可带 "chatid" 指定私聊（用户 userid）或群聊（群 chatid）；
     不带就仍用 wecom_chat.json 里最近一次会话（兼容旧调用）。

启动：
  /opt/wecom/bin/python /opt/kliyu/wecom_bot.py
  systemctl start kliyu-wecom-bot.service

配置（APP_ENV，默认本目录 wecom.env）：
  WECOM_BOT_ID=aibs...
  WECOM_BOT_SECRET=...
  WECOM_BOT_PORT=8891

WECOM_NOTIFY_ONLY=1：只做通知长连接，不接收/回复聊天，不依赖无限站。
"""
import asyncio
import http.cookiejar
import json
import os
import sys
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
ENV_PATH = os.environ.get("APP_ENV", os.path.join(HERE, "wecom.env"))
CHAT_FILE = os.environ.get("WECOM_CHAT_FILE", os.path.join(HERE, "data", "wecom_chat.json"))


def load_env(path):
    if not os.path.exists(path):
        return
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip())


load_env(ENV_PATH)
BOT_ID = os.environ.get("WECOM_BOT_ID", "").strip()
BOT_SECRET = os.environ.get("WECOM_BOT_SECRET", "").strip()
PORT = int(os.environ.get("WECOM_BOT_PORT", "8891"))
NOTIFY_ONLY = os.environ.get("WECOM_NOTIFY_ONLY", "").strip().lower() in ("1", "true", "on")

if not BOT_ID or not BOT_SECRET:
    print("缺少 WECOM_BOT_ID / WECOM_BOT_SECRET，退出", flush=True)
    sys.exit(1)

try:
    from wecom_aibot_sdk import WSClient
except Exception as e:
    print("未安装 SDK：pip install wecom-aibot-sdk（%s）" % e, flush=True)
    sys.exit(1)

LOOP = None          # asyncio 事件循环（主线程跑）
CLIENT = None        # WSClient 实例
CHAT_ID = None       # 目标会话


def save_chat(chat_id, kind="chat"):
    global CHAT_ID
    CHAT_ID = chat_id
    try:
        os.makedirs(os.path.dirname(CHAT_FILE), exist_ok=True)
        with open(CHAT_FILE, "w", encoding="utf-8") as f:
            json.dump({"chatid": chat_id, "kind": kind, "at": int(time.time())}, f)
    except Exception as e:
        print("保存 chatid 失败:", e, flush=True)


def load_chat():
    global CHAT_ID
    if CHAT_ID:
        return CHAT_ID
    try:
        with open(CHAT_FILE, encoding="utf-8") as f:
            CHAT_ID = json.load(f).get("chatid")
    except Exception:
        pass
    return CHAT_ID


def push(text, chat=None):
    """从任意线程调用：把 markdown 推到指定会话；不传 chat 则用最近记录。"""
    chat = str(chat or "").strip() or load_chat()
    if not chat:
        return False, "还没有 chatid，请先在企业微信里给机器人发一句话"
    if not CLIENT or not LOOP:
        return False, "长连接未就绪"
    fut = asyncio.run_coroutine_threadsafe(
        CLIENT.send_message(chat, {"msgtype": "markdown", "markdown": {"content": text}}), LOOP)
    try:
        fut.result(timeout=20)
        return True, "sent"
    except Exception as e:
        return False, str(e)[:160]


# ---------- 把消息转给无限 Agent ----------
SITE = os.environ.get("SITE_URL", "https://mywuxian.com").rstrip("/")
BOT_EMAIL = os.environ.get("WECOM_BOT_EMAIL", "").strip()      # 仅用于显示
BOT_TOKEN = os.environ.get("BOT_TOKEN", "").strip()
BOT_MODEL = os.environ.get("WECOM_BOT_MODEL", "claude-sonnet-5-5")
BOT_STREAM = os.environ.get("WECOM_BOT_STREAM", "0").strip() in ("1", "true", "on")
_JAR = http.cookiejar.CookieJar()
_OPENER = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(_JAR))
_SKILLS = {}
_SKILLS_LOCK = threading.Lock()
_CONV = {}          # chatid -> [{'role','content'}]
CONV_MAX = 12       # 最多保留 12 条 = 6 轮

BASE_PROMPT = (
    "你是「无限」，无限·AI创作平台（mywuxian.com）的助手。\n"
    "风格：像同事说话，直接、具体、不客套；回答通常 200 字内，用户要细节时才展开。\n"
    "纪律：不编造价格、功能、政策；不确定就直说不确定，并建议去网站看；不承诺退款、不代替站长做决定。\n"
    "能力：回答平台使用、价格、模型选择、提示词写法；可查「余额」「订单」。不要声称能在聊天里直接生成图片或视频。"
)

PERSONA_PATH = os.environ.get("WECOM_PERSONA", os.path.join(HERE, "wecom_persona.md"))


def load_persona():
    """把项目知识追加到基础提示词；没有文件就用基础版"""
    try:
        with open(PERSONA_PATH, encoding="utf-8") as f:
            extra = f.read().strip()
        if extra:
            return BASE_PROMPT + "\n\n以下是这个项目的背景知识，回答时优先依据它：\n" + extra
    except Exception:
        pass
    return BASE_PROMPT


PERSONA = load_persona()

MODE_PROMPT = {
    "分镜": "storyboard",
    "参考图": "refsheet",
    "视频": "clip",
    "体检": "audit",
}


def site_call(path, payload=None, method="POST", auth=False):
    url = SITE.rstrip("/") + path
    data = None if payload is None else json.dumps(payload, ensure_ascii=False).encode()
    headers = {"Content-Type": "application/json"}
    if auth:
        headers["X-Bot-Token"] = BOT_TOKEN
    req = urllib.request.Request(url, data=data, method=method, headers=headers)
    try:
        with _OPENER.open(req, timeout=180) as r:
            return json.loads(r.read().decode() or "{}")
    except urllib.error.HTTPError as e:
        detail = e.read().decode(errors="replace")[:200]
        print("site_call %s %s -> %s %s" % (method, url, e.code, detail), flush=True)
        raise


def site_login():
    """用 BOT_TOKEN 自检（不再登录拿 cookie）"""
    if not BOT_TOKEN:
        raise RuntimeError("未配置 BOT_TOKEN")
    d = site_call("/api/bot/me", method="GET", auth=True)
    bal = (d.get("user") or {}).get("balance_cents", 0)
    print("机器人已连接 %s，绑定账号 %s，余额 %.2f 元" % (SITE, BOT_EMAIL or "?", bal / 100.0), flush=True)


def load_skills():
    global _SKILLS
    with _SKILLS_LOCK:
        if _SKILLS:
            return _SKILLS
        try:
            req = urllib.request.Request(SITE + "/agentskills.json")
            with urllib.request.urlopen(req, timeout=20) as r:
                _SKILLS = json.loads(r.read().decode())
        except Exception as e:
            print("技能包加载失败:", str(e)[:100], flush=True)
            _SKILLS = {}
        return _SKILLS


def pick_system(text):
    """按前缀选技能；没有前缀用简短提示，保证手机回复速度"""
    for prefix, key in MODE_PROMPT.items():
        if text.startswith(prefix + "：") or text.startswith(prefix + ":"):
            body = text.split("：", 1)[-1] if "：" in text else text.split(":", 1)[-1]
            sys_prompt = load_skills().get(key) or PERSONA
            return body.strip(), sys_prompt
    return text, PERSONA


def run_command(text, chat=None):
    """返回 (是否命令, 回复文本)"""
    raw = text.strip()
    low = raw.lower()

    if low in ("清空", "清空对话", "重置", "重新开始"):
        clear_conv(chat)
        return True, "已清空上下文，重新开始。"

    if low in ("余额", "余额查询", "查余额"):
        try:
            d = site_call("/api/bot/me", method="GET", auth=True)
            b = (d.get("user") or {}).get("balance_cents", 0)
            return True, "**余额：¥%.2f**" % (b / 100.0)
        except Exception as e:
            return True, "查余额失败：%s" % str(e)[:80]

    if low in ("订单", "我的订单", "查订单"):
        try:
            return True, "订单查询在手机端已关闭，去网站「充值中心」看。"
            items = d.get("orders") or d.get("items") or []
            if not items:
                return True, "还没有充值订单。"
            lines = []
            for o in items[:5]:
                lines.append("· ¥%.2f  %s" % ((o.get("pay_cents") or 0) / 100.0, o.get("status")))
            return True, "**最近订单**\n" + "\n".join(lines)
        except Exception as e:
            return True, "查订单失败：%s" % str(e)[:80]

    return False, ""


def conv_of(chat):
    return _CONV.setdefault(chat or "_", [])


def clear_conv(chat):
    _CONV[chat or "_"] = []


def ask_agent_stream(text, chat=None, on_delta=None):
    """流式版：边收边回调 on_delta(accumulated)。失败返回 (False, 原因)"""
    if not BOT_EMAIL:
        return False, "还没配置站点账号"
    body, sys_prompt = pick_system(text)
    hist = conv_of(chat)
    msgs = [{"role": "system", "content": sys_prompt}] + hist[-CONV_MAX:] + [
        {"role": "user", "content": body}]
    payload = json.dumps({"model": BOT_MODEL, "max_tokens": 700, "messages": msgs},
                         ensure_ascii=False).encode()
    req = urllib.request.Request(SITE + "/api/chat/stream", data=payload, method="POST",
                                 headers={"Content-Type": "application/json"})
    acc = []
    try:
        with _OPENER.open(req, timeout=240) as r:
            for raw in r:
                line = raw.decode("utf-8", "replace").strip()
                if not line.startswith("data:"):
                    continue
                try:
                    obj = json.loads(line[5:].strip())
                except Exception:
                    continue
                if obj.get("error"):
                    return False, str(obj["error"])[:160]
                if obj.get("d"):
                    acc.append(obj["d"])
                    if on_delta:
                        try:
                            on_delta("".join(acc))
                        except Exception:
                            pass
                if obj.get("done"):
                    break
    except Exception as e:
        if acc:
            return True, "".join(acc)
        return False, str(e)[:120]

    reply = "".join(acc).strip()
    if not reply:
        return False, "空回复"
    hist.append({"role": "user", "content": body})
    hist.append({"role": "assistant", "content": reply})
    del hist[:-CONV_MAX]
    return True, reply


def ask_agent(text, chat=None):
    """返回 (ok, reply)；带最近几轮上下文"""
    if not BOT_TOKEN:
        return False, ("还差一步：在 wecom.env 配置 BOT_TOKEN 和 BOT_USER_EMAIL，"
                       "并重启 app 与 wecom-bot")
    body, sys_prompt = pick_system(text)
    hist = conv_of(chat)
    msgs = [{"role": "system", "content": sys_prompt}] + hist[-CONV_MAX:] + [
        {"role": "user", "content": body}]
    for attempt in (1, 2):
        try:
            d = site_call("/api/bot/chat", {
                "model": BOT_MODEL,
                "max_tokens": 700,
                "messages": msgs,
            }, auth=True)
            reply = str(d.get("content") or "").strip() or "（空回复）"
            hist.append({"role": "user", "content": body})
            hist.append({"role": "assistant", "content": reply})
            del hist[:-CONV_MAX]
            return True, reply
        except urllib.error.HTTPError as e:
            detail = e.read().decode(errors="replace")[:160]
            return False, "站点返回 %s：%s" % (e.code, detail)
        except Exception as e:
            return False, "调用失败：%s" % str(e)[:120]
    return False, "未知错误"


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):
        pass

    def _json(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/status":
            return self._json(200, {"ok": True, "chatid": load_chat(),
                                    "connected": bool(CLIENT and getattr(CLIENT, "is_connected", False))})
        self._json(404, {"error": "not found"})

    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(n) if n else b"{}"
        try:
            data = json.loads(raw or b"{}")
        except Exception:
            return self._json(400, {"error": "bad json"})
        if self.path == "/send":
            text = str(data.get("text") or "").strip()
            if not text:
                return self._json(400, {"error": "text 为空"})
            chatid = str(data.get("chatid") or "").strip()
            ok, msg = push(text, chatid or None)
            return self._json(200 if ok else 503, {"ok": ok, "detail": msg})
        self._json(404, {"error": "not found"})


def _new_stream_id():
    try:
        from wecom_aibot_sdk import generate_req_id
        return generate_req_id("stream")
    except Exception:
        return "stream_%d_%s" % (int(time.time()), os.urandom(4).hex())


async def all_reply(frame, content):
    try:
        await CLIENT.reply(frame, {"msgtype": "markdown",
                                  "markdown": {"content": content[:4000]}})
    except Exception as e:
        print("回复失败:", str(e)[:120], flush=True)


async def main():
    global LOOP, CLIENT
    LOOP = asyncio.get_running_loop()
    CLIENT = WSClient(bot_id=BOT_ID, secret=BOT_SECRET, max_reconnect_attempts=-1)

    CLIENT.on("authenticated", lambda: print("认证成功，长连接已建立", flush=True))
    CLIENT.on("disconnected", lambda reason=None: print("连接断开:", reason, flush=True))

    async def on_text(frame):
        body = frame.get("body") or {}
        chat = (body.get("chatid") or body.get("chat_id")
                or (body.get("from") or {}).get("userid") or "")
        if chat and chat != load_chat():
            save_chat(chat)
            print("已记录 chatid:", chat, flush=True)
        text = str((body.get("text") or {}).get("content") or "").strip()
        if not text:
            return all_reply(frame, "发一句话试试，比如：**帮我写个分镜**")
        print("收到消息:", text[:60], flush=True)
        loop = asyncio.get_running_loop()
        handled, cmd_reply = await loop.run_in_executor(None, run_command, text, chat)
        if handled:
            await all_reply(frame, cmd_reply)
            return
        if BOT_STREAM:
            stream_id = _new_stream_id()
            last = {"at": 0.0}

            def on_delta(acc):
                now = time.time()
                if now - last["at"] < 1.2:
                    return
                last["at"] = now
                try:
                    asyncio.run_coroutine_threadsafe(
                        CLIENT.reply_stream(frame, stream_id, acc[:4000], False), loop)
                except Exception:
                    pass

            ok, reply = await loop.run_in_executor(
                None, lambda: ask_agent_stream(text, chat, on_delta))
            if ok:
                try:
                    await CLIENT.reply_stream(frame, stream_id, reply[:4000], True)
                    return
                except Exception as e:
                    print("流式收尾失败，退回普通:", str(e)[:100], flush=True)
            else:
                print("流式失败，退回普通:", reply[:120], flush=True)

        ok, reply = await loop.run_in_executor(None, ask_agent, text, chat)
        await all_reply(frame, reply if ok else ("⚠️ " + reply))

    if not NOTIFY_ONLY:
        CLIENT.on("message.text", on_text)
    await CLIENT.connect()

    srv = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    print("推送接口: http://127.0.0.1:%d/send" % PORT, flush=True)

    if NOTIFY_ONLY:
        print("通知模式：不接收/回复消息，仅提供 /send 与 /status", flush=True)
    else:
        # 启动自检：确认 token 与绑定账号可用
        try:
            site_login()
        except Exception as e:
            print("⚠️ 自检失败（机器人仍会尝试回复）：%s" % str(e)[:200], flush=True)

    await asyncio.Event().wait()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
