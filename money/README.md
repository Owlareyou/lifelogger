# Money

Goal: monthly spending by category against income, with as little typing as
possible and nothing counted twice. Spending is imported in batches from
records that already exist, not logged purchase by purchase.

## Sources

| Source | What it gives | How it arrives | Status |
|---|---|---|---|
| Bank top-up mails (方便付交易結果通知) | bank -> LINE Pay Money top-ups (amount, date) | Gmail, automatic | importer ready (`Code.gs`) |
| E-invoice carrier (手機條碼 / 載具) | every invoiced purchase: store, amount, date, items | monthly CSV export | cleaner ready (`clean_einvoice.py`) |
| Bank e-statement | debit card purchases and refunds, online banking transfers (salary / ATM lines if any) | monthly e-statement PDF by mail | reader ready (`ctbc_statement.py`, numbers only: memos and merchant names are bitmap text) |
| Payslip | monthly income | to confirm | planned |
| Cash | ATM withdrawals (transfers) + cash purchases with an e-invoice | statement + e-invoice | planned |

The e-invoice says *what was bought*; bank and top-up rows say *where the
money moved*. Matching the two is how double counting is avoided.

`Code.gs` parses one Taiwanese bank's top-up notification format. For
another bank, change `CTBC_QUERY` (sender and subject) and the field labels
in `parseCtbcTopup_`.

## E-invoice: what's realistic for one person
- The Ministry of Finance e-invoice API (AppID + APIKey) is only issued to
  businesses, organizations and agencies, with ISO 27001 required, so a
  personal project can't get one.
- The official e-invoice site sits behind a bot check, so scraping it isn't
  an option.
- Third-party apps that hold an AppID can export a month of carrier invoices
  as CSV (store, 統編, invoice number, line items). Invoices take 1-2 days to
  appear.

Flow: once a month, export last month's carrier CSV into a Drive inbox
folder, then clean it:

```
python3 -I clean_einvoice.py <inbox_dir> <out_dir> [extra_rules.csv]
```

`clean_einvoice.py` merges the monthly exports into `invoices_clean.csv`
(one row per invoice: brand name, first category guess, and a check that the
line items add up to the total) and `invoice_items_clean.csv` (one row per
line item, tagged item / discount / free). Junk lines such as carrier or
payment notes are dropped. Your own store keywords go in an optional
`pattern,category` CSV that stays local. The Sheet importer (next step) will
load these, keyed by invoice number so re-runs are safe.

