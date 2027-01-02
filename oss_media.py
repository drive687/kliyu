"""Kliyu media -> Aliyun OSS (same-bucket prefix `kliyu/`)."""
from __future__ import annotations

import base64
import hashlib
import hmac
import os
import urllib.error
import urllib.parse
import urllib.request
from email.utils import formatdate


class OssMediaError(RuntimeError):
    pass


EXT = {"image/jpeg": "jpg", "image/jpg": "jpg", "image/png": "png",
       "image/webp": "webp", "image/gif": "gif", "image/avif": "avif"}


def configured() -> bool:
    return bool(os.environ.get("KY_OSS_BUCKET") and os.environ.get("KY_OSS_ACCESS_KEY_ID")
                and os.environ.get("KY_OSS_ACCESS_KEY_SECRET"))


def _base() -> str:
    return os.environ.get("KY_OSS_PUBLIC_BASE", "").rstrip("/")


def public_url(key: str) -> str:
    base = _base()
    if base:
        return base + "/" + urllib.parse.quote(key, safe="/")
    endpoint = os.environ.get("KY_OSS_ENDPOINT", "oss-cn-hongkong.aliyuncs.com")
    bucket = os.environ["KY_OSS_BUCKET"]
    return "https://%s.%s/%s" % (bucket, endpoint, urllib.parse.quote(key, safe="/"))


def key_for(raw: bytes, mime: str, kind: str) -> str:
    prefix = os.environ.get("KY_OSS_PREFIX", "kliyu/").lstrip("/")
    ext = EXT.get((mime or "").split(";")[0].strip().lower(), "bin")
    return "%s%s/%s.%s" % (prefix, kind, hashlib.sha256(raw).hexdigest()[:32], ext)


def _signed_request(method: str, key: str, body: bytes | None = None,
                    content_type: str = "", extra: dict | None = None) -> tuple[int, bytes]:
    if not configured():
        raise OssMediaError("OSS not configured")
    endpoint = os.environ.get("KY_OSS_ENDPOINT", "oss-cn-hongkong.aliyuncs.com")
    bucket = os.environ["KY_OSS_BUCKET"]
    date = formatdate(usegmt=True)
    md5 = base64.b64encode(hashlib.md5(body).digest()).decode() if body is not None else ""
    to_sign = "\n".join([method, md5, content_type if body is not None else "", date,
                         "/" + bucket + "/" + key])
    sig = base64.b64encode(hmac.new(os.environ["KY_OSS_ACCESS_KEY_SECRET"].encode(),
                                    to_sign.encode(), hashlib.sha1).digest()).decode()
    headers = {"Date": date, "Authorization": "OSS %s:%s" % (
        os.environ["KY_OSS_ACCESS_KEY_ID"], sig)}
    if body is not None:
        headers.update({"Content-Type": content_type, "Content-MD5": md5,
                        "Content-Length": str(len(body))})
    headers.update(extra or {})
    url = "https://%s.%s/%s" % (bucket, endpoint, urllib.parse.quote(key, safe="/"))
    req = urllib.request.Request(url, data=body, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=90) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        raise OssMediaError("OSS %s failed: HTTP %s" % (method, e.code))


def put_image(raw: bytes, mime: str, kind: str) -> str:
    """Upload one image; deterministic content-addressed key => retries are idempotent."""
    mime = (mime or "image/jpeg").split(";")[0].strip().lower()
    key = key_for(raw, mime, kind)
    _signed_request("PUT", key, raw, mime,
                    {"Cache-Control": "public, max-age=31536000, immutable",
                     "Content-Disposition": "inline"})
    return key


def get_bytes(key: str) -> bytes:
    req = urllib.request.Request(public_url(key), method="GET")
    with urllib.request.urlopen(req, timeout=90) as r:
        return r.read()


def delete(key: str) -> None:
    _signed_request("DELETE", key)


def is_managed_url(value: str) -> bool:
    s = str(value or "")
    return bool(_base() and s.startswith(_base() + "/")) or (
        "://" + os.environ.get("KY_OSS_BUCKET", "") + "." + os.environ.get("KY_OSS_ENDPOINT", "")
        + "/" in s)

