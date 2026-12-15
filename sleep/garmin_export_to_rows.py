"""Turn Garmin's account data export into rows for the LifeLog `sleep` tab.

Usage: python3 -I garmin_export_to_rows.py <export.zip or folder> [out.csv]
Reads every *sleepData*.json under DI_CONNECT/DI-Connect-Wellness/ and writes one
row per night, same columns as the `sleep` tab. Nights with no measured sleep
(UNCONFIRMED, no stage seconds) are skipped. Run by Claude in the cloud session;
the output is personal data, so it never goes into the lifelogger repo.
"""
import csv, io, json, sys, zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

TPE = timezone(timedelta(hours=8))
COLS = ['night', 'bedtime', 'wake_time', 'asleep_h', 'in_bed_h', 'deep_h',
        'light_h', 'rem_h', 'awake_h', 'score', 'source', 'updated_at']


def files(src):
    p = Path(src)
    if p.is_dir():
        for f in p.rglob('*.json'):
            if 'sleepdata' in f.name.lower():
                yield f.name, f.read_bytes()
    else:
        with zipfile.ZipFile(p) as z:
            for n in z.namelist():
                if n.lower().endswith('.json') and 'sleepdata' in n.lower().rsplit('/', 1)[-1]:
                    yield n, z.read(n)


def ts(v):
    if v in (None, ''):
        return None
    if isinstance(v, (int, float)):
        return datetime.fromtimestamp(v / 1000, timezone.utc)
    s = str(v).replace('Z', '')
    for f in ('%Y-%m-%dT%H:%M:%S.%f', '%Y-%m-%dT%H:%M:%S'):
        try:
            return datetime.strptime(s, f).replace(tzinfo=timezone.utc)
        except ValueError:
            pass
    return None


def score(e):
    s = e.get('sleepScores') or {}
    if isinstance(s, dict):
        for k in ('overallScore', 'overall', 'totalScore'):
            v = s.get(k)
            if isinstance(v, dict):
                v = v.get('value')
            if isinstance(v, (int, float)):
                return v
    for k in ('overallSleepScore', 'sleepScore'):
        v = e.get(k)
        if isinstance(v, dict):
            v = v.get('value')
        if isinstance(v, (int, float)):
            return v
    return ''


def rows(src, now):
    nights = {}
    for name, raw in files(src):
        data = json.loads(raw)
        if isinstance(data, dict):
            data = data.get('sleepData') or [data]
        for e in data:
            secs = [e.get(k) or 0 for k in ('deepSleepSeconds', 'lightSleepSeconds', 'remSleepSeconds')]
            if not any(secs):
                continue
            a, b = ts(e.get('sleepStartTimestampGMT')), ts(e.get('sleepEndTimestampGMT'))
            if not a or not b or b <= a:
                continue
            h = lambda x: round((x or 0) / 3600, 2)
            night = e.get('calendarDate') or b.astimezone(TPE).strftime('%Y-%m-%d')
            row = {
                'night': night,
                'bedtime': a.astimezone(TPE).isoformat(),
                'wake_time': b.astimezone(TPE).isoformat(),
                'asleep_h': h(sum(secs)),
                'in_bed_h': round((b - a).total_seconds() / 3600, 2),
                'deep_h': h(secs[0]), 'light_h': h(secs[1]), 'rem_h': h(secs[2]),
                'awake_h': h(e.get('awakeSleepSeconds')),
                'score': score(e), 'source': 'garmin_export', 'updated_at': now,
            }
            prev = nights.get(night)
            if not prev or row['in_bed_h'] > prev['in_bed_h']:
                nights[night] = row
    return [nights[k] for k in sorted(nights)]


if __name__ == '__main__':
    now = datetime.now(TPE).isoformat(timespec='seconds')
    out = rows(sys.argv[1], now)
    fh = open(sys.argv[2], 'w', newline='') if len(sys.argv) > 2 else sys.stdout
    w = csv.DictWriter(fh, COLS)
    w.writeheader()
    w.writerows(out)
    print(f'{len(out)} nights, {out[0]["night"] if out else "-"} to {out[-1]["night"] if out else "-"}', file=sys.stderr)
