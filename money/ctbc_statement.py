#!/usr/bin/env python3
"""CTBC bank e-statement PDF -> `spend` rows (CSV), standard library only.

    python3 -I money/ctbc_statement.py <statement.pdf> <out.csv> [--period 11512] [--no-ocr]
    python3 -I money/ctbc_statement.py <statement.pdf> --check [--ocr]

Needs `pdftotext` (poppler, `brew install poppler`) on PATH. Older statements are
password-protected: the password is read at run time from the macOS Keychain item
service `ctbc-statement`, account `statement` (add it with
`security add-generic-password -a statement -s ctbc-statement -w`). It is never
printed, logged or written anywhere; it is passed to pdftotext for that one run.

The statement mail comes from ebill@estats.ctbcbank.com, subject
"中國信託銀行電子對帳單 <ROC yyymm>", with one PDF (CTBC_Bank_Estatement_<yyymm>.pdf).

What the PDF's text layer gives: CTBC draws Chinese with bitmap (Type 3) fonts that
carry no text, so only dates, amounts, country codes and Latin merchant names come
out. When `tesseract` (with chi_tra) is installed, each line's 摘要 cell is cut out
of a 300 dpi render (positions from `pdftotext -bbox-layout`) and read by OCR:
card lines get a merchant name, banking lines a memo and a txn_type. Renders go to
a temporary folder that is deleted afterwards.

Sections read:
- Visa debit card lines: transaction date, posting date, amount, country, TWD
  amount. A number in the second (right-hand) amount column is a credit (refund).
  Lines with a third date are foreign transactions; one with no country is the
  foreign transaction fee.
- Online / mobile banking lines (網路/電話/行動銀行金融卡消費扣款明細): date,
  支出 (out) or 存入 (in), account balance after it. Out or in is read from the
  column. Their meaning is in the memo (bill, purchase, transfer, stock buy):
  stock / fund words -> investment (not counted); money in with 薪 -> income;
  money in with 沖正 (reversal) / 退款 -> refund (counted, cancels the purchase);
  ATM / top-up / own-account words -> transfer; any other memo on money out ->
  purchase (counted; matching may still pair it with an e-invoice); no memo ->
  review (not counted).

The statement prints no card total and no full account ledger (the balance
column is the balance at that moment, with card spending in between), so
`--check` checks what the statement does carry. It prints only pass/fail and
counts, never amounts: every domestic card line's amount equals its 消費地金額
and every dated line was read. When there are banking lines it also compares
the summary closing balance with the last banking balance less card lines
posted after it; a mismatch is only a warning (some movements aren't printed).

Never commit a statement, its text, or the CSV this writes.
"""
import csv
import datetime as dt
import hashlib
import html
import os
import re
import shutil
import subprocess
import sys
import tempfile

SPEND_HEADER = ["id", "date", "time", "amount", "txn_type", "bucket", "merchant", "source", "account",
                "counted", "match_id", "note", "imported_at", "time_of_day", "day_type", "cal_block",
                "pay_method", "meal"]
SOURCE = "ctbc_stmt"
CARD_ACCOUNT = "CTBC Visa debit card"
BANK_ACCOUNT = "CTBC bank account"

DATE = re.compile(r"\d{4}/\d\d/\d\d")
NUM = re.compile(r"(?<![\d,.])\d{1,3}(?:,\d{3})*\.\d\d(?![\d])")
COUNTRY = re.compile(r"\s([A-Z]{2})\s")
# Page widths differ between statements, so columns are compared as a share of the
# line: (end of last number - end of first number) / end of last number.
# Card lines: 支出 0.28-0.41, 存入 (refund) 0.15-0.17. Banking lines: 支出 ~0.34.
CREDIT_SHARE = 0.22
IN_GAP_SHARE = 0.03  # banking: 存入 sits ~0.05 of the line closer to the balance than 支出


def money(s):
    return round(float(s.replace(",", "")), 2)


def iso(d):
    return d.replace("/", "-")


KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT = "ctbc-statement", "statement"


def keychain_password():
    """The statement PDF password from the macOS Keychain. Never printed, logged or stored."""
    out = subprocess.run(["security", "find-generic-password", "-s", KEYCHAIN_SERVICE,
                          "-a", KEYCHAIN_ACCOUNT, "-w"], capture_output=True)
    if out.returncode != 0:
        sys.exit(f"statement is password-protected and Keychain item '{KEYCHAIN_SERVICE}' "
                 f"(account '{KEYCHAIN_ACCOUNT}') was not found")
    return out.stdout.decode().rstrip("\n")


