#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""跨领域 0.12.31：修复沈其微「已读乱回／口癖复读」的一次性数据迁移。

背景：0.12.30 上线的沈其微卡在 voice/语料条/文风条三处重复列了口癖「少来／至于吗／先吃饭」，
Gemini 4 Argon 把它们当成了每轮应答模板，连续复读；记忆整理器又把复读原句写回 summary，
形成正反馈。0.12.31 已改卡、改执行层 v1.2（H12 不复读）、改记忆整理 prompt。

本脚本只做两件事（dry-run 默认，--apply 前自动备份）：
  1. 把所有 is_sample=1 的沈其微 persona.card 更新为最新 sample 卡（0 口癖清单版）。
  2. 把已经复读固化的那份记忆（summary 里含「我叫至于吗」）改写成干净的 0.12.30 事实版。

用法（服务器上）：
    /usr/bin/python3 ky_fix_shenqiwei_01231.py --db /opt/kliyu/data/kuayulingyu.db [--apply]
"""
from __future__ import annotations
import argparse, json, os, pathlib, sqlite3, time

SAMPLE = pathlib.Path(__file__).resolve().parent / "samples" / "gemini-10-companion_architect_sister.json"

CLEAN_MEMORY = {
    "summary": "沈其微住在玩家对门，两人恋爱两年。玩家上个月随口问过一款胃药，她记在心里。某晚玩家发了一条仅她可见的朋友圈「住对门有什么用」。她深夜带着两盒胃药和一网兜橘子来敲门，把东西放在玄关柜上，说药店关门了，这是最后两盒，叮嘱吃完药再熬；临走说那条朋友圈她看到了，问「什么叫住对门没用」。次日早晨她煮了两碗粥，要玩家先吃饭再谈昨晚的事。玩家装傻绕圈，她拿手机里的截图点破，把手机扣回桌上。玩家说「住进来就不白按了」，她没接话。玩家问她记不记得自己的名字，她答不上来——玩家从没告诉过她。玩家自嘲「我叫至于吗」，随后起身一起收碗，她靠在厨房门口叮嘱洗洁精的位置、水别太烫。玩家讨打赏，她说十分钟后有个会。",
    "state": "早晨，玩家家厨房。玩家正在洗碗，沈其微靠在厨房门框上没拦，刚说过洗洁精在左边、水别开太烫。玩家讨打赏，她看了眼手机说十分钟后有个会。昨晚「什么叫住对门没用」还没正面回答；她不知道玩家的名字——玩家从没说过。关系温度：她嘴硬，但塞橘子、煮粥、叮嘱都透着在意。",
    "facts": [
        "玩家称呼沈其微为「姐姐」。",
        "沈其微住在玩家对门，两人恋爱两年。",
        "玩家熬夜，胃不太好；上个月随口问过一款胃药，沈其微记住了。",
        "沈其微夜里给玩家送来两盒胃药和一网兜橘子，摆在玄关柜上。",
        "沈其微开衫扣错了一颗扣子来过。",
        "玩家发过一条仅沈其微可见的朋友圈，原句是「住对门有什么用」。",
        "沈其微把那条朋友圈截图存在手机里。",
        "沈其微说「那门铃白按了」。",
        "早上沈其微煮了两碗粥，和玩家一起吃。",
        "玩家说「住进来就不白按了」。",
        "玩家问过沈其微是否知道自己名字，沈其微不知道——玩家从没告诉过她。",
        "玩家开玩笑说「我叫至于吗啊」，是玩笑不是真名。",
        "玩家起床后帮沈其微收碗洗碗。",
        "沈其微叮嘱水别开太烫。",
        "玩家向沈其微讨打赏。",
        "沈其微说十分钟后有个会。",
    ],
}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", required=True)
    ap.add_argument("--apply", action="store_true")
    args = ap.parse_args()

    card = json.loads(SAMPLE.read_text(encoding="utf-8"))["card"]
    card_json = json.dumps(card, ensure_ascii=False)

    con = sqlite3.connect(args.db)
    con.row_factory = sqlite3.Row
    rows = con.execute(
        "SELECT id, owner_id, card FROM personas WHERE is_sample = 1 AND name = ?", ("沈其微",)
    ).fetchall()
    mems = con.execute(
        "SELECT persona_id, summary FROM memories WHERE persona_id IN "
        "(SELECT id FROM personas WHERE is_sample = 1 AND name = ?)", ("沈其微",)
    ).fetchall()
    dirty = [m for m in mems if "我叫至于吗" in (m["summary"] or "")]
    print("sample personas:", len(rows), "| memories:", len(mems), "| dirty memories:", len(dirty))
    if not args.apply:
        print("dry-run only. 加 --apply 才会写库。")
        con.close()
        return

    backup = args.db + ".pre-0.12.31-shenqiwei-fix.db"
    if os.path.exists(backup):
        backup = args.db + ".pre-0.12.31-shenqiwei-fix.%d.db" % int(time.time())
    bcon = sqlite3.connect(backup)
    con.backup(bcon)
    bcon.close()
    print("backup ->", backup)

    for r in rows:
        con.execute("UPDATE personas SET card = ? WHERE id = ?", (card_json, r["id"]))
    print("updated cards:", len(rows))

    for m in dirty:
        con.execute(
            "UPDATE memories SET summary = ?, state = ?, facts = ?, updated_at = ? WHERE persona_id = ?",
            (CLEAN_MEMORY["summary"], CLEAN_MEMORY["state"],
             json.dumps(CLEAN_MEMORY["facts"], ensure_ascii=False), int(time.time()), m["persona_id"]),
        )
        print("cleaned memory:", m["persona_id"])
    con.commit()
    con.close()


if __name__ == "__main__":
    main()
