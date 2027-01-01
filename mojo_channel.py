#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""MOJO API channel for 跨领域.

This module is self-contained (Python 3.9+, standard library only).  It is
safe to import from the app, and it can also be run directly as a CLI:

    python3 mojo_channel.py models
    python3 mojo_channel.py live-models
    python3 mojo_channel.py chat --model gpt-6.2-sol "你好"
    python3 mojo_channel.py image --model nano-banana-3 --prompt "..." --out cat.png

The API key is read from KY_MOJO_KEY or MOJO_API_KEY and is never written to
the order ledger.  Do not put a real key in this file or commit it.
"""

from __future__ import annotations

import argparse
import base64
import copy
import fcntl
import hashlib
import http.client
import ipaddress
import json
import os
import socket
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
import uuid
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Iterator, List, Mapping, Optional, Sequence, Tuple


DEFAULT_API_BASE = "https://mojo-api.zhankaiai.cn/v1"
PRICING_URL = "https://mojo-api.zhankaiai.cn/pricing"
DOCS_URL = "https://mojo-api.zhankaiai.cn/docs"
API_KEY_PLACEHOLDER = "换成我的密钥"
USER_AGENT = "kuayulingyu-mojo/1.0"
IMAGE_TIMEOUT_SECONDS = 600.0
CHAT_TIMEOUT_SECONDS = 600.0
MAX_DOWNLOAD_BYTES = 80 * 1024 * 1024
DEFAULT_STATE_FILE = Path(__file__).resolve().parent / "data" / "mojo_image_orders.json"
ENV_FILE = Path(__file__).resolve().parent / "mojo.env"


# Kept as display data for the CLI only.  Prices are deliberately not stored
# here: the official docs say there is no quote endpoint and the pricing page
# is authoritative.  API calls still validate the model on MOJO's side.
CHAT_MODEL_GROUPS: Tuple[Tuple[str, Tuple[Tuple[str, str], ...]], ...] = (
    ("GPT / Codex", (
        ("gpt-6.2-sol", "日常对话、写作、编程主力"),
        ("gpt-6-sol", "日常对话、写作、编程主力"),
        ("gpt-6.1-sol", "日常对话、写作、编程主力"),
        ("gpt-6.1-sol-ultrafast", "同款模型的加速线路，响应更快、单价更高"),
        ("gpt-6.2-astra", "复杂推理、长任务、难题攻关"),
        ("gpt-6.2-astra-ultrafast", "同款模型的加速线路，响应更快、单价更高"),
        ("gpt-6.2-sol-ultrafast", "同款模型的加速线路，响应更快、单价更高"),
        ("codex-auto-review", "代码自动审查专用"),
        ("codex-auto-review-ultrafast", "代码自动审查专用"),
    )),
    ("Claude", (
        ("claude-sonnet-5-6", "日常对话、写作、编程主力"),
        ("claude-fable-5", "复杂推理、长任务、难题攻关"),
        ("claude-fable-5-1", "复杂推理、长任务、难题攻关"),
        ("claude-fable-5-2", "复杂推理、长任务、难题攻关"),
        ("claude-haiku-4-5", "速度快、价格低，适合批量与简单任务"),
        ("claude-sonnet-4-6", "日常对话、写作、编程主力"),
        ("claude-sonnet-5", "日常对话、写作、编程主力"),
    )),
    ("Gemini / Gemma", (
        ("gemini-3-flash-preview-per-call", "按请求次数计费，长短一个价"),
        ("gemini-3.1-flash-lite-per-call", "按请求次数计费，长短一个价"),
        ("gemini-3.1-pro-preview-per-call", "按请求次数计费，长短一个价"),
        ("gemini-3.5-flash-lite-per-call", "按请求次数计费，长短一个价"),
        ("gemini-3.6-flash-per-call", "按请求次数计费，长短一个价"),
        ("gemini-3.8-flash-per-call", "按请求次数计费，长短一个价"),
        ("gemini-4-hydrogen-per-call", "按请求次数计费，长短一个价"),
        ("gemini-4-neon-per-call", "按请求次数计费，长短一个价"),
        ("gemini-flash-latest-per-call", "按请求次数计费，长短一个价"),
        ("gemini-flash-lite-latest-per-call", "按请求次数计费，长短一个价"),
        ("gemini-robotics-er-2-preview-per-call", "按请求次数计费，长短一个价"),
        ("gemma-4-26b-a4b-it-per-call", "按请求次数计费，长短一个价"),
        ("gemma-4-31b-it-per-call", "按请求次数计费，长短一个价"),
    )),
    ("豆包", (
        ("doubao-seed-2-1-lite-260915", "速度快、价格低，适合批量与简单任务"),
        ("doubao-seed-2-1-pro-260915", "复杂推理、长任务、难题攻关"),
    )),
    ("GLM", (
        ("glm-5.4", "日常对话、写作、编程主力"),
    )),
    ("Grok", (
        ("grok-4.5", "日常对话、写作、编程主力"),
        ("grok-4.6", "日常对话、写作、编程主力"),
        ("grok-4.7", "日常对话、写作、编程主力"),
    )),
    ("Kimi", (
        ("kimi-k3-1-pro-261024", "复杂推理、长任务、难题攻关"),
        ("kimi-k3.2-flash", "速度快、价格低，适合批量与简单任务"),
    )),
    ("MiniMax", (
        ("minimax-m4", "日常对话、写作、编程主力"),
    )),
)

CHAT_MODELS: Tuple[Dict[str, str], ...] = tuple(
    {"id": mid, "group": group, "note": note}
    for group, rows in CHAT_MODEL_GROUPS
    for mid, note in rows
)
CHAT_MODEL_IDS = frozenset(m["id"] for m in CHAT_MODELS)

IMAGE_MODEL_ROWS: Tuple[Tuple[str, str], ...] = (
    ("nano-banana-3", "支持参考图（images，最多 14 张）；size 或 resolution 二选一；失败自动退费"),
    ("gpt-image-2.6", "只能文字生图，不支持参考图；size 或 resolution 二选一；失败自动退费"),
    ("mj-v9-4k", "把本站 mj-v9 的图片链接填到 image_url；原图为快速档时加 mode=fast；失败自动退费"),
)
IMAGE_MODEL_IDS = frozenset(mid for mid, _ in IMAGE_MODEL_ROWS)


class MojoError(Exception):
    """Base error.  ``message`` is what the CLI prints."""

    def __init__(
        self,
        message: str,
        *,
        status: int = 0,
        code: str = "",
        raw: str = "",
        idempotency_key: str = "",
        uncertain: bool = False,
    ) -> None:
        self.message = str(message)
        self.status = int(status or 0)
        self.code = str(code or "")
        self.raw = str(raw or "")
        self.idempotency_key = str(idempotency_key or "")
        self.uncertain = bool(uncertain)
        super().__init__(self.message)

    def __str__(self) -> str:
        return self.message


class MojoConfigError(MojoError):
    pass


class MojoAPIError(MojoError):
    """An error returned by MOJO.  ``message`` is kept verbatim."""


class MojoTransportError(MojoError):
    pass


class MojoProtocolError(MojoError):
    pass


class MojoOrderError(MojoError):
    pass


class MojoImagePending(MojoError):
    def __init__(self, order: Mapping[str, Any]) -> None:
        self.order = dict(order)
        key = str(order.get("idempotency_key") or "")
        super().__init__(
            "这张图的结果还没确认（幂等键：%s）。\n"
            "先到 MOJO 控制台的「任务日志 / 使用日志」查这一单；确认后再运行：\n"
            "  python3 mojo_channel.py resume %s\n"
            "resume 会复用同一个编号，不会换新编号。" % (key, key),
            idempotency_key=key,
            uncertain=True,
        )


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _read_env_file(path: Path) -> Dict[str, str]:
    """Read simple KEY=VALUE lines from a local, git-ignored env file."""
    values: Dict[str, str] = {}
    try:
        text = path.read_text(encoding="utf-8")
    except (OSError, UnicodeError):
        return values
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[7:].lstrip()
        if "=" not in line:
            continue
        key, value = line.split("=", 1)
        key, value = key.strip(), value.strip()
        if not key:
            continue
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
            value = value[1:-1]
        values[key] = value
    return values


def _effective_env(env: Optional[Mapping[str, str]] = None) -> Mapping[str, str]:
    """Environment variables override the local mojo.env defaults.

    Tests and embedders can pass an explicit mapping to stay completely
    isolated from a developer's real mojo.env.  KY_MOJO_ENV_FILE can point at
    another local file for tests.
    """
    if env is not None:
        return env
    path_value = os.environ.get("KY_MOJO_ENV_FILE")
    path = Path(path_value).expanduser() if path_value else ENV_FILE
    values = _read_env_file(path) if path.is_file() else {}
    values.update(os.environ)
    return values


def _normalise_base_url(value: str) -> str:
    raw = str(value or DEFAULT_API_BASE).strip()
    parts = urllib.parse.urlsplit(raw)
    if parts.scheme not in ("https", "http") or not parts.hostname:
        raise MojoConfigError("KY_MOJO_BASE 不是有效的 HTTP(S) 地址。")
    if parts.username or parts.password:
        raise MojoConfigError("KY_MOJO_BASE 里不能带用户名或密码。")
    if parts.query or parts.fragment:
        raise MojoConfigError("KY_MOJO_BASE 里不能带查询参数或片段。")
    if parts.scheme == "http" and parts.hostname.lower() not in ("localhost", "127.0.0.1", "::1"):
        raise MojoConfigError("MOJO Base URL 必须是 https（只有本机测试地址可以用 http）。")
    path = parts.path.rstrip("/")
    if path == "":
        path = "/v1"
    return urllib.parse.urlunsplit((parts.scheme, parts.netloc, path, "", ""))


@dataclass(frozen=True)
class MojoConfig:
    api_key: str = field(repr=False)
    base_url: str = DEFAULT_API_BASE
    chat_timeout: float = CHAT_TIMEOUT_SECONDS
    image_timeout: float = IMAGE_TIMEOUT_SECONDS

    def __post_init__(self) -> None:
        key = str(self.api_key or "").strip()
        if not key or key == API_KEY_PLACEHOLDER or key.startswith("换成"):
            raise MojoConfigError(
                "还没有配置 MOJO 密钥：请在环境变量 KY_MOJO_KEY（或 MOJO_API_KEY）里填自己的密钥。"
            )
        if float(self.chat_timeout) <= 0 or float(self.image_timeout) <= 0:
            raise MojoConfigError("MOJO 超时时间必须大于 0。")
        object.__setattr__(self, "api_key", key)
        object.__setattr__(self, "base_url", _normalise_base_url(self.base_url))
        object.__setattr__(self, "chat_timeout", float(self.chat_timeout))
        object.__setattr__(self, "image_timeout", float(self.image_timeout))

    @classmethod
    def from_env(cls, env: Optional[Mapping[str, str]] = None) -> "MojoConfig":
        source = _effective_env(env)
        key = source.get("KY_MOJO_KEY") or source.get("MOJO_API_KEY") or ""
        base = source.get("KY_MOJO_BASE") or source.get("MOJO_API_BASE") or DEFAULT_API_BASE
        return cls(api_key=key, base_url=base)


def _text_from_content(content: Any) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        out: List[str] = []
        for part in content:
            if isinstance(part, dict):
                text = part.get("text")
                if isinstance(text, str):
                    out.append(text)
            elif isinstance(part, str):
                out.append(part)
        return "".join(out)
    return "" if content is None else str(content)


def _error_text_from_obj(data: Any) -> Optional[str]:
    if not isinstance(data, dict):
        return None
    err = data.get("error")
    if isinstance(err, dict):
        for name in ("message", "msg", "detail", "code"):
            if err.get(name):
                value = err[name]
                return value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)
    elif isinstance(err, str) and err:
        return err
    for name in ("message", "msg", "detail", "error_message"):
        if data.get(name):
            value = data[name]
            return value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)
    return None


def _error_message_from_body(raw: str) -> str:
    """Return MOJO's own error message without translating or decorating it."""
    body = raw or ""
    try:
        msg = _error_text_from_obj(json.loads(body))
    except Exception:
        msg = None
    return msg if msg else (body.strip() or "MOJO 接口没有返回错误文本。")


