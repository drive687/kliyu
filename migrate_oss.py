#!/usr/bin/env python3
"""One-time copy of existing Kliyu media from SQLite to OSS.

Usage:
  python3 migrate_oss.py [--db PATH] [--apply]

Dry-run by default. With --apply it first makes a SQLite online backup, then
uploads all still-embedded images and updates rows in a short transaction.
Re-running is idempotent: uploaded keys are content-addressed.
"""
import argparse
import base64
import datetime
import hashlib
import json
import os
import re
import sqlite3
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))


def load_env(path: str) -> None:
    for line in Path(path).read_text(errors="replace").splitlines():
        if "=" not in line or line.lstrip().startswith("#"):
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip())


DATA_URL_RE = re.compile(r"^data:(image/[a-z0-9.+-]+);base64,(.*)$", re.S)


def parse_data_url(value):
    m = DATA_URL_RE.match(str(value or "").strip())
    if not m:
        return None
    try:
        return m.group(1).lower(), base64.b64decode(m.group(2), validate=False)
    except Exception:
        return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", default=os.environ.get("KY_DB") or str(HERE / "data" / "kuayulingyu.db"))
    ap.add_argument("--apply", action="store_true")
    args = ap.parse_args()
    if not os.environ.get("KY_OSS_ACCESS_KEY_ID"):
        load_env("/opt/kliyu/app.env")
    import oss_media
    if not oss_media.configured():
        raise SystemExit("OSS is not configured")
    db_path = args.db
    conn = sqlite3.connect(db_path, timeout=30)
    conn.row_factory = sqlite3.Row
    tables = ("generated_images", "moments_images", "multi_world_images")
    for t in tables:
        assert "oss_key" in {r[1] for r in conn.execute("PRAGMA table_info(%s)" % t)}

    # 1. plan BLOB work
    blob_jobs = []
    for t in tables:
        for r in conn.execute(
            "SELECT id, mime, image FROM %s WHERE oss_key='' AND length(image)>0" % t
        ):
            blob_jobs.append((t, int(r["id"]), str(r["mime"] or "image/jpeg"), bytes(r["image"])))
    # 2. plan text work
    user_jobs = []
    for r in conn.execute("SELECT id, avatar FROM users WHERE instr(avatar,'data:image')>0"):
        parsed = parse_data_url(r["avatar"])
        if parsed:
            user_jobs.append((int(r["id"]), parsed))
    persona_jobs = []
    for r in conn.execute("SELECT id, appearance FROM personas WHERE instr(appearance,'data:image')>0"):
        try:
            d = json.loads(r["appearance"] or "{}")
        except Exception:
            continue
        for field in ("avatar", "background_image"):
            parsed = parse_data_url(d.get(field))
            if parsed:
                persona_jobs.append((int(r["id"]), field, parsed))
    pref_jobs = []
    for r in conn.execute("SELECT user_id, prefs_json FROM user_ui_prefs WHERE instr(prefs_json,'data:image')>0"):
        try:
            d = json.loads(r["prefs_json"] or "{}")
        except Exception:
            continue
        for field in ("custom_theme_img", "feed_cover_img"):
            parsed = parse_data_url(d.get(field))
            if parsed:
                pref_jobs.append((int(r["user_id"]), field, parsed))

    total_bytes = sum(len(x[3]) for x in blob_jobs) + sum(len(x[1][1]) for x in user_jobs)
    total_bytes += sum(len(x[2][1]) for x in persona_jobs) + sum(len(x[2][1]) for x in pref_jobs)
    print("plan: blobs=%d users=%d persona_fields=%d ui_pref_fields=%d bytes=%d" % (
        len(blob_jobs), len(user_jobs), len(persona_jobs), len(pref_jobs), total_bytes))
    if not args.apply:
        print("dry-run: no uploads or database updates")
        return
    if not blob_jobs and not user_jobs and not persona_jobs and not pref_jobs:
        print("nothing to migrate")
        return

    # SQLite-safe backup before touching anything.
    backup = db_path + ".pre-oss-" + datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    if not os.path.exists(backup):
        dst = sqlite3.connect(backup)
        conn.backup(dst)
        dst.close()
        print("backup:", backup)

    # Upload first (outside write transaction), remember only ids/keys.
    cache = {}

    def upload(raw, mime, kind):
        h = hashlib.sha256(raw).hexdigest()
        if h not in cache:
            cache[h] = oss_media.put_image(raw, mime, kind)
        return cache[h]

    blob_updates = []
    for t, rid, mime, raw in blob_jobs:
        blob_updates.append((t, rid, upload(raw, mime, {
            "generated_images": "generated", "moments_images": "moments",
            "multi_world_images": "world-images"}[t])))
    user_updates = [(rid, oss_media.public_url(upload(raw, mime, "avatars")))
                    for rid, (mime, raw) in user_jobs]
    persona_updates = []
    for rid, field, (mime, raw) in persona_jobs:
        kind = "persona-avatars" if field == "avatar" else "persona-backgrounds"
        persona_updates.append((rid, field, oss_media.public_url(upload(raw, mime, kind))))
    pref_updates = [(uid, field, oss_media.public_url(upload(raw, mime, "ui-prefs")))
                    for uid, field, (mime, raw) in pref_jobs]
    print("uploaded unique objects:", len(cache))

    # Fast final write transaction. Re-check JSON so a concurrent preference edit isn't clobbered.
    conn.execute("BEGIN IMMEDIATE")
    for t, rid, key in blob_updates:
        conn.execute("UPDATE %s SET oss_key=?, image=x'' WHERE id=? AND oss_key=''" % t, (key, rid))
    for rid, url in user_updates:
        conn.execute("UPDATE users SET avatar=? WHERE id=? AND substr(avatar,1,5)='data:'", (url, rid))
    persona_by_id = {}
    for rid, field, url in persona_updates:
        persona_by_id.setdefault(rid, {})[field] = url
    for rid, fields in persona_by_id.items():
        row = conn.execute("SELECT appearance FROM personas WHERE id=?", (rid,)).fetchone()
        try:
            d = json.loads(row[0] or "{}")
        except Exception:
            continue
        changed = False
        for field, url in fields.items():
            if isinstance(d.get(field), str) and d[field].startswith("data:"):
                d[field] = url
                changed = True
        if changed:
            conn.execute("UPDATE personas SET appearance=? WHERE id=?",
                         (json.dumps(d, ensure_ascii=False), rid))
    pref_by_id = {}
    for uid, field, url in pref_updates:
        pref_by_id.setdefault(uid, {})[field] = url
    for uid, fields in pref_by_id.items():
        row = conn.execute("SELECT prefs_json FROM user_ui_prefs WHERE user_id=?", (uid,)).fetchone()
        try:
            d = json.loads(row[0] or "{}")
        except Exception:
            continue
        changed = False
        for field, url in fields.items():
            if isinstance(d.get(field), str) and d[field].startswith("data:"):
                d[field] = url
                changed = True
        if changed:
            conn.execute("UPDATE user_ui_prefs SET prefs_json=? WHERE user_id=?",
                         (json.dumps(d, ensure_ascii=False), uid))
    conn.commit()
    print("done: blob_updates=%d user_updates=%d persona_updates=%d ui_pref_updates=%d" % (
        len(blob_updates), len(user_updates), len(persona_updates), len(pref_updates)))


if __name__ == "__main__":
    main()
