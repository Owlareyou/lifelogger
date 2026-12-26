#!/usr/bin/env python3
"""CTBC bank e-statement PDF -> `spend` rows (CSV), standard library only.

    python3 -I money/ctbc_statement.py <statement.pdf> <out.csv> [--period 11512]
    python3 -I money/ctbc_statement.py <statement.pdf> --check

Needs `pdftotext` (poppler, `brew install poppler`) on PATH.

The statement mail comes from ebill@estats.ctbcbank.com, subject
"中國信託銀行電子對帳單 <ROC yyymm>", with one PDF (CTBC_Bank_Estatement_<yyymm>.pdf).

What the PDF's text layer gives: CTBC draws Chinese with bitmap (Type 3) fonts that
carry no text, so only dates, amounts, country codes and Latin merchant names come
out. Merchant names come later from matching against e-invoices (item 19).

Sections read:
- Visa debit card lines: transaction date, posting date, amount, country, TWD
  amount. A number in the second (right-hand) amount column is a credit (refund).
  Lines with a third date are foreign transactions; one with no country is the
  foreign transaction fee.
- Online / mobile banking lines (網路/電話/行動銀行金融卡消費扣款明細): date,
  支出 (out) or 存入 (in), account balance after it. Out or in is read from the
  column. Their meaning is in the memo (bill, purchase, transfer, stock buy),
  which is bitmap text, so they are txn_type `review`, counted FALSE, until the
  memo can be read.

The statement prints no card total and no full account ledger (the balance
column is the balance at that moment, with card spending in between), so
`--check` checks what the statement does carry. It prints only pass/fail and
counts, never amounts: every domestic card line's amount equals its 消費地金額,
the last banking line's balance equals the summary's closing balance, and
every dated line was read.

Never commit a statement, its text, or the CSV this writes.
"""
import csv
import datetime as dt
import hashlib
import os
import re
import subprocess
import sys

SPEND_HEADER = ["id", "date", "time", "amount", "txn_type", "bucket", "merchant", "source", "account",
                "counted", "match_id", "note", "imported_at", "time_of_day", "day_type", "cal_block",
                "pay_method", "meal"]
SOURCE = "ctbc_stmt"
CARD_ACCOUNT = "CTBC Visa debit card"
BANK_ACCOUNT = "CTBC bank account"

DATE = re.compile(r"\d{4}/\d\d/\d\d")
NUM = re.compile(r"(?<![\d,.])\d{1,3}(?:,\d{3})*\.\d\d(?![\d])")
COUNTRY = re.compile(r"\s([A-Z]{2})\s")
CREDIT_GAP = 20  # columns from a card line's amount to its 消費地金額: 支出 ~27-31, 存入 ~15
IN_GAP = 30      # columns from a banking line's amount to its balance: 支出 ~42, 存入 less


def money(s):
    return round(float(s.replace(",", "")), 2)


def iso(d):
    return d.replace("/", "-")


def pdf_text(path):
    out = subprocess.run(["pdftotext", "-layout", path, "-"], check=True, capture_output=True)
    return out.stdout.decode("utf-8", "replace")


def parse(text):
    """Return (card_lines, banking_lines, all_figures, unread_dated_lines) from pdftotext -layout output."""
    card, deposit, figures, unread = [], [], [], []
    for line in text.split("\n"):
        nums = list(NUM.finditer(line))
        figures += [money(m.group()) for m in nums]
        dates = DATE.findall(line)
        if not dates or not nums:
            continue
        country = COUNTRY.findall(line)
        if len(dates) >= 2 and len(nums) == 2:
            first, twd = nums
            gap = twd.end() - first.end()
            card.append({
                "date": iso(dates[0]), "posted": iso(dates[1]),
                "amount": money(first.group()), "local": money(twd.group()),
                "credit": gap <= CREDIT_GAP and bool(country),
                "country": country[0] if country else "",
                "foreign": len(dates) >= 3,
                "merchant": latin_merchant(line, dates, first.start()),
            })
        elif len(dates) == 1 and len(nums) == 2:
            amt, bal = nums
            deposit.append({"date": iso(dates[0]), "amount": money(amt.group()), "balance": money(bal.group()),
                            "into": bal.end() - amt.end() < IN_GAP})
        else:
            unread.append(line)
    return card, deposit, figures, unread