def _is_loopback_host(host: str) -> bool:
    h = host.lower().strip("[]").rstrip(".")
    if h == "localhost" or h.endswith(".localhost"):
        return True
    try:
        return ipaddress.ip_address(h).is_loopback
    except ValueError:
        return False


def validate_public_https_url(value: str, label: str = "参考图") -> str:
    """Validate the shape of a public HTTPS link without fetching it.

    This intentionally does not make a network request: fetching a user URL
    here could create an SSRF path.  The caller remains responsible for the
    link being publicly reachable by MOJO.
    """
    url = str(value or "").strip()
    parts = urllib.parse.urlsplit(url)
    if parts.scheme.lower() != "https" or not parts.hostname:
        raise MojoError("%s必须是公网能打开的 https 直链。" % label)
    if parts.username or parts.password:
        raise MojoError("%s链接里不能带用户名或密码。" % label)
    host = parts.hostname.lower().rstrip(".")
    if _is_loopback_host(host):
        raise MojoError("%s必须是公网能打开的 https 直链，不能是 localhost。" % label)
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        ip = None
    if ip is not None and not ip.is_global:
        raise MojoError("%s必须是公网能打开的 https 直链，不能使用内网地址。" % label)
    return url


@dataclass
class ChatResult:
    content: str
    usage: Dict[str, Any]
    raw: Dict[str, Any]


