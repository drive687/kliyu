#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""跨领域 0.12.33：清空玩家自建卡 + 示例角色重排（staging 先做，不碰 prod）。

本脚本做四件事（dry-run 默认，--apply 前自动备份）：
  1. 删除所有 is_sample=0 的玩家自建 persona，以及它们的 messages / memories / generated_images。
  2. 删除不在当前 samples/gemini-*.json 名单里的 is_sample=1 示例（已裁掉的 4 张）。
  3. 给所有已验证账号补齐当前 10 张示例（本次新增 宋弥 / 陆朝 两张古法聊天）。
  4. 结果要求每账号示例恰为 10 张：剧情型 6（4男2女）+ 陪伴型 4（2男2女）。

注意：这是数据清理脚本，只对 --db 指定的库生效。正式线路由负责人上线时另行执行。
用法：
    python3 ky_reset_roster_01233.py --db /opt/kliyu-staging/data/kuayulingyu.db [--apply]
"""
from __future__ import annotations
import argparse, json, os, pathlib, sqlite3, time
from collections import Counter

HERE = pathlib.Path(__file__).resolve().parent
CHAT_MODEL = "claude-sonnet-5-5"


def load_samples():
    out = {}
    for fp in sorted((HERE / "samples").glob("gemini-*.json")):
        data = json.loads(fp.read_text(encoding="utf-8"))
        c = data["card"]
        out[c["name"]] = data
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", required=True)
    ap.add_argument("--apply", action="store_true")
    args = ap.parse_args()

    samples = load_samples()
    expected = Counter((s["card"]["type"], s["card"].get("gender")) for s in samples.values())
    print("current sample roster:", len(samples), "types/genders:", dict(expected))
    assert len(samples) == 10, "expected 10 sample cards"
    assert expected == Counter({("story", "male"): 4, ("story", "female"): 2,
                                ("companion", "male"): 2, ("companion", "female"): 2}), expected

    con = sqlite3.connect(args.db)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys = ON")

    custom = con.execute("SELECT id, owner_id, name FROM personas WHERE is_sample = 0 ORDER BY id").fetchall()
    keep = set(samples)
    all_samples = con.execute("SELECT id, owner_id, name FROM personas WHERE is_sample = 1 ORDER BY id").fetchall()
    stale = [r for r in all_samples if r["name"] not in keep]
    users = [int(r["id"]) for r in con.execute("SELECT id FROM users WHERE verified = 1 ORDER BY id")]

    print("custom (is_sample=0) personas to delete:", len(custom),
          [r["name"] for r in custom][:12])
    print("stale sample personas to delete:", len(stale),
          sorted(Counter(r["name"] for r in stale).items()))
    to_add = []
    for uid in users:
        existing = {r["name"] for r in con.execute(
            "SELECT name FROM personas WHERE owner_id = ? AND is_sample = 1", (uid,))}
        for nm, data in samples.items():
            if nm not in existing:
                to_add.append((uid, nm))
    print("verified users:", len(users), "| sample personas to add:", len(to_add),
          sorted(set(nm for _, nm in to_add)))

    if not args.apply:
        print("dry-run only. 加 --apply 才会写库。")
        con.close()
        return

    backup = args.db + ".pre-0.12.33-roster-reset.db"
    if os.path.exists(backup):
        backup = args.db + ".pre-0.12.33-roster-reset.%d.db" % int(time.time())
    bcon = sqlite3.connect(backup)
    con.backup(bcon)
    bcon.close()
    print("backup ->", backup)

    del_ids = [r["id"] for r in custom] + [r["id"] for r in stale]
    if del_ids:
        q = ",".join("?" * len(del_ids))
        for table in ("messages", "memories", "generated_images"):
            con.execute("DELETE FROM %s WHERE persona_id IN (%s)" % (table, q), del_ids)
        con.execute("DELETE FROM personas WHERE id IN (%s)" % q, del_ids)
    print("deleted personas:", len(del_ids))

    ts = int(time.time())
    added = 0
    for uid, nm in to_add:
        data = samples[nm]
        card = data["card"]
        cur = con.execute(
            "INSERT INTO personas(owner_id, name, card, source_text, chat_model, created_at, updated_at, is_sample) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, 1)",
            (uid, nm, json.dumps(card, ensure_ascii=False), data.get("source_text", ""),
             CHAT_MODEL, ts, ts),
        )
        pid = int(cur.lastrowid)
        greeting = (card.get("greeting") or "").strip()
        if greeting:
            con.execute(
                "INSERT INTO messages(persona_id, role, content, model, created_at) "
                "VALUES (?, 'assistant', ?, 'greeting', ?)", (pid, greeting, ts),
            )
        added += 1
        print("added", pid, nm, "→ user", uid)
    con.commit()
    print("added:", added)

    for u in users:
        rows = con.execute(
            "SELECT name, card FROM personas WHERE owner_id = ? AND is_sample = 1 ORDER BY id", (u,)
        ).fetchall()
        cnt = Counter(json.loads(r["card"]).get("type") for r in rows)
        print("user", u, "samples:", len(rows), dict(cnt),
              "| names:", [r["name"] for r in rows])
    print("total personas:", con.execute("SELECT COUNT(*) FROM personas").fetchone()[0],
          "| custom left:", con.execute("SELECT COUNT(*) FROM personas WHERE is_sample=0").fetchone()[0])
    con.close()


if __name__ == "__main__":
    main()