## Bank e-statement reader
`python3 -I money/ctbc_statement.py <statement.pdf> <out.csv>` (needs `pdftotext`
from poppler, and `tesseract` with chi_tra for names and memos) writes `spend`
rows with ids `ctbc_stmt:<yyymm>:<line hash>`: debit card lines as `purchase` /
`refund` (counted, `pay_method` card, store name read by OCR until matching
gives the e-invoice's name) and online banking lines typed from their OCR'd
memo: stock words -> `investment`; 沖正 -> `refund`; 薪 in -> `income`; ATM /
top-up -> `transfer`; any other memo on money out -> `purchase`; no memo ->
`review`. Older statements are password-protected: the password comes from the
Keychain item `ctbc-statement` (account `statement`) at run time.
`--check` prints pass/fail only. Keep the PDF and the CSV outside the repo.

`python3 -I money/match_spend.py <spend.csv> <statement_rows.csv> -o <out.csv>`
applies rule 2 below: a bank debit with an e-invoice of the same amount (same
day, else +-1 day; each invoice used once) gets `counted = FALSE` and
`match_id`. Re-running changes nothing. `--test` runs its own check. In
practice the card's 交易日 is the invoice day.

## Monthly statement run
1. Gmail -> Drive: `saveCtbcStatements()` in `Code.gs` copies each new statement
   PDF into the Drive folder "LifeLog statements" (drive.file scope: it sees only
   what it made). `installStatementTrigger()` runs it daily at about 7.
2. Drive -> Mac: Google Drive for desktop syncs that folder.
3. Mac -> Sheet: `money/run_monthly.py --send` reads new PDFs and posts the rows
   to the web app (log `spend`); the web app matches them to e-invoices already
   in the tab and upserts by id. `sh money/install_monthly.sh` runs it daily at
   09:40 (nothing happens until a new statement arrives). Statements already
   sent are listed in `~/Library/Application Support/LifeLog/statements_sent.txt`.

## `spend` tab

`id | date | time | amount | txn_type | bucket | merchant | source | account | counted | match_id | note | imported_at | time_of_day | day_type | cal_block | pay_method | meal`

`build/build_spend.py` turns the cleaned e-invoice tables into `spend` rows
and fills the derived columns. The calendar blocks it reads for `cal_block`
(`build/calendar_blocks.json`) are built locally from your own calendars and
stay out of the repo. The dashboard's Spending view reads this tab live.

- `time_of_day`, `day_type`: from the purchase time (weekday / weekend).
- `cal_block`: the calendar or logged block covering the purchase, blank if none.
- `pay_method`: LINE Pay / card / cash when a source shows it, else blank
  (e-invoices carry no payment field).
- `meal` (food only): breakfast 5:00-10:30, lunch 10:30-14:30, afternoon
  snack 14:30-17:00, dinner 17:00-21:00, late-night 21:00-5:00. Change the
  ranges in `build/build_spend.py` (`MEALS`).

- `amount` is always positive TWD; `txn_type` gives its meaning: `purchase`,
  `refund`, `transfer`, `investment`, `income`, `review` (couldn't tell).
- `counted` is the one switch for totals:
  spending = sum(purchase, counted) - sum(refund, counted);
  income = sum(income, counted); invested = sum(investment).
  Transfers are never counted.
- `id` = `<source>:<ref>` (Gmail message id, invoice number, statement line
  hash). Every importer skips ids already in the tab.
- `account` is a plain label like "bank -> LINE Pay Money" or "cash". No
  account or card numbers ever go in the Sheet.

## Avoiding double counts
1. Wallet top-ups and ATM withdrawals are `transfer`, never counted. Money
   moved to a brokerage is `investment`, shown on its own.
2. A bank debit that also has an e-invoice (same day ±1, same amount): the
   e-invoice row is counted (it has the store and items); the bank row gets
   `counted = FALSE` and `match_id` = the e-invoice id.
3. Wallet-balance purchases only show up as e-invoices. Monthly check:
   top-ups minus wallet e-invoices ≈ wallet spending with no invoice. Shown as
   a gap, not guessed into a category.
4. Cash purchases count through their e-invoice; cash with no invoice stays a
   visible gap.

## Buckets
Rules live in a `category_rules` tab, seeded from `category_rules.csv`: a
regex on the store name (and item names when the e-invoice has them) ->
bucket. First match wins; no match -> `other`, reviewed weekly.

Buckets: food, essentials (bills, transport, household, pet supplies), fun
(includes other shopping), learning, other.

## Setup (standalone Apps Script project)
Kept apart from the Shortcut web app on purpose: that one is reachable by
anyone with its URL, so it shouldn't also hold Gmail access.

1. script.google.com > New project, e.g. `LifeLog Money`.
2. Project Settings: show `appsscript.json`, time zone Asia/Taipei. Script
   Properties: `SHEET_ID` = `<YOUR_SHEET_ID>` (the id in the Sheet's URL).
3. Paste `Code.gs` and `appsscript.json` from this folder.
4. Run `previewCtbcTopups` and approve. The log shows parsed rows, nothing
   is written.
5. Run `importCtbcTopups` once; rows land in `spend`.
6. Optional: `installDailyTrigger` imports every morning at about 6.

Permissions: Gmail is read-only (`gmail.readonly` via the REST API;
`GmailApp` would ask for full mail access). The script never sends, labels
or deletes mail.

## Next
- Bank statement importer (salary, ATM, transfers).
- Income from payslips.
- `category_rules` tab + categorizer, then the matching pass.
- Money view: income and savings next to spending, once that data exists.

Never in this repo: the Sheet id, any CSV export, statements, amounts.
