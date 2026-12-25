#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""0.12.87 一次性补发：500 人上限关闭期间已验证但未获赠的用户。

用法（默认只预览，不改数据）：
  set -a; . /opt/kliyu/app.env; set +a
  python3 ky_backfill_bonus_800_01287.py
  python3 ky_backfill_bonus_800_01287.py --apply

范围：按 users.id 排序的第 500 名（含）起，verified=1 且 bonus_cents=0，
     并且没有 kind='bonus' 账本的用户。每人按新金额 15 分补发并写账本，
     同 signup_ip 已经有人获赠的按原规则跳过。更新条件带 verified=1 AND
     bonus_cents=0，重复执行也不会重复发（ref=backfill-500cap-20261225）。
"""
import argparse
import sys

import app

AMOUNT_CENTS = 15
REF = "backfill-500cap-20261225"
DETAIL = "补发：500 人上限关闭期间的新用户邮箱验证礼"


def _boundary(conn):
    """按 users.id 排序第 500 名（第 500 个注册用户，含）的 id。"""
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
            "SELECT u.id, u.email, u.signup_ip, u.balance_cents FROM users u "
            "WHERE u.id >= ? AND u.verified = 1 AND u.bonus_cents = 0 "
            "AND NOT EXISTS (SELECT 1 FROM ledger l WHERE l.user_id = u.id AND l.kind = 'bonus') "
            "ORDER BY u.id", (boundary,),
        ).fetchall()
        skipped_same_ip = []
        eligible = []
        for r in rows:
            ip = str(r["signup_ip"] or "").strip()
            same_ip = bool(ip) and conn.execute(
                "SELECT 1 FROM users WHERE signup_ip = ? AND bonus_cents > 0 AND id <> ? LIMIT 1",
                (ip, r["id"]),
            ).fetchone() is not None
            if same_ip:
                skipped_same_ip.append(int(r["id"]))
            else:
                eligible.append(r)

        print("boundary_id=%s candidate_rows=%s eligible=%s skipped_same_ip=%s" % (
            boundary, len(rows), len(eligible), skipped_same_ip))
        if eligible:
            print("eligible_ids=%s" % ",".join(str(int(r["id"])) for r in eligible))
        if not args.apply:
            print("DRY_RUN (no changes)")
            return 0

        for r in eligible:
            cur = conn.execute(
                "UPDATE users SET bonus_cents = ?, balance_cents = balance_cents + ? "
                "WHERE id = ? AND verified = 1 AND bonus_cents = 0",
                (AMOUNT_CENTS, AMOUNT_CENTS, r["id"]),
            )
            if cur.rowcount != 1:
                raise RuntimeError("user %s bonus update rowcount=%s" % (r["id"], cur.rowcount))
            bal = int(conn.execute("SELECT balance_cents FROM users WHERE id = ?", (r["id"],)).fetchone()[0])
            app.add_ledger(conn, int(r["id"]), "bonus", AMOUNT_CENTS, bal, DETAIL, REF)

        total_rows, total_amt = conn.execute(
            "SELECT COUNT(*), COALESCE(SUM(amount_cents), 0) FROM ledger WHERE ref = ?", (REF,)
        ).fetchone()
        print("APPLIED eligible=%s ledger_rows_total=%s ledger_sum_total=%s" % (
            len(eligible), total_rows, total_amt))
        print("still_missing=%s" % conn.execute(
            "SELECT COUNT(*) FROM users u WHERE u.id >= ? AND u.verified=1 AND u.bonus_cents=0 "
            "AND NOT EXISTS (SELECT 1 FROM ledger l WHERE l.user_id=u.id AND l.kind='bonus')",
            (boundary,),
        ).fetchone()[0])
    return 0


if __name__ == "__main__":
    sys.exit(main())
