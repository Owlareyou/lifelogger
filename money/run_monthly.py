#!/usr/bin/env python3
"""Send new CTBC statements from the synced Drive folder into the `spend` tab.

    python3 -I money/run_monthly.py            # dry run: lists new statements and row counts
    python3 -I money/run_monthly.py --send     # posts them to the web app (log "spend")
    python3 -I money/run_monthly.py --dir <folder>

The Apps Script `saveCtbcStatements` (money/Code.gs) copies each statement PDF
into the Drive folder "LifeLog statements"; Google Drive for desktop syncs it to
~/Library/CloudStorage/GoogleDrive-<account>/My Drive/LifeLog statements, which
is found by itself (or give --dir, or set LIFELOG_STATEMENT_DIR).

Each PDF is read with ctbc_statement.py (password from the Keychain when needed;
OCR of names and memos when tesseract is installed)
and its rows are posted in batches; the web app matches them to e-invoices and
upserts by id, so sending a statement twice changes nothing. Statements already
sent are listed in ~/Library/Application Support/LifeLog/statements_sent.txt
(file names only). Prints names and counts, never amounts.

Keychain items (as for the Garmin puller): lifelog-web-app-url, lifelog-log-token.
Standard library only, plus `pdftotext` and `tesseract` (with chi_tra).
"""
import glob
import json
import os
import subprocess
import sys
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ctbc_statement as stmt  # noqa: E402

STATE = os.path.expanduser("~/Library/Application Support/LifeLog/statements_sent.txt")
FOLDER = "LifeLog statements"
BATCH = 200


def find_dir(argv):
    if "--dir" in argv:
        return argv[argv.index("--dir") + 1]
    if os.environ.get("LIFELOG_STATEMENT_DIR"):
        return os.environ["LIFELOG_STATEMENT_DIR"]
    hits = glob.glob(os.path.expanduser(f"~/Library/CloudStorage/GoogleDrive-*/My Drive/{FOLDER}"))
    if not hits:
        sys.exit(f"No synced '{FOLDER}' folder found; is Google Drive for desktop running? (or pass --dir)")
    return hits[0]


def keychain(service):
    out = subprocess.run(["security", "find-generic-password", "-s", service, "-w"], capture_output=True, text=True)
    if out.returncode != 0:
        sys.exit(f"Keychain has no item for service '{service}'.")
    return out.stdout.rstrip("\n")


def post(rows):
    url, token = keychain("lifelog-web-app-url"), keychain("lifelog-log-token")
    totals = {"added": 0, "replaced": 0, "skipped": 0, "matched": 0}
    for i in range(0, len(rows), BATCH):
        body = json.dumps({"token": token, "log": "spend", "rows": rows[i:i + BATCH]}).encode()
        req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json"}, method="POST")
        with urllib.request.urlopen(req, timeout=120) as r:
            answer = json.loads(r.read().decode())
        if not answer.get("ok"):
            sys.exit("The web app said: " + str(answer.get("error")))
        for k in totals:
            totals[k] += answer.get(k, 0) or 0
    return totals


def main(argv):
    send = "--send" in argv
    folder = find_dir(argv)
    done = set(open(STATE, encoding="utf-8").read().split("\n")) if os.path.exists(STATE) else set()
    pdfs = sorted(p for p in glob.glob(os.path.join(folder, "*.pdf")) if os.path.basename(p) not in done)
    if not pdfs:
        print("no new statements")
        return
    for pdf in pdfs:
        name = os.path.basename(pdf)
        card, deposit, figures, unread, ocr_off = stmt.read_statement(pdf)
        if ocr_off:
            print(f"{name}: {ocr_off} OCR cells didn't pair with their line; those lines have no memo")
        if unread:
            print(f"{name}: {len(unread)} dated lines not understood; not sent, check the layout")
            continue
        rows = stmt.to_rows(card, deposit, stmt.period_from(pdf, None))
        if not send:
            print(f"{name}: {len(rows)} rows (dry run; --send to post)")
            continue
        t = post(rows)
        print(f"{name}: {len(rows)} rows, added {t['added']}, replaced {t['replaced']}, "
              f"matched to e-invoices {t['matched']}, skipped {t['skipped']}")
        os.makedirs(os.path.dirname(STATE), exist_ok=True)
        with open(STATE, "a", encoding="utf-8") as f:
            f.write(name + "\n")


if __name__ == "__main__":
    main(sys.argv[1:])