def _readable_http_error(err: urllib.error.HTTPError) -> Tuple[str, str]:
    try:
        raw = err.read().decode("utf-8", "replace")
    except Exception:
        raw = ""
    return _error_message_from_body(raw), raw


def _timeout_or_transport_text(err: BaseException) -> str:
    if isinstance(err, urllib.error.URLError):
        reason = err.reason
        if isinstance(reason, BaseException):
            return str(reason)
    return str(err)


class MojoClient:
    """Thin synchronous client for the documented MOJO endpoints."""

    def __init__(self, config: MojoConfig) -> None:
        self.config = config

    def _url(self, path: str) -> str:
        return self.config.base_url + "/" + path.lstrip("/")

    def _headers(self, accept: str = "application/json") -> Dict[str, str]:
        return {
            "Authorization": "Bearer " + self.config.api_key,
            "Content-Type": "application/json",
            "Accept": accept,
            "Accept-Encoding": "identity",
            "User-Agent": USER_AGENT,
        }

    def _open(
        self,
        method: str,
        path: str,
        payload: Optional[Mapping[str, Any]],
        *,
        timeout: float,
        accept: str = "application/json",
    ):
        body = None
        if payload is not None:
            body = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        req = urllib.request.Request(
            self._url(path), data=body, method=method, headers=self._headers(accept)
        )
        try:
            return urllib.request.urlopen(req, timeout=timeout)
        except urllib.error.HTTPError as err:
            message, raw = _readable_http_error(err)
            raise MojoAPIError(message, status=err.code, raw=raw) from None
        except (urllib.error.URLError, socket.timeout, TimeoutError, OSError, http.client.HTTPException) as err:
            raise MojoTransportError(
                "MOJO 连接失败：%s" % _timeout_or_transport_text(err)[:240]
            ) from None

    def _request_json(
        self,
        method: str,
        path: str,
        payload: Optional[Mapping[str, Any]],
        *,
        timeout: float,
    ) -> Dict[str, Any]:
        resp = self._open(method, path, payload, timeout=timeout)
        try:
            with resp:
                raw_bytes = resp.read()
            raw = raw_bytes.decode("utf-8", "replace")
            try:
                data = json.loads(raw)
            except (json.JSONDecodeError, ValueError):
                raise MojoProtocolError("MOJO 返回的不是 JSON：%s" % raw[:240], raw=raw) from None
            if not isinstance(data, dict):
                raise MojoProtocolError("MOJO 返回的 JSON 不是对象。", raw=raw)
            err_msg = _error_text_from_obj(data)
            if err_msg and (data.get("error") or data.get("success") is False):
                raise MojoAPIError(err_msg, status=200, raw=raw, uncertain=True)
            return data
        except MojoError:
            raise
        except (socket.timeout, TimeoutError, OSError, http.client.HTTPException) as err:
            raise MojoTransportError(
                "MOJO 读取响应失败：%s" % _timeout_or_transport_text(err)[:240]
            ) from None

    def list_models(self) -> List[Dict[str, Any]]:
        data = self._request_json("GET", "/models", None, timeout=self.config.chat_timeout)
        items = data.get("data")
        if not isinstance(items, list):
            raise MojoProtocolError("MOJO /models 没有返回 data 数组。")
        return [x for x in items if isinstance(x, dict)]

    @staticmethod
    def _chat_payload(
        model: str,
        messages: Sequence[Mapping[str, Any]],
        *,
        max_tokens: Optional[int] = None,
        temperature: Optional[float] = None,
        top_p: Optional[float] = None,
        stream: bool = False,
    ) -> Dict[str, Any]:
        if not str(model or "").strip():
            raise MojoError("model 不能为空。")
        payload: Dict[str, Any] = {
            "model": str(model),
            "messages": [dict(m) for m in messages],
            "stream": bool(stream),
        }
        if max_tokens is not None:
            payload["max_tokens"] = int(max_tokens)
        if temperature is not None:
            payload["temperature"] = float(temperature)
        if top_p is not None:
            payload["top_p"] = float(top_p)
        return payload

    def chat(
        self,
        model: str,
        messages: Sequence[Mapping[str, Any]],
        *,
        max_tokens: Optional[int] = None,
        temperature: Optional[float] = None,
        top_p: Optional[float] = None,
    ) -> ChatResult:
        payload = self._chat_payload(
            model, messages, max_tokens=max_tokens, temperature=temperature, top_p=top_p
        )
        data = self._request_json(
            "POST", "/chat/completions", payload, timeout=self.config.chat_timeout
        )
        choices = data.get("choices")
        if not isinstance(choices, list) or not choices:
            raise MojoProtocolError("MOJO 响应里没有 choices。")
        first = choices[0] if isinstance(choices[0], dict) else {}
        message = first.get("message") if isinstance(first.get("message"), dict) else {}
        return ChatResult(
            content=_text_from_content(message.get("content")),
            usage=dict(data.get("usage") or {}) if isinstance(data.get("usage"), dict) else {},
            raw=data,
        )

    def chat_stream(
        self,
        model: str,
        messages: Sequence[Mapping[str, Any]],
        *,
        max_tokens: Optional[int] = None,
        temperature: Optional[float] = None,
        top_p: Optional[float] = None,
        usage_out: Optional[Dict[str, Any]] = None,
    ) -> Iterator[str]:
        payload = self._chat_payload(
            model, messages, max_tokens=max_tokens, temperature=temperature,
            top_p=top_p, stream=True,
        )
        resp = self._open(
            "POST", "/chat/completions", payload,
            timeout=self.config.chat_timeout, accept="text/event-stream",
        )
        try:
            with resp:
                for raw_line in resp:
                    line = raw_line.decode("utf-8", "replace").strip()
                    if not line.startswith("data:"):
                        continue
                    data_line = line[5:].strip()
                    if not data_line:
                        continue
                    if data_line == "[DONE]":
                        break
                    try:
                        obj = json.loads(data_line)
                    except (json.JSONDecodeError, ValueError):
                        raise MojoProtocolError(
                            "MOJO 流式返回无法解析：%s" % data_line[:240], raw=data_line
                        ) from None
                    if not isinstance(obj, dict):
                        continue
                    if obj.get("error") or obj.get("success") is False:
                        raise MojoAPIError(
                            _error_text_from_obj(obj) or "MOJO 流式返回错误。",
                            status=200,
                            raw=data_line,
                            uncertain=True,
                        )
                    if isinstance(obj.get("usage"), dict) and usage_out is not None:
                        usage_out.clear()
                        usage_out.update(obj["usage"])
                    for choice in obj.get("choices") or []:
                        if not isinstance(choice, dict):
                            continue
                        delta = choice.get("delta") if isinstance(choice.get("delta"), dict) else {}
                        piece = _text_from_content(delta.get("content"))
                        if piece:
                            yield piece
        except MojoError:
            raise
        except (socket.timeout, TimeoutError, OSError, http.client.HTTPException) as err:
            raise MojoTransportError(
                "MOJO 流式读取失败：%s" % _timeout_or_transport_text(err)[:240]
            ) from None

    @staticmethod
    def _image_urls(data: Mapping[str, Any], raw: str = "") -> List[str]:
        items = data.get("data")
        urls: List[str] = []
        if isinstance(items, list):
            for item in items:
                if isinstance(item, dict) and isinstance(item.get("url"), str) and item["url"]:
                    urls.append(item["url"])
                elif isinstance(item, dict) and isinstance(item.get("b64_json"), str) and item["b64_json"]:
                    # 有些 OpenAI 兼容上游会用 b64_json 而不是 url。把它转成
                    # data: URL，后面与 data[].url 走同一条保存路径。
                    b64 = item["b64_json"]
                    mime = str(item.get("mime_type") or "image/png")
                    urls.append("data:%s;base64,%s" % (mime, b64))
                elif isinstance(item, str) and item:
                    urls.append(item)
        if not urls:
            message = _error_text_from_obj(dict(data))
            if message:
                raise MojoAPIError(message, status=200, raw=raw, uncertain=True)
            raise MojoProtocolError(
                "MOJO 图片接口没有返回 data[].url 或 data[].b64_json。",
                status=200, raw=raw, uncertain=True,
            )
        return urls

    def generate_image(self, request: Mapping[str, Any], idempotency_key: str) -> List[str]:
        if not str(idempotency_key or "").strip():
            raise MojoError("图片下单必须带 idempotency_key。")
        payload = dict(request)
        payload["idempotency_key"] = str(idempotency_key)
        data = self._request_json(
            "POST", "/images/generations", payload, timeout=self.config.image_timeout
        )
        return self._image_urls(data, json.dumps(data, ensure_ascii=False))

    def download(self, url: str, dest: Path, *, timeout: Optional[float] = None) -> int:
        """Download one generated image.  No Authorization header is sent here."""
        dest = Path(dest).expanduser()
        dest.parent.mkdir(parents=True, exist_ok=True)
        timeout_value = float(timeout if timeout is not None else self.config.image_timeout)
        if url.startswith("data:"):
            head, sep, encoded = url.partition(",")
            if not sep or ";base64" not in head:
                raise MojoProtocolError("MOJO 返回的 data: 图片不是 base64 图片。")
            try:
                payload = base64.b64decode(encoded, validate=True)
            except Exception:
                raise MojoProtocolError("MOJO 返回的 data: 图片无法解码。") from None
        else:
            parts = urllib.parse.urlsplit(url)
            if parts.scheme not in ("https", "http") or not parts.hostname:
                raise MojoProtocolError("MOJO 返回的图片地址无效。")
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            try:
                resp = urllib.request.urlopen(req, timeout=timeout_value)
            except urllib.error.HTTPError as err:
                message, raw = _readable_http_error(err)
                raise MojoAPIError(message, status=err.code, raw=raw) from None
            except (urllib.error.URLError, socket.timeout, TimeoutError, OSError, http.client.HTTPException) as err:
                raise MojoTransportError(
                    "图片下载失败：%s" % _timeout_or_transport_text(err)[:240]
                ) from None
            try:
                chunks: List[bytes] = []
                total = 0
                with resp:
                    while True:
                        piece = resp.read(1 << 20)
                        if not piece:
                            break
                        total += len(piece)
                        if total > MAX_DOWNLOAD_BYTES:
                            raise MojoError("下载的图片太大，先不保存。")
                        chunks.append(piece)
                payload = b"".join(chunks)
            except MojoError:
                raise
            except (socket.timeout, TimeoutError, OSError, http.client.HTTPException) as err:
                raise MojoTransportError(
                    "图片下载失败：%s" % _timeout_or_transport_text(err)[:240]
                ) from None
        if not payload:
            raise MojoProtocolError("MOJO 返回的图片是空的。")
        tmp_name = ""
        try:
            with tempfile.NamedTemporaryFile(
                mode="wb", dir=str(dest.parent), prefix=dest.name + ".", suffix=".part",
                delete=False,
            ) as fh:
                tmp_name = fh.name
                fh.write(payload)
            os.replace(tmp_name, dest)
        except OSError as err:
            if tmp_name:
                try:
                    os.unlink(tmp_name)
                except OSError:
                    pass
            raise MojoTransportError("图片保存失败：%s" % str(err)[:240]) from None
        return len(payload)


