#!/usr/bin/env python3
"""Matching pass: keep each purchase counted once (rules in money/README.md).

    python3 -I money/match_spend.py <spend.csv> [more.csv ...] -o <out.csv>
    python3 -I money/match_spend.py --test

Reads `spend` rows (SPEND_HEADER columns) from one or more CSVs, e.g. the `spend`
tab exported, `build/spend_rows.csv` (e-invoices) and the output of
`ctbc_statement.py`, and writes them back with matches marked:

1. Bank card debits (source ctbc_stmt, txn_type purchase) and bank lines still
   under review (money out) are paired with an e-invoice of the same amount
   dated the same day, else the day before or after. Same day wins, then the
   nearest time order; each e-invoice pairs once. A paired bank row gets
   counted FALSE and match_id = the e-invoice id; the e-invoice stays counted
   (it has the store and items); its store name replaces a name read by OCR.
   An unpaired card debit stays counted: it is a
   purchase with no invoice.
2. Wallet top-ups (ctbc_topup) and ATM withdrawals are transfers, never counted.
3. Rows with the same id appear once (the first CSV given wins).

Prints counts only, never amounts or stores. Keep the CSVs outside the repo.
"""
import csv
import datetime as dt
import sys

SPEND_HEADER = ["id", "date", "time", "amount", "txn_type", "bucket", "merchant", "source", "account",
                "counted", "match_id", "note", "imported_at", "time_of_day", "day_type", "cal_block",
                "pay_method", "meal"]
BANK_SOURCES = {"ctbc_stmt"}
WINDOW_DAYS = 1


def cents(v):
    return round(float(str(v).replace(",", "") or 0) * 100)


def is_true(v):
    return str(v).strip().upper() == "TRUE"


def bank_out(r):
    if r["source"] not in BANK_SOURCES:
        return False
    if r["txn_type"] == "purchase":
        return True
    return r["txn_type"] == "review" and "money out" in r.get("note", "")


def match(rows):
    """Mark matches in place; returns a dict of counts."""
    invoices = [r for r in rows if r["source"] == "einvoice" and r["txn_type"] == "purchase"]
    by_amount = {}
    for inv in invoices:
        by_amount.setdefault(cents(inv["amount"]), []).append(inv)
    used = {r["match_id"] for r in rows if r["match_id"]}
    counts = {"bank_debits": 0, "paired": 0, "already_paired": 0, "unpaired": 0, "transfers_fixed": 0}

    for r in rows:
        if r["source"] == "ctbc_topup" or (r["txn_type"] == "transfer" and is_true(r["counted"])):
            if is_true(r["counted"]) or r["txn_type"] != "transfer":
                counts["transfers_fixed"] += 1
            r["txn_type"], r["counted"] = "transfer", "FALSE"

    for r in sorted((r for r in rows if bank_out(r)), key=lambda r: r["date"]):
        counts["bank_debits"] += 1
        if r["match_id"]:
            counts["already_paired"] += 1
            continue
        day = dt.date.fromisoformat(r["date"])
        best = None
        for inv in by_amount.get(cents(r["amount"]), []):
            if inv["id"] in used:
                continue
            gap = abs((dt.date.fromisoformat(inv["date"]) - day).days)
            if gap <= WINDOW_DAYS and (best is None or gap < best[0]):
                best = (gap, inv)
        if best is None:
            counts["unpaired"] += 1
            continue
        inv = best[1]
        used.add(inv["id"])
        r["counted"], r["match_id"] = "FALSE", inv["id"]
        if not r["merchant"] or "name from OCR" in r["note"]:
            r["merchant"] = inv["merchant"]
        if not r["bucket"]:
            r["bucket"] = inv["bucket"]
        if r["txn_type"] == "review":
            r["txn_type"] = "purchase"
        inv["pay_method"] = inv["pay_method"] or r["pay_method"]
        counts["paired"] += 1
    return counts


def double_counted(rows):
    """Bank rows still counted while their paired e-invoice is also counted (should be 0)."""
    ids = {r["id"]: r for r in rows}
    return sum(1 for r in rows if r["match_id"] and is_true(r["counted"])
               and is_true(ids.get(r["match_id"], {}).get("counted", "")))