def pdf_password(path):
    """None if the PDF opens as is, else the Keychain password (older statements)."""
    if subprocess.run(["pdfinfo", path], capture_output=True).returncode == 0:
        return None
    pw = keychain_password()
    if subprocess.run(["pdfinfo", "-upw", pw, path], capture_output=True).returncode != 0:
        sys.exit("could not open the statement (wrong password or not a PDF)")
    return pw


def _pw_args(pw):
    return ["-upw", pw] if pw else []


def pdf_text(path, pw=None):
    """Text layer of the PDF (dates, amounts, Latin text)."""
    if pw is None:
        pw = pdf_password(path)
    out = subprocess.run(["pdftotext", "-layout"] + _pw_args(pw) + [path, "-"], capture_output=True, check=True)
    return out.stdout.decode("utf-8", "replace")


# ---------- OCR of the bitmap Chinese (merchant names, banking memos) ----------

WORD = re.compile(r'<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)</word>')
OCR_DPI = 300
OCR_PAD = 5
OCR_PAD_TIGHT = 3
CJK = re.compile(r"[\u4e00-\u9fff]")
CHANNEL_WORDS = re.compile(r"跨行轉|轉帳提|轉帳|行動網|行動銀行|網路銀行|網銀|網路|個人網")
# Card 摘要 starts with a channel code like 連支＊ / 連加＊; OCR reads ＊ as # 六 冰 or drops it
CARD_PREFIX = re.compile(r"^(?:\S?[支加])?[＊*#六冰]\s*|^\S?[支加](?=\S{2})")
JUNK_EDGES = re.compile(r"^[\W_]+|[\W_]+$")


def have_tesseract():
    return shutil.which("tesseract") is not None


def ocr_lines(path, pw=None):
    """For each transaction row, in page order: kind (card / bank), date, amount and the
    OCR'd text of the cell between the last date and the first amount (摘要)."""
    if pw is None:
        pw = pdf_password(path)
    bbox = subprocess.run(["pdftotext", "-bbox-layout"] + _pw_args(pw) + [path, "-"],
                          capture_output=True, check=True).stdout.decode("utf-8", "replace")
    out, k = [], OCR_DPI / 72
    with tempfile.TemporaryDirectory() as tmp:
        for pageno, page in enumerate(bbox.split("<page ")[1:], start=1):
            words = sorted(((float(a), float(b), float(c), float(d), html.unescape(t))
                            for a, b, c, d, t in WORD.findall(page)), key=lambda w: (w[1] + w[3]) / 2)
            rows, cur, last_y = [], [], None
            for w in words:
                y = (w[1] + w[3]) / 2
                if last_y is not None and y - last_y > 3:
                    rows.append(cur)
                    cur = []
                cur.append(w)
                last_y = y
            if cur:
                rows.append(cur)
            for ws in rows:
                ws.sort()
                dates = [w for w in ws if DATE.fullmatch(w[4])]
                nums = [w for w in ws if NUM.fullmatch(w[4])]
                if not dates or len(nums) != 2:
                    continue
                kind = "card" if len(dates) >= 2 else "bank"
                left = [w for w in dates if w[2] < nums[0][0]]
                if not left:
                    continue
                x0, x1 = left[-1][2] + 1, nums[0][0] - 1
                # 5 pt of margin above and below: tighter crops read much worse
                y0, y1 = min(w[1] for w in ws) - OCR_PAD, max(w[3] for w in ws) + OCR_PAD
                img = os.path.join(tmp, "cell")
                subprocess.run(["pdftoppm", "-f", str(pageno), "-l", str(pageno), "-r", str(OCR_DPI),
                                "-x", str(int(x0 * k)), "-y", str(int(y0 * k)),
                                "-W", str(max(1, int((x1 - x0) * k))), "-H", str(int((y1 - y0) * k)),
                                "-png", "-gray", "-singlefile"] + _pw_args(pw) + [path, img], check=True, capture_output=True)
                # three reads of the cell, keep the one with the most Chinese characters:
                # block mode keeping the middle line, single-line mode on the same crop,
                # single-line mode on a tighter crop
                reads = [middle_line(img + ".png", (y1 - y0) * k / 2), single_line(img + ".png")]
                ty0, ty1 = min(w[1] for w in ws) - OCR_PAD_TIGHT, max(w[3] for w in ws) + OCR_PAD_TIGHT
                subprocess.run(["pdftoppm", "-f", str(pageno), "-l", str(pageno), "-r", str(OCR_DPI),
                                "-x", str(int(x0 * k)), "-y", str(int(ty0 * k)),
                                "-W", str(max(1, int((x1 - x0) * k))), "-H", str(int((ty1 - ty0) * k)),
                                "-png", "-gray", "-singlefile"] + _pw_args(pw) + [path, img], check=True, capture_output=True)
                reads.append(single_line(img + ".png"))
                text = max(reads, key=lambda t: len(CJK.findall(t)))
                out.append({"kind": kind, "date": iso(dates[0][4]), "amount": money(nums[0][4]), "text": text})
    return out