def build_image_request(
    model: str,
    prompt: str,
    *,
    size: Optional[str] = None,
    resolution: Optional[str] = None,
    images: Optional[Sequence[str]] = None,
    image_url: Optional[str] = None,
    mode: Optional[str] = None,
) -> Dict[str, Any]:
    """Build the documented image payload and apply the local safety rules."""
    model = str(model or "").strip()
    prompt = str(prompt or "")
    if not model:
        raise MojoError("model 不能为空。")
    if not prompt.strip():
        raise MojoError("prompt 不能为空。")
    if size and resolution:
        raise MojoError("size 和 resolution 只能填一个。")
    if isinstance(images, str):
        refs = [images]
    else:
        raw_refs = list(images or [])
        if any(not str(x).strip() for x in raw_refs):
            raise MojoError("参考图链接不能为空。")
        refs = [str(x) for x in raw_refs]
    request: Dict[str, Any] = {"model": model, "prompt": prompt}

    if model == "gpt-image-2.6":
        if refs or image_url:
            raise MojoError("gpt-image-2.6 只能文字生图，不支持参考图。")
    elif model == "mj-v9-4k":
        if not image_url:
            raise MojoError("mj-v9-4k 必须把本站 mj-v9 生成的图片链接填到 image_url。")
        if refs:
            raise MojoError("mj-v9-4k 只使用 image_url，不要传 images。")
        if size or resolution:
            raise MojoError("mj-v9-4k 不需要 size 或 resolution。")
        if mode and mode != "fast":
            raise MojoError('mj-v9-4k 的 mode 只支持 "fast"（原图是快速档时加）。')
    elif model == "nano-banana-3":
        if image_url:
            raise MojoError("nano-banana-3 的参考图请用 images（--image），不是 image_url。")

    if refs:
        checked: List[str] = []
        for i, ref in enumerate(refs, 1):
            checked.append(validate_public_https_url(ref, "第 %d 张参考图" % i))
        request["images"] = checked
    if image_url:
        request["image_url"] = validate_public_https_url(image_url, "image_url")
    if size:
        request["size"] = str(size)
    if resolution:
        request["resolution"] = str(resolution)
    if mode:
        request["mode"] = str(mode)
    return request