def read(paths):
    rows, seen = [], set()
    for p in paths:
        with open(p, newline="", encoding="utf-8") as f:
            for r in csv.DictReader(f):
                if r["id"] in seen:
                    continue
                seen.add(r["id"])
                rows.append({k: r.get(k, "") or "" for k in SPEND_HEADER})
    return rows


def test():
    def row(id, date, amount, source, txn="purchase", note="", counted="TRUE"):
        r = dict.fromkeys(SPEND_HEADER, "")
        r.update(id=id, date=date, amount=amount, source=source, txn_type=txn, note=note, counted=counted)
        return r
    rows = [
        row("einvoice:A", "2026-11-09", "49", "einvoice"),
        row("einvoice:B", "2026-11-09", "49", "einvoice"),
        row("einvoice:C", "2026-11-12", "120", "einvoice"),
        row("einvoice:D", "2026-11-20", "300", "einvoice"),
        row("ctbc_stmt:1", "2026-11-09", "49.00", "ctbc_stmt"),          # same day
        row("ctbc_stmt:2", "2026-11-10", "49.00", "ctbc_stmt"),          # day after, takes B
        row("ctbc_stmt:3", "2026-11-10", "49.00", "ctbc_stmt"),          # no third invoice
        row("ctbc_stmt:4", "2026-11-13", "120.00", "ctbc_stmt"),         # day after
        row("ctbc_stmt:5", "2026-11-23", "300.00", "ctbc_stmt"),         # 3 days off: no
        row("ctbc_stmt:6", "2026-11-18", "333.00", "ctbc_stmt", "refund"),
        row("ctbc_stmt:7", "2026-11-20", "300.00", "ctbc_stmt", "review", "online banking, money out", "FALSE"),
        row("ctbc_topup:x", "2026-11-11", "500", "ctbc_topup", "transfer", counted="TRUE"),
    ]
    c = match(rows)
    by = {r["id"]: r for r in rows}
    checks = [
        (by["ctbc_stmt:1"]["match_id"] == "einvoice:A", "same-day pair"),
        (by["ctbc_stmt:2"]["match_id"] == "einvoice:B", "next-day pair uses the unused invoice"),
        (by["ctbc_stmt:3"]["match_id"] == "" and by["ctbc_stmt:3"]["counted"] == "TRUE", "no invoice left: stays counted"),
        (by["ctbc_stmt:4"]["match_id"] == "einvoice:C", "invoice the day before"),
        (by["ctbc_stmt:5"]["match_id"] == "", "outside +-1 day"),
        (by["ctbc_stmt:6"]["match_id"] == "", "refunds not paired"),
        (by["ctbc_stmt:7"]["match_id"] == "einvoice:D" and by["ctbc_stmt:7"]["txn_type"] == "purchase", "banking line pays an invoice"),
        (by["ctbc_topup:x"]["counted"] == "FALSE", "top-up not counted"),
        (all(by[f"einvoice:{k}"]["counted"] == "TRUE" for k in "ABCD"), "e-invoices stay counted"),
        (double_counted(rows) == 0, "nothing counted twice"),
        (c["paired"] == 4 and c["unpaired"] == 2, "counts"),
    ]
    again = match(rows)
    checks.append((again["paired"] == 0 and again["already_paired"] == 4, "second run changes nothing"))
    for ok, name in checks:
        print(("ok:   " if ok else "FAIL: ") + name)
    return all(ok for ok, _ in checks)


def main(argv):
    if "--test" in argv:
        sys.exit(0 if test() else 1)
    if "-o" not in argv:
        sys.exit(__doc__)
    i = argv.index("-o")
    out, paths = argv[i + 1], argv[:i] + argv[i + 2:]
    rows = read(paths)
    c = match(rows)
    with open(out, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=SPEND_HEADER)
        w.writeheader()
        w.writerows(rows)
    print(" ".join(f"{k}={v}" for k, v in c.items()), f"double_counted={double_counted(rows)}", f"rows={len(rows)}")


if __name__ == "__main__":
    main(sys.argv[1:])