def single_line(png):
    out = subprocess.run(["tesseract", png, "stdout", "-l", "chi_tra+eng", "--psm", "7"], capture_output=True)
    return re.sub(r"\s+", " ", out.stdout.decode("utf-8", "replace")).strip()


def middle_line(png, center_y):
    """OCR a crop that may hold parts of the rows above and below; keep the text line
    whose vertical centre is nearest the crop's centre (the row asked for)."""
    tsv = subprocess.run(["tesseract", png, "stdout", "-l", "chi_tra+eng", "--psm", "6", "tsv"],
                         capture_output=True).stdout.decode("utf-8", "replace")
    lines = {}
    for rec in tsv.split("\n")[1:]:
        f = rec.split("\t")
        if len(f) < 12 or f[0] != "5" or not f[11].strip():
            continue
        key = (f[2], f[3], f[4])
        left, top, width, height = (int(v) for v in f[6:10])
        lines.setdefault(key, []).append((left, top, width, height, f[11].strip()))
    if not lines:
        return ""

    def centre(words):
        return sum(t + h / 2 for _, t, _, h, _ in words) / len(words)

    words = sorted(min(lines.values(), key=lambda w: abs(centre(w) - center_y)))
    text, prev_right, char_h = "", None, max(h for *_, h, _ in words)
    for left, _, width, _, word in words:
        if prev_right is not None and left - prev_right > char_h * 0.4:
            text += " "
        text += word
        prev_right = left + width
    return text


def attach_ocr(card, deposit, lines):
    """Give each card / banking line its OCR text, pairing them in order; returns mismatches."""
    bad = 0
    for kind, items in (("card", card), ("bank", deposit)):
        found = [x for x in lines if x["kind"] == kind]
        if len(found) != len(items):
            bad += abs(len(found) - len(items))
        for item, o in zip(items, found):
            if item["date"] == o["date"] and item["amount"] == o["amount"]:
                item["memo"] = o["text"]
            else:
                bad += 1
    return bad


def classify_memo(memo, into):
    """Banking line memo -> (txn_type, counted, merchant). Plain keyword rules."""
    rest = CHANNEL_WORDS.sub(" ", memo or "")
    rest = re.sub(r"[\[\]|“”\"'‘’_]", " ", rest)
    rest = JUNK_EDGES.sub("", re.sub(r"\s+", " ", rest).strip())
    if not re.search(r"[\u4e00-\u9fffA-Za-z0-9]", rest):
        rest = ""
    if re.search(r"股票|買股|證券|交割|ETF|基金|定期定額", rest, re.I):
        return "investment", "FALSE", rest
    if into:
        if re.search(r"沖正|退款|退貨", rest):
            return "refund", "TRUE", re.sub(r"沖正\s*", "", rest)
        return ("income", "TRUE", rest) if re.search(r"薪", rest) else ("review", "FALSE", rest)
    if re.search(r"提款|ATM|儲值|轉存|還款|自己", rest, re.I) or not rest:
        return ("transfer" if rest else "review"), "FALSE", rest
    return "purchase", "TRUE", rest