def _request_fingerprint(request: Mapping[str, Any]) -> str:
    raw = json.dumps(dict(request), ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


class ImageOrderStore:
    """A small crash-tolerant ledger keyed by MOJO idempotency_key.

    The file contains prompts and URLs needed to resume an uncertain order.  It
    never contains the API key.
    """

    def __init__(self, path: Path) -> None:
        self.path = Path(path)

    @contextmanager
    def _locked(self) -> Iterator[None]:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        lock_path = self.path.with_name(self.path.name + ".lock")
        with lock_path.open("a+", encoding="utf-8") as lock_fh:
            try:
                fcntl.flock(lock_fh.fileno(), fcntl.LOCK_EX)
            except OSError:
                pass
            try:
                yield
            finally:
                try:
                    fcntl.flock(lock_fh.fileno(), fcntl.LOCK_UN)
                except OSError:
                    pass

    def _read(self) -> Dict[str, Any]:
        if not self.path.exists():
            return {"version": 1, "orders": {}}
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, ValueError) as err:
            raise MojoOrderError("图片订单账本读不出来：%s" % str(err)[:200]) from None
        if not isinstance(data, dict) or not isinstance(data.get("orders"), dict):
            raise MojoOrderError("图片订单账本格式不对。")
        return data

    def _write(self, data: Mapping[str, Any]) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp_name = ""
        try:
            with tempfile.NamedTemporaryFile(
                mode="w", encoding="utf-8", dir=str(self.path.parent),
                prefix=self.path.name + ".", suffix=".tmp", delete=False,
            ) as fh:
                tmp_name = fh.name
                json.dump(data, fh, ensure_ascii=False, indent=1)
                fh.flush()
                os.fsync(fh.fileno())
            os.chmod(tmp_name, 0o600)
            os.replace(tmp_name, self.path)
        finally:
            if tmp_name:
                try:
                    if os.path.exists(tmp_name):
                        os.unlink(tmp_name)
                except OSError:
                    pass

    def reserve(self, request: Mapping[str, Any]) -> Tuple[Dict[str, Any], bool]:
        """Create a new order, or return an existing unresolved one.

        The bool is True only when this call created a new idempotency key.
        """
        fingerprint = _request_fingerprint(request)
        with self._locked():
            data = self._read()
            orders = data["orders"]
            for existing in orders.values():
                if (
                    isinstance(existing, dict)
                    and existing.get("fingerprint") == fingerprint
                    and existing.get("status") in ("pending", "unknown")
                ):
                    return copy.deepcopy(existing), False
            key = str(uuid.uuid4())
            now = _utc_now()
            order = {
                "idempotency_key": key,
                "fingerprint": fingerprint,
                "request": dict(request),
                "status": "pending",
                "created_at": now,
                "updated_at": now,
                "attempts": 0,
                "http_status": 0,
                "last_error": "",
                "last_response": "",
                "urls": [],
                "files": [],
                "download_errors": [],
            }
            orders[key] = order
            self._write(data)
            return copy.deepcopy(order), True

    def get(self, key: str) -> Dict[str, Any]:
        with self._locked():
            order = self._read()["orders"].get(str(key))
            if not isinstance(order, dict):
                raise MojoOrderError("找不到这个幂等键对应的图片订单。")
            return copy.deepcopy(order)

    def list(self) -> List[Dict[str, Any]]:
        if not self.path.exists():
            return []
        with self._locked():
            orders = list(self._read()["orders"].values())
        return sorted(
            [copy.deepcopy(o) for o in orders if isinstance(o, dict)],
            key=lambda o: str(o.get("created_at") or ""),
            reverse=True,
        )

    def mark_success(self, key: str, urls: Sequence[str]) -> Dict[str, Any]:
        with self._locked():
            data = self._read()
            order = data["orders"][key]
            order["status"] = "success"
            order["attempts"] = int(order.get("attempts") or 0) + 1
            order["http_status"] = 200
            order["last_error"] = ""
            order["last_response"] = ""
            order["urls"] = [str(u) for u in urls]
            order["files"] = []
            order["download_errors"] = []
            order["updated_at"] = _utc_now()
            self._write(data)
            return copy.deepcopy(order)

    def mark_failure(
        self, key: str, message: str, *, status: int, uncertain: bool, raw_response: str = ""
    ) -> Dict[str, Any]:
        with self._locked():
            data = self._read()
            order = data["orders"][key]
            order["status"] = "unknown" if uncertain else "failed"
            order["attempts"] = int(order.get("attempts") or 0) + 1
            order["http_status"] = int(status or 0)
            order["last_error"] = str(message or "")
            order["last_response"] = str(raw_response or "")[:20000]
            order["updated_at"] = _utc_now()
            self._write(data)
            return copy.deepcopy(order)

    def set_download_result(
        self, key: str, files: Sequence[str], errors: Sequence[str]
    ) -> Dict[str, Any]:
        with self._locked():
            data = self._read()
            order = data["orders"][key]
            order["files"] = [str(p) for p in files]
            order["download_errors"] = [str(e) for e in errors]
            order["updated_at"] = _utc_now()
            self._write(data)
            return copy.deepcopy(order)


