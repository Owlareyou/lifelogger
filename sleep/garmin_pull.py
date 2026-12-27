"""Pull recent nights from Garmin Connect and turn them into `signals` rows.

Usage (from the LifeLog folder, with the Python 3.12 environment):
  .venv/bin/python sleep/garmin_pull.py [--days N] [--send]

Without --send it is a dry run: it prints the rows and sends nothing.
With --send it POSTs them to the intake web app as log "signals" (upserted by id,
so re-running never doubles).

Secrets come from the macOS Keychain, never from files or this repo:
  garmin-connect           account = Garmin email, password = Garmin password
  lifelog-web-app-url      password = the web app's /exec URL   (only for --send)
  lifelog-log-token        password = LOG_TOKEN                 (only for --send)
Add one with:  security add-generic-password -s <service> -a <account> -w
The first sign-in may ask for a Garmin verification code; after that the
sign-in tokens are kept in ~/.garminconnect (outside the repo) and reused.
"""
import argparse
import datetime as dt
import json
import re
import subprocess
import sys
import urllib.request

TOKENSTORE = "~/.garminconnect"
TAIPEI = dt.timezone(dt.timedelta(hours=8))


def keychain(service, field="password"):
    """Read a Keychain item: its password, or its account name."""
    if field == "password":
        cmd = ["security", "find-generic-password", "-s", service, "-w"]
        out = subprocess.run(cmd, capture_output=True, text=True)
        if out.returncode != 0:
            sys.exit(f"Keychain has no item for service '{service}'.")
        return out.stdout.rstrip("\n")
    out = subprocess.run(["security", "find-generic-password", "-s", service], capture_output=True, text=True)
    m = re.search(r'"acct"<blob>="([^"]*)"', out.stdout)
    if out.returncode != 0 or not m:
        sys.exit(f"Keychain item '{service}' has no account name.")
    return m.group(1)


def iso(ms, offset):
    return dt.datetime.fromtimestamp(ms / 1000, offset).isoformat(timespec="seconds")


def night_row(answer):
    """One Garmin sleep answer -> one signals row, or None if that night wasn't recorded."""
    d = (answer or {}).get("dailySleepDTO") or {}
    start, end = d.get("sleepStartTimestampGMT"), d.get("sleepEndTimestampGMT")
    if not start or not end or end <= start:
        return None
    offset = TAIPEI
    local = d.get("sleepStartTimestampLocal")
    if local:  # the watch's own offset at the time, if it looks sane
        diff = (local - start) / 60000
        if -720 <= diff <= 840 and diff % 15 == 0:
            offset = dt.timezone(dt.timedelta(minutes=diff))
    scores = d.get("sleepScores") or {}
    score = ((scores.get("overall") or {}).get("value"))
    hours = lambda k: round((d.get(k) or 0) / 3600, 2)
    return {
        "id": f"garmin:sleep:{d.get('calendarDate')}",
        "start": iso(start, offset),
        "end": iso(end, offset),
        "type": "sleep",
        "value": "" if score is None else score,
        "source": "garmin",
        "night": d.get("calendarDate"),
        "asleep_h": hours("sleepTimeSeconds"),
        "deep_h": hours("deepSleepSeconds"),
        "light_h": hours("lightSleepSeconds"),
        "rem_h": hours("remSleepSeconds"),
        "awake_h": hours("awakeSleepSeconds"),
    }


def pull(days):
    from garminconnect import Garmin  # only needed when actually pulling

    email = keychain("garmin-connect", "account")
    password = keychain("garmin-connect")
    g = Garmin(email, password, prompt_mfa=lambda: input("Garmin verification code: ").strip())
    g.login(TOKENSTORE)
    today = dt.datetime.now(TAIPEI).date()
    rows = []
    for i in range(days):
        day = (today - dt.timedelta(days=i)).isoformat()
        row = night_row(g.get_sleep_data(day))
        if row:
            rows.append(row)
    return sorted(rows, key=lambda r: r["start"])


def post(payload):
    url = keychain("lifelog-web-app-url")
    payload = dict(payload, token=keychain("lifelog-log-token"))
    req = urllib.request.Request(url, data=json.dumps(payload).encode(), headers={"Content-Type": "application/json"}, method="POST")
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode())


def send(rows):
    answer = post({"log": "signals", "rows": rows})
    if not answer.get("ok"):
        sys.exit("The web app said: " + str(answer.get("error")))
    return answer


def heartbeat(detail):
    """Tell the web app this run worked (the dashboard warns when this goes quiet).
    A failed report is printed, not fatal: the nights were already sent."""
    try:
        answer = post({"log": "heartbeat", "job": "garmin_pull", "detail": detail})
        if not answer.get("ok"):
            print("Heartbeat not saved: " + str(answer.get("error")))
    except Exception as e:  # noqa: BLE001 (a failed report must not fail the run)
        print(f"Heartbeat not saved: {e}")


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--days", type=int, default=3, help="nights to pull, counting back from today (default 3)")
    ap.add_argument("--send", action="store_true", help="send the rows to the web app (default: dry run)")
    a = ap.parse_args()
    rows = pull(max(1, a.days))
    for r in rows:
        print(f"{r['night']}  {r['start']} -> {r['end']}  asleep {r['asleep_h']} h  score {r['value'] or '-'}")
    if not rows:
        print("No recorded nights in that range.")
    if a.send and rows:
        ans = send(rows)
        print(f"Sent: {ans.get('added', 0)} added, {ans.get('replaced', 0)} replaced.")
        heartbeat(f"{len(rows)} nights, {ans.get('added', 0)} added, {ans.get('replaced', 0)} replaced")
    elif a.send:
        heartbeat(f"ran, no recorded nights in the last {max(1, a.days)} days")
    if not a.send:
        print("Dry run: nothing sent. Add --send to send these rows.")


if __name__ == "__main__":
    main()