def read_statement(path, ocr=None):
    """(card, banking, figures, unread, ocr_mismatches); OCR runs when tesseract is installed."""
    pw = pdf_password(path)
    card, deposit, figures, unread = parse(pdf_text(path, pw))
    bad = None
    if ocr is None:
        ocr = have_tesseract()
    if ocr and (card or deposit):
        bad = attach_ocr(card, deposit, ocr_lines(path, pw))
    del pw
    return card, deposit, figures, unread, bad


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
            share = (twd.end() - first.end()) / twd.end()
            card.append({
                "date": iso(dates[0]), "posted": iso(dates[1]),
                "amount": money(first.group()), "local": money(twd.group()),
                "credit": share < CREDIT_SHARE and bool(country),
                "country": country[0] if country else "",
                "foreign": len(dates) >= 3,
                "merchant": latin_merchant(line, dates, first.start()),
            })
        elif len(dates) == 1 and len(nums) == 2:
            amt, bal = nums
            deposit.append({"date": iso(dates[0]), "amount": money(amt.group()), "balance": money(bal.group()),
                            "_share": (bal.end() - amt.end()) / bal.end()})
        else:
            unread.append(line)
    # 支出 is the banking amount column nearest the left; a 存入 amount sits clearly
    # to its right (closer to the balance). Compared within one statement.
    if deposit:
        out_share = max(d["_share"] for d in deposit)
        for d in deposit:
            d["into"] = out_share - d.pop("_share") > IN_GAP_SHARE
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
        merchant = c["merchant"]
        if not merchant and c.get("memo"):
            squeezed = re.sub(r"(?<=[\u4e00-\u9fff＊*#])\s+|\s+(?=[\u4e00-\u9fff＊*#])", "", c["memo"])
            merchant = JUNK_EDGES.sub("", CARD_PREFIX.sub("", squeezed))
            if merchant:
                note.append("name from OCR")
        row(id=line_id(period, "card", [c["date"], c["posted"], c["amount"], c["credit"], c["foreign"]], seen),
            date=c["date"], amount=f"{c['amount']:.2f}",
            txn_type="refund" if c["credit"] else "purchase",
            merchant=merchant, account=CARD_ACCOUNT, counted="TRUE",
            pay_method="card", note="; ".join(note))

    for d in deposit:
        way = "in" if d["into"] else "out"
        if "memo" in d:
            txn, counted, merchant = classify_memo(d["memo"], d["into"])
            note = f"online banking, money {way}; memo (OCR): {d['memo']}"
        else:
            txn, counted, merchant = "review", "FALSE", ""
            note = f"online banking, money {way}; memo not read"
        row(id=line_id(period, "deposit", [d["date"], d["amount"], d["balance"]], seen),
            date=d["date"], amount=f"{d['amount']:.2f}", txn_type=txn,
            merchant=merchant, account=BANK_ACCOUNT, counted=counted,
            pay_method="bank transfer", note=note)
    return rows


def check(card, deposit, figures, unread):
    """Checks against what the statement itself carries. Prints no amounts."""
    domestic = [c for c in card if not c["foreign"]]
    results = [
        ("every domestic card line: amount = 消費地金額", all(c["amount"] == c["local"] for c in domestic)),
        ("every dated line with amounts was read", not unread),
    ]
    if deposit:
        last = deposit[-1]
        later = round(sum(-c["amount"] if c["credit"] else c["amount"]
                          for c in card if c["posted"] > last["date"]), 2)
        closing_ok = any(figures.count(round(last["balance"] - x, 2)) >= 2 for x in (0, later))
        # Not a hard check: the statement leaves out some movements (interest, deposits),
        # so a mismatch is reported but doesn't fail the run.
        print(("ok:   " if closing_ok else "warn: ") +
              "summary closing balance = last banking balance (less card lines posted after it)")
    else:
        print("note: no banking lines this month, closing balance not checked")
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
    if "--check" in argv:
        card, deposit, figures, unread, bad = read_statement(pdf, ocr="--ocr" in argv)
        ok = check(card, deposit, figures, unread)
        if bad is not None:
            print(("ok:   " if bad == 0 else "FAIL: ") + f"OCR cells paired with every line ({bad} off)")
            ok = ok and bad == 0
        sys.exit(0 if ok else 1)
    card, deposit, figures, unread, bad = read_statement(pdf, ocr=False if "--no-ocr" in argv else None)
    if bad:
        print(f"warning: {bad} OCR cells didn't pair with their line; those lines have no memo")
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