@dataclass
class ImageResult:
    idempotency_key: str
    urls: List[str] = field(default_factory=list)
    files: List[str] = field(default_factory=list)
    download_errors: List[str] = field(default_factory=list)


class MojoChannel:
    """High-level MOJO channel: chat + idempotent image orders."""

    def __init__(self, client: MojoClient, orders: ImageOrderStore) -> None:
        self.client = client
        self.orders = orders

    @classmethod
    def from_env(
        cls, state_file: Optional[Path] = None, env: Optional[Mapping[str, str]] = None
    ) -> "MojoChannel":
        cfg = MojoConfig.from_env(env)
        path = state_file
        if path is None:
            source = _effective_env(env)
            raw_path = source.get("KY_MOJO_IMAGE_STATE") or ""
            path = Path(raw_path).expanduser() if raw_path else DEFAULT_STATE_FILE
        return cls(MojoClient(cfg), ImageOrderStore(path))

    def _download_all(self, order: Dict[str, Any], out: Optional[str]) -> ImageResult:
        key = str(order["idempotency_key"])
        urls = [str(u) for u in order.get("urls") or []]
        targets = _output_paths(urls, key, out)
        files: List[str] = []
        errors: List[str] = []
        for url, target in zip(urls, targets):
            try:
                self.client.download(url, target)
                files.append(str(target))
            except MojoError as err:
                errors.append("%s：%s" % (target.name, str(err)))
        self.orders.set_download_result(key, files, errors)
        return ImageResult(
            idempotency_key=key, urls=urls, files=files, download_errors=errors
        )

    def _submit(self, order: Dict[str, Any], out: Optional[str]) -> ImageResult:
        key = str(order["idempotency_key"])
        try:
            urls = self.client.generate_image(order["request"], key)
        except MojoAPIError as err:
            # Per MOJO's error table these are definite "未扣费" responses.
            definite_no_charge = err.status in (400, 401, 403, 404, 422, 429)
            uncertain = not definite_no_charge
            message = err.message
            self.orders.mark_failure(
                key, message, status=err.status, uncertain=uncertain, raw_response=err.raw
            )
            err.idempotency_key = key
            err.uncertain = uncertain
            raise
        except (MojoTransportError, MojoProtocolError) as err:
            message = err.message
            self.orders.mark_failure(
                key, message, status=err.status, uncertain=True, raw_response=err.raw
            )
            err.idempotency_key = key
            err.uncertain = True
            raise
        order = self.orders.mark_success(key, urls)
        return self._download_all(order, out)

    def image(
        self,
        prompt: str,
        *,
        model: str = "nano-banana-3",
        size: Optional[str] = None,
        resolution: Optional[str] = None,
        images: Optional[Sequence[str]] = None,
        image_url: Optional[str] = None,
        mode: Optional[str] = None,
        out: Optional[str] = None,
    ) -> ImageResult:
        request = build_image_request(
            model, prompt, size=size, resolution=resolution, images=images,
            image_url=image_url, mode=mode,
        )
        order, created = self.orders.reserve(request)
        if not created:
            raise MojoImagePending(order)
        return self._submit(order, out)

    def resume(self, key: str, *, out: Optional[str] = None) -> ImageResult:
        order = self.orders.get(key)
        status = str(order.get("status") or "")
        if status == "success":
            raise MojoOrderError(
                "这个幂等键对应的图片已经成功生成，不要重发。下载请运行："
                " python3 mojo_channel.py download %s" % key
            )
        if status == "failed":
            raise MojoOrderError(
                "这个幂等键的上一次请求已明确失败（未扣费）。请修正参数后用 image 重新下单。"
            )
        if status not in ("pending", "unknown"):
            raise MojoOrderError("这个图片订单的状态不支持 resume：%s" % status)
        return self._submit(order, out)

    def download(self, key: str, *, out: Optional[str] = None) -> ImageResult:
        order = self.orders.get(key)
        if order.get("status") != "success" or not order.get("urls"):
            raise MojoOrderError("这张图还没有确认生成成功，不能下载。")
        return self._download_all(order, out)


