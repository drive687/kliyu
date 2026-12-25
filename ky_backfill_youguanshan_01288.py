#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""0.12.88 上线：给已有已验证账号补发「游关山」示例角色。

新用户验证邮箱时 seed_demo_personas 会自动拿到 samples/gemini-15-story_youguanshan.json；
已有账号不会重新 seed，所以用这个脚本一次性补发。

默认 dry-run，不改数据；加 --apply 才写库。
- 只处理 verified=1 的账号；未验证的之后验证会自动拿到 11 张示例。
- 已有名字含「游关山」的角色（不论示例/自添）就跳过，避免重复。
- 插入 personas(is_sample=1) + 一条 greeting 消息（和 seed_demo_personas 一样）。
- 更新前先 sqlite backup 到 data/kuayulingyu.db.pre-0.12.88-youguanshan.db（已存在就加时间戳）。
"""
import argparse
import json
import os
import sys
import time

import app

SAMPLE = "gemini-15-story_youguanshan.json"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true", help="真正写入（默认预览）")
    args = ap.parse_args()

    fp = app.SAMPLES_DIR / SAMPLE
    data = json.loads(fp.read_text(encoding="utf-8"))
    card = app.normalize_card(data.get("card") or {})
    name = app.clean_text(card.get("name"), 60)
    source_text = app.clean_text(data.get("source_text"), app.MAX_SOURCE_CHARS)
    greeting = app.clean_text(card.get("greeting"), 800)
    if not name or name != "游关山":
        raise SystemExit("bad sample name: %r" % name)
    print("sample:", SAMPLE, "name:", name, "type:", card.get("type"),
          "chat_model:", app.CHAT_MODEL, "greeting_len:", len(greeting))

    with app._db_lock, app.db() as conn:
        conn.execute("BEGIN IMMEDIATE")
        users = conn.execute("SELECT id, email FROM users WHERE verified=1 ORDER BY id").fetchall()
        plan = []
        skipped = []
        for u in users:
            exists = conn.execute(
                "SELECT id, is_sample, name FROM personas WHERE owner_id = ? "
                "AND (name = ? OR name LIKE ?) LIMIT 1",
                (u["id"], name, "%游关山%"),
            ).fetchone()
            if exists:
                skipped.append((int(u["id"]), int(exists["id"]), int(exists["is_sample"])))
            else:
                plan.append(int(u["id"]))
        print("verified_users=%d plan=%d skipped_existing=%d" % (len(users), len(plan), len(skipped)))
        print("skipped_first20=%s" % skipped[:20])
        if not args.apply:
            print("DRY_RUN (no changes)")
            return 0

        backup = str(app.DB_PATH) + ".pre-0.12.88-youguanshan.db"
        if os.path.exists(backup):
            backup = str(app.DB_PATH) + ".pre-0.12.88-youguanshan.%d.db" % int(time.time())
        src = __import__("sqlite3").connect(str(app.DB_PATH))
        dst = __import__("sqlite3").connect(backup)
        src.backup(dst)
        dst.close(); src.close()
        print("backup ->", backup)

        ts = app.now_ts()
        made = 0
        for uid in plan:
            cur = conn.execute(
                "INSERT INTO personas(owner_id, name, card, source_text, chat_model, created_at, updated_at, is_sample) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, 1)",
                (uid, name, json.dumps(card, ensure_ascii=False), source_text, app.CHAT_MODEL, ts, ts),
            )
            pid = int(cur.lastrowid)
            if greeting:
                conn.execute(
                    "INSERT INTO messages(persona_id, role, content, model, created_at) "
                    "VALUES (?, 'assistant', ?, 'greeting', ?)",
                    (pid, greeting, ts),
                )
            made += 1
        print("APPLIED personas_added=%d" % made)
        print("still_without=%d" % conn.execute(
            "SELECT COUNT(*) FROM users WHERE verified=1 AND NOT EXISTS "
            "(SELECT 1 FROM personas p WHERE p.owner_id=users.id AND p.is_sample=1 AND p.name=?)",
            (name,),
        ).fetchone()[0])
        print("sample_count_now=%d" % conn.execute("SELECT COUNT(*) FROM personas WHERE is_sample=1", ()).fetchone()[0])
    return 0


if __name__ == "__main__":
    sys.exit(main())
