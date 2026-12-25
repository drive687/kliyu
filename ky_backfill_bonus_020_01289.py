#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""0.12.89 一次性补发：500 后拿过 ¥0.15 的老用户补到 ¥0.20。

背景：0.12.87 把新用户赠送改成 ¥0.15（上限 800），0.12.89 改成 ¥0.20。
      已拿过 ¥0.15 的老用户差 5 分，这次只给 500 后（id 从第 500 名起）
      且 bonus_cents=15 的已验证用户补 ¥0.05，不动 500 前拿过 ¥0.30/0.50 等的人。

用法（默认只预览，不改数据）：
  set -a; . /opt/kliyu/app.env; set +a
  python3 ky_backfill_bonus_020_01289.py
  python3 ky_backfill_bonus_020_01289.py --apply

--apply 先 sqlite backup 到 data/kuayulingyu.db.pre-0.12.89-bonus-20.db，
每人的 bonus_cents 15→20、balance_cents +5、写一条 ledger(kind=bonus, +5)，
ref=backfill-bonus-20-20261225。更新条件带 verified=1 AND bonus_cents=15，
重复执行不会重复发。
"""
import argparse
import os
import sqlite3
import sys
import time

import app

AMOUNT_CENTS = 5
REF = "backfill-bonus-20-20261225"
DETAIL = "补发：新用户赠送调至 ¥0.20"


def _boundary(conn: sqlite3.Connection) -> int:
    """按 users.id 排序第 500 名（含）的 id。"""
    row = conn.execute("SELECT id FROM users ORDER BY id LIMIT 1 OFFSET 499").fetchone()
    return int(row[0]) if row else 0


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true", help="真正写入（默认只预览）")
    ap.add_argument("--min-id", type=int, default=0,
                    help="覆盖下限；默认取按 id 排序第 500 个用户的 id")
    args = ap.parse_args()

    with app._db_lock, app.db() as conn:
        conn.execute("BEGIN IMMEDIATE")
        boundary = args.min_id or _boundary(conn)
        rows = conn.execute(
            "SELECT id, email, signup_ip, bonus_cents, balance_cents FROM users "
            "WHERE id >= ? AND verified = 1 AND bonus_cents = 15 "
            "AND NOT EXISTS (SELECT 1 FROM ledger l WHERE l.user_id = users.id AND l.ref = ?) "
            "ORDER BY id",
            (boundary, REF),
        ).fetchall()
        print("boundary_id=%s eligible=%s" % (boundary, len(rows)))
        print("eligible_ids=%s" % ",".join(str(int(r["id"])) for r in rows))
        print("before_bonus_sum=%s" % conn.execute(
            "SELECT COALESCE(SUM(bonus_cents),0) FROM users WHERE id >= ? AND verified=1",
            (boundary,),
        ).fetchone()[0])
        if not args.apply:
            print("DRY_RUN (no changes)")
            return 0

        backup = str(app.DB_PATH) + ".pre-0.12.89-bonus-20.db"
        if os.path.exists(backup):
            backup = str(app.DB_PATH) + ".pre-0.12.89-bonus-20.%d.db" % int(time.time())
        src = sqlite3.connect(str(app.DB_PATH))
        dst = sqlite3.connect(backup)
        src.backup(dst)
        dst.close()
        src.close()
        print("backup ->", backup)

        ts = app.now_ts()
        for r in rows:
            cur = conn.execute(
                "UPDATE users SET bonus_cents = 20, balance_cents = balance_cents + ? "
                "WHERE id = ? AND verified = 1 AND bonus_cents = 15",
                (AMOUNT_CENTS, r["id"]),
            )
            if cur.rowcount != 1:
                raise RuntimeError("user %s bonus update rowcount=%s" % (r["id"], cur.rowcount))
            bal = int(conn.execute(
                "SELECT balance_cents FROM users WHERE id = ?", (r["id"],)
            ).fetchone()[0])
            conn.execute(
                "INSERT INTO ledger(user_id, kind, amount_cents, balance_cents, detail, ref, created_at) "
                "VALUES (?, 'bonus', ?, ?, ?, ?, ?)",
                (r["id"], AMOUNT_CENTS, bal, DETAIL, REF, ts),
            )

        trows, tamt = conn.execute(
            "SELECT COUNT(*), COALESCE(SUM(amount_cents),0) FROM ledger WHERE ref = ?", (REF,)
        ).fetchone()
        print("APPLIED eligible=%s ledger_rows_total=%s ledger_sum_total=%s" % (
            len(rows), trows, tamt))
        print("remaining_bonus15=%s" % conn.execute(
            "SELECT COUNT(*) FROM users WHERE id >= ? AND verified=1 AND bonus_cents=15",
            (boundary,),
        ).fetchone()[0])
        print("bonus20_now=%s" % conn.execute(
            "SELECT COUNT(*) FROM users WHERE id >= ? AND verified=1 AND bonus_cents=20",
            (boundary,),
        ).fetchone()[0])
    return 0


if __name__ == "__main__":
    sys.exit(main())
