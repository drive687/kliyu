#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""跨领域 0.12.30：给存量已验证账号补发示例角色「沈其微」（含 lorebook）。

仿 0.12.27 补发脚本口径：is_sample=1 + 一条 greeting 消息；dry-run 默认；
--apply 前 SQLite backup；幂等（同名 sample 已存在则 skip）。

用法（服务器上）：
    /usr/bin/python3 ky_add_shenqiwei_01230.py --db /opt/kliyu/data/kuayulingyu.db [--apply]
"""
from __future__ import annotations
import argparse, json, os, sqlite3, time, pathlib

SAMPLE = pathlib.Path(__file__).resolve().parent / "samples" / "gemini-10-companion_architect_sister.json"
CHAT_MODEL = "claude-sonnet-5-5"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", required=True)
    ap.add_argument("--apply", action="store_true")
    args = ap.parse_args()

    data = json.loads(SAMPLE.read_text(encoding="utf-8"))
    card = data.get("card") or {}
    name = (card.get("name") or "").strip()
    source_text = (data.get("source_text") or "")[:24000]
    assert name == "沈其微", name

    con = sqlite3.connect(args.db)
    con.row_factory = sqlite3.Row
    users = con.execute(
        "SELECT id FROM users WHERE verified = 1 ORDER BY id").fetchall()
    plan = []
    for u in users:
        exist = con.execute(
            "SELECT 1 FROM personas WHERE owner_id = ? AND name = ? AND is_sample = 1",
            (u["id"], name)).fetchone()
        if exist:
            print("skip exists:", u["id"]); continue
        plan.append(int(u["id"]))
    print("verified users:", len(users), "| to add:", len(plan))
    if not args.apply:
        print("dry-run only. 加 --apply 才会写库。"); con.close(); return

    if not plan:
        print("nothing to do"); con.close(); return

    backup = args.db + ".pre-0.12.30-shenqiwei.db"
    if os.path.exists(backup):
        backup = args.db + ".pre-0.12.30-shenqiwei.%d.db" % int(time.time())
    bcon = sqlite3.connect(backup); con.backup(bcon); bcon.close()
    print("backup ->", backup)

    ts = int(time.time())
    card_json = json.dumps(card, ensure_ascii=False)
    for uid in plan:
        cur = con.execute(
            "INSERT INTO personas(owner_id, name, card, source_text, chat_model, created_at, updated_at, is_sample) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, 1)",
            (uid, name, card_json, source_text, CHAT_MODEL, ts, ts))
        pid = int(cur.lastrowid)
        greeting = (card.get("greeting") or "").strip()
        if greeting:
            con.execute(
                "INSERT INTO messages(persona_id, role, content, model, created_at) "
                "VALUES (?, 'assistant', ?, 'greeting', ?)", (pid, greeting, ts))
        print("added persona", pid, "for user", uid)
    con.commit()

    for r in con.execute("SELECT COUNT(*) c FROM personas WHERE name = ? AND is_sample = 1", (name,)):
        print("total sample rows now:", r["c"])
    con.close()


if __name__ == "__main__":
    main()