def latin_merchant(line, dates, amount_start):
    """Latin text between the last date and the first amount (foreign merchants), else ''."""
    last = list(DATE.finditer(line))[min(len(dates), 2) - 1]
    seg = line[last.end():amount_start].strip()
    return re.sub(r"\s{2,}", " ", seg) if re.search(r"[A-Za-z]", seg) else ""


def line_id(period, section, parts, seen):
    key = "|".join([period, section] + [str(p) for p in parts])
    seen[key] = seen.get(key, 0) + 1
    h = hashlib.sha1(f"{key}|{seen[key]}".encode()).hexdigest()[:12]
    return f"{SOURCE}:{period}:{h}"


def to_rows(card, deposit, period, now=None):
    now = now or dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    rows, seen = [], {}

    def row(**kw):
        r = dict.fromkeys(SPEND_HEADER, "")
        r.update(kw, source=SOURCE, imported_at=now)
        d = dt.date.fromisoformat(r["date"])
        r["day_type"] = "weekend" if d.weekday() >= 5 else "weekday"
        rows.append(r)

    for c in card:
        note = []
        if c["foreign"]:
            note.append("foreign" + (f" {c['country']}" if c["country"] else " fee"))
        note.append(f"posted {c['posted']}")
        row(id=line_id(period, "card", [c["date"], c["posted"], c["amount"], c["credit"], c["foreign"]], seen),
            date=c["date"], amount=f"{c['amount']:.2f}",
            txn_type="refund" if c["credit"] else "purchase",
            merchant=c["merchant"], account=CARD_ACCOUNT, counted="TRUE",
            pay_method="card", note="; ".join(note))

    for d in deposit:
        way = "in" if d["into"] else "out"
        row(id=line_id(period, "deposit", [d["date"], d["amount"], d["balance"]], seen),
            date=d["date"], amount=f"{d['amount']:.2f}", txn_type="review",
            account=BANK_ACCOUNT, counted="FALSE",
            note=f"online banking, money {way}; memo not in PDF text")
    return rows


def check(card, deposit, figures, unread):
    """Checks against what the statement itself carries. Prints no amounts."""
    domestic = [c for c in card if not c["foreign"]]
    results = [
        ("every domestic card line: amount = 消費地金額", all(c["amount"] == c["local"] for c in domestic)),
        ("closing balance in the summary = last banking line's balance",
         bool(deposit) and figures.count(deposit[-1]["balance"]) >= 3),
        ("every dated line with amounts was read", not unread),
    ]
    print(f"card lines: {len(card)} ({sum(c['credit'] for c in card)} credits, "
          f"{sum(c['foreign'] for c in card)} foreign); banking lines: {len(deposit)} "
          f"({sum(d['into'] for d in deposit)} in)")
    for name, ok in results:
        print(("ok:   " if ok else "FAIL: ") + name)
    return all(ok for _, ok in results)


def period_from(path, given):
    if given:
        return given
    m = re.search(r"(\d{5})", os.path.basename(path))
    if not m:
        sys.exit("can't read the statement month from the file name; pass --period <ROC yyymm>")
    return m.group(1)


def main(argv):
    args = [a for a in argv if not a.startswith("--")]
    period = None
    if "--period" in argv:
        period = argv[argv.index("--period") + 1]
        args.remove(period)
    if not args:
        sys.exit(__doc__)
    pdf = args[0]
    card, deposit, figures, unread = parse(pdf_text(pdf))
    if "--check" in argv:
        sys.exit(0 if check(card, deposit, figures, unread) else 1)
    if len(args) < 2:
        sys.exit("give an output CSV path (outside the repo), or --check")
    out = os.path.abspath(args[1])
    repo = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    if out.startswith(repo + os.sep):
        sys.exit("refusing to write statement data inside the repo")
    rows = to_rows(card, deposit, period_from(pdf, period))
    with open(out, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=SPEND_HEADER)
        w.writeheader()
        w.writerows(rows)
    print(f"{len(rows)} rows -> {out}")


if __name__ == "__main__":
    main(sys.argv[1:])
