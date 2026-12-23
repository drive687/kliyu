#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""跨领域 0.12.32：类型翻新 + 古法聊天样板卡补发。

规则（2026-12-23）：
  - 带剧情、演绎、动作互动的卡一律归剧情型（story）。
  - 陪伴型只做「古法聊天」：纯聊天、无动作无场景，但仍有人设。
  - 现有 45 张卡全部符合剧情型标准 → type 统一改 story（只改 type，不动其他字段）。
  - 新增两张古法聊天样板：林晚（旧书修复师）/ 周叙（结构工程师），伴星型，给所有已验邮箱账号补发。

dry-run 默认；--apply 前 SQLite backup；幂等：
  - 已 story 的卡不重复写；
  - 已有同名 persona 的账号跳过补发（不覆盖用户自建同名卡）。
用法：
    /usr/bin/python3 ky_type_refresh_01232.py --db /opt/kliyu/data/kuayulingyu.db [--apply]
"""
from __future__ import annotations
import argparse, json, os, pathlib, sqlite3, time

HERE = pathlib.Path(__file__).resolve().parent
NEW_SAMPLE_FILES = [
    HERE / "samples" / "gemini-11-companion_ancient_bookbinder.json",
    HERE / "samples" / "gemini-12-companion_ancient_engineer.json",
]
CHAT_MODEL = "claude-sonnet-5-5"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", required=True)
    ap.add_argument("--apply", action="store_true")
    args = ap.parse_args()

    new_samples = [json.loads(fp.read_text(encoding="utf-8")) for fp in NEW_SAMPLE_FILES]
    for data in new_samples:
        assert data["card"]["type"] == "companion", data["card"]["name"]

    con = sqlite3.connect(args.db)
    con.row_factory = sqlite3.Row
    rows = con.execute("SELECT id, owner_id, name, card, is_sample FROM personas ORDER BY id").fetchall()
    to_story = []
    for r in rows:
        try:
            c = json.loads(r["card"] or "{}")
        except Exception:
            continue
        if not isinstance(c, dict):
            continue
        if c.get("type") != "story":
            to_story.append((r["id"], r["owner_id"], r["name"]))

    users = [int(r["id"]) for r in con.execute("SELECT id FROM users WHERE verified = 1 ORDER BY id")]
    to_add = []
    for uid in users:
        for data in new_samples:
            nm = data["card"]["name"]
            exists = con.execute(
                "SELECT 1 FROM personas WHERE owner_id = ? AND name = ?", (uid, nm)
            ).fetchone()
            if not exists:
                to_add.append((uid, nm))

    print("total personas:", len(rows), "| non-story to retag:", len(to_story))
    print("retag sample:", to_story[:8], "..." if len(to_story) > 8 else "")
    print("verified users:", len(users), "| sample personas to add:", len(to_add))
    for uid, nm in to_add:
        print("  add", nm, "→ user", uid)

    if not args.apply:
        print("dry-run only. 加 --apply 才会写库。")
        con.close()
        return

    backup = args.db + ".pre-0.12.32-type-refresh.db"
    if os.path.exists(backup):
        backup = args.db + ".pre-0.12.32-type-refresh.%d.db" % int(time.time())
    bcon = sqlite3.connect(backup)
    con.backup(bcon)
    bcon.close()
    print("backup ->", backup)

    for pid, _uid, _name in to_story:
        row = con.execute("SELECT card FROM personas WHERE id = ?", (pid,)).fetchone()
        c = json.loads(row["card"] or "{}")
        c["type"] = "story"
        con.execute("UPDATE personas SET card = ?, updated_at = ? WHERE id = ?",
                    (json.dumps(c, ensure_ascii=False), int(time.time()), pid))
    print("retagged to story:", len(to_story))

    ts = int(time.time())
    added = 0
    for uid, nm in to_add:
        data = next(d for d in new_samples if d["card"]["name"] == nm)
        card = data["card"]
        cur = con.execute(
            "INSERT INTO personas(owner_id, name, card, source_text, chat_model, created_at, updated_at, is_sample) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, 1)",
            (uid, nm, json.dumps(card, ensure_ascii=False), data.get("source_text", ""), CHAT_MODEL, ts, ts),
        )
        pid = int(cur.lastrowid)
        greeting = (card.get("greeting") or "").strip()
        if greeting:
            con.execute(
                "INSERT INTO messages(persona_id, role, content, model, created_at) "
                "VALUES (?, 'assistant', ?, 'greeting', ?)", (pid, greeting, ts),
            )
        added += 1
        print("added persona", pid, nm, "→ user", uid)
    con.commit()
    print("added:", added)

    # summary
    counts = {}
    for r in con.execute("SELECT card FROM personas"):
        try:
            t = json.loads(r["card"] or "{}").get("type") or "?"
        except Exception:
            t = "?"
        counts[t] = counts.get(t, 0) + 1
    print("type counts now:", counts)
    con.close()


if __name__ == "__main__":
    main()