def _output_paths(urls: Sequence[str], key: str, out: Optional[str]) -> List[Path]:
    count = len(urls)
    if out:
        base = Path(out).expanduser()
        if base.exists() and base.is_dir():
            base = base / ("mojo-" + key[:8] + ".png")
    else:
        base = Path.cwd() / "mojo-images" / ("mojo-" + key[:8] + ".png")
    if count <= 1:
        return [base]
    return [
        base.with_name("%s-%d%s" % (base.stem, i, base.suffix or ".png"))
        for i in range(1, count + 1)
    ]


def _config_for_cli() -> MojoConfig:
    return MojoConfig.from_env()


def _print_models(as_json: bool = False) -> None:
    if as_json:
        print(json.dumps({
            "chat": list(CHAT_MODELS),
            "images": [
                {"id": mid, "note": note} for mid, note in IMAGE_MODEL_ROWS
            ],
            "pricing": PRICING_URL,
            "docs": DOCS_URL,
        }, ensure_ascii=False, indent=2))
        return
    print("MOJO 对话模型（%d）：" % len(CHAT_MODELS))
    for group, rows in CHAT_MODEL_GROUPS:
        print("\n[%s]" % group)
        for mid, note in rows:
            print("  %-40s %s" % (mid, note))
    print("\nMOJO 图片模型（%d）：" % len(IMAGE_MODEL_ROWS))
    for mid, note in IMAGE_MODEL_ROWS:
        print("  %-20s %s" % (mid, note))
    print("\n价格以 %s 为准；接口没有试算。" % PRICING_URL)


def _display_url(url: str) -> str:
    if str(url).startswith("data:"):
        head = str(url).split(",", 1)[0]
        return "%s,...（内嵌数据，%d 字符）" % (head, len(str(url)))
    return str(url)


def _print_orders(orders: Sequence[Mapping[str, Any]], as_json: bool = False) -> None:
    if as_json:
        print(json.dumps(list(orders), ensure_ascii=False, indent=2))
        return
    if not orders:
        print("还没有图片订单记录。")
        return
    for o in orders:
        key = str(o.get("idempotency_key") or "")
        print("%s  %-8s  %s  %s" % (
            key, str(o.get("status") or ""), str(o.get("created_at") or ""),
            str((o.get("request") or {}).get("model") or ""),
        ))
        if o.get("last_error"):
            print("  上次错误：%s" % o["last_error"])
        for url in o.get("urls") or []:
            print("  图片：%s" % _display_url(url))
        for path in o.get("files") or []:
            print("  已保存：%s" % path)
        for err in o.get("download_errors") or []:
            print("  下载失败：%s" % err)


