#!/usr/bin/env python3
"""Upload the frontend static files to wuxian-media/kliyu/static for the accelerated endpoint.

The served index.html is rewritten by app.py (KY_STATIC_BASE). JS/CSS copies in OSS
are text-rewritten so any embedded /static/ URLs also stay on the accelerated host.
"""
import mimetypes
import os
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

for line in Path("/opt/kliyu/app.env").read_text().splitlines():
    if "=" in line:
        k, v = line.split("=", 1)
        os.environ.setdefault(k, v)

import oss_media

STATIC = HERE / "static"
BASE = os.environ.get("KY_STATIC_BASE", "").rstrip("/")
if not BASE:
    raise SystemExit("KY_STATIC_BASE not set")
SKIP = {"index.html", "sw.js", "site.webmanifest"}

count = 0
total = 0
for p in sorted(STATIC.iterdir()):
    if not p.is_file() or p.name in SKIP:
        continue
    data = p.read_bytes()
    if p.suffix.lower() in (".js", ".css"):
        data = data.replace(b"/static/", (BASE + "/").encode())
    ctype = mimetypes.guess_type(p.name)[0] or "application/octet-stream"
    if p.suffix == ".webp":
        ctype = "image/webp"
    key = "kliyu/static/" + p.name
    oss_media._signed_request("PUT", key, data, ctype, {
        "Cache-Control": "public, max-age=31536000, immutable",
        "Content-Disposition": "inline",
    })
    count += 1
    total += len(data)
    print("put", p.name, len(data), ctype)
print("done", count, "files", total, "bytes")