def _print_image_result(result: ImageResult) -> None:
    print("幂等键：%s" % result.idempotency_key)
    for url in result.urls:
        if str(url).startswith("data:"):
            print("图片数据：%s" % _display_url(url))
        else:
            print("图片地址：%s" % url)
    for path in result.files:
        print("已保存：%s" % path)
    if result.download_errors:
        print("图片已经生成成功，但有下载失败：", file=sys.stderr)
        for err in result.download_errors:
            print(err, file=sys.stderr)
        print(
            "不要重新下单。可运行：python3 mojo_channel.py download %s"
            % result.idempotency_key,
            file=sys.stderr,
        )


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="跨领域 · MOJO API 渠道（对话 / 生图）",
        epilog="价格以 %s 为准。" % PRICING_URL,
    )
    parser.add_argument(
        "--state-file", default=None,
        help="图片幂等账本文件（默认 data/mojo_image_orders.json）",
    )
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_models = sub.add_parser("models", help="列出内置可用的 MOJO 模型（不联网）")
    p_models.add_argument("--json", action="store_true")

    p_live = sub.add_parser("live-models", help="用密钥 GET /v1/models（不扣费）")
    p_live.add_argument("--json", action="store_true")

    p_chat = sub.add_parser("chat", help="调用 OpenAI 兼容 /v1/chat/completions")
    p_chat.add_argument("--model", default="gpt-6.2-sol")
    p_chat.add_argument("--system", default=None)
    p_chat.add_argument("--max-tokens", type=int, default=None)
    p_chat.add_argument("--temperature", type=float, default=None)
    p_chat.add_argument("--top-p", type=float, default=None)
    p_chat.add_argument("--stream", action="store_true")
    p_chat.add_argument("text", nargs="*", help="消息文字；不写就从标准输入读")

    p_img = sub.add_parser("image", help="下单一张图片（自动生成并保存幂等键）")
    p_img.add_argument("--model", default="nano-banana-3")
    p_img.add_argument("--prompt", required=True)
    p_img.add_argument("--size", default=None)
    p_img.add_argument("--resolution", default=None)
    p_img.add_argument("--image", dest="images", action="append", default=None,
                       metavar="URL", help="参考图 https 直链，可重复；nano-banana-3 用")
    p_img.add_argument("--image-url", default=None,
                       help="mj-v9-4k 要放大的本站 mj-v9 图片链接")
    p_img.add_argument("--mode", default=None, help='mj-v9-4k 原图为快速档时填 fast')
    p_img.add_argument("--out", default=None, help="保存文件路径（省略时存到 mojo-images/）")

    p_orders = sub.add_parser("orders", help="查看本地图片幂等账本")
    p_orders.add_argument("--json", action="store_true")

    p_resume = sub.add_parser("resume", help="查单确认后，用原幂等键重试")
    p_resume.add_argument("key")
    p_resume.add_argument("--out", default=None)

    p_download = sub.add_parser("download", help="生成成功但下载失败时，只重下图片")
    p_download.add_argument("key")
    p_download.add_argument("--out", default=None)
    return parser


def _resolve_state_file(explicit: Optional[Path]) -> Path:
    if explicit is not None:
        return explicit
    raw_path = _effective_env().get("KY_MOJO_IMAGE_STATE") or ""
    return Path(raw_path).expanduser() if raw_path else DEFAULT_STATE_FILE


def _print_error_hint(err: MojoError) -> None:
    if not err.idempotency_key:
        return
    if err.uncertain:
        print(
            "幂等键：%s\n结果不明，可能已经扣费。先到 MOJO 控制台的「任务日志 / 使用日志」查这一单；"
            "确认后用原编号重试：python3 mojo_channel.py resume %s"
            % (err.idempotency_key, err.idempotency_key),
            file=sys.stderr,
        )
    else:
        print(
            "幂等键：%s\n接口已明确这次未扣费，可修正参数后用 image 重新下单。"
            % err.idempotency_key,
            file=sys.stderr,
        )


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = _build_parser()
    args = parser.parse_args(argv)
    state_arg = Path(args.state_file).expanduser() if args.state_file else None

    if args.cmd == "models":
        _print_models(bool(args.json))
        return 0
    if args.cmd == "orders":
        _print_orders(ImageOrderStore(_resolve_state_file(state_arg)).list(), bool(args.json))
        return 0

    try:
        if args.cmd == "live-models":
            client = MojoClient(_config_for_cli())
            items = client.list_models()
            if args.json:
                print(json.dumps(items, ensure_ascii=False, indent=2))
            else:
                for item in items:
                    print(str(item.get("id") or ""))
            return 0

        if args.cmd == "chat":
            text = " ".join(args.text).strip()
            if not text:
                text = sys.stdin.read().strip()
            if not text:
                raise MojoError("请输入要发送的文字。")
            messages: List[Dict[str, str]] = []
            if args.system:
                messages.append({"role": "system", "content": args.system})
            messages.append({"role": "user", "content": text})
            client = MojoClient(_config_for_cli())
            if args.stream:
                usage: Dict[str, Any] = {}
                for piece in client.chat_stream(
                    args.model, messages, max_tokens=args.max_tokens,
                    temperature=args.temperature, top_p=args.top_p, usage_out=usage,
                ):
                    print(piece, end="", flush=True)
                print()
            else:
                result = client.chat(
                    args.model, messages, max_tokens=args.max_tokens,
                    temperature=args.temperature, top_p=args.top_p,
                )
                print(result.content)
            return 0

        channel = MojoChannel.from_env(state_file=state_arg)
        if args.cmd == "image":
            result = channel.image(
                args.prompt, model=args.model, size=args.size,
                resolution=args.resolution, images=args.images,
                image_url=args.image_url, mode=args.mode, out=args.out,
            )
        elif args.cmd == "resume":
            result = channel.resume(args.key, out=args.out)
        elif args.cmd == "download":
            result = channel.download(args.key, out=args.out)
        else:
            parser.error("未知命令")
            return 2
        _print_image_result(result)
        return 0
    except MojoImagePending as err:
        print(err.message, file=sys.stderr)
        return 3
    except MojoError as err:
        # 上游中文错误原样打印；后面的幂等提示是工具自己的状态说明。
        print(err.message, file=sys.stderr)
        _print_error_hint(err)
        if err.uncertain:
            return 4
        if isinstance(err, MojoAPIError):
            return 1
        if isinstance(err, (MojoTransportError, MojoProtocolError)):
            return 4
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
