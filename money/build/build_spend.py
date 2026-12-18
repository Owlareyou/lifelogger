"""Build enriched spend rows from cleaned e-invoices.
Inputs: clean/invoices_clean.csv, clean/invoice_items_clean.csv, build/calendar_blocks.json
Output: build/spend_rows.json (list of rows matching SPEND_HEADER) + spend_rows.csv
"""
import csv, json, sys, os
from datetime import datetime, timedelta
from collections import Counter

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SPEND_HEADER = ["id","date","time","amount","txn_type","bucket","merchant","source","account",
                "counted","match_id","note","imported_at","time_of_day","day_type","cal_block","pay_method","meal"]

HOUSEHOLD = ["全聯","PX","好市多","Costco","COSTCO","IKEA","宜家","特力屋","B&Q","寶雅","POYA","美廉社",
             "Simple Mart","屈臣氏","康是美","藥局","藥妝","大樹","杏一","丁丁","家樂福","大創","DAISO","生活工場"]
BUCKET_MAP = {"Food":"food","Transport":"essentials","Self care":"essentials","Learning":"learning",
              "Fun":"fun","Other":"other","Uncategorized":"other"}

PET = ["寵物","Pet Park","PET PARK","毛孩","貓","狗"]  # pet supplies count as essentials

def bucket_for(cat, merchant, raw):
    if any(k in f"{merchant} {raw}" for k in PET):
        return "essentials"
    if cat == "Shopping":
        txt = f"{merchant} {raw}"
        return "essentials" if any(k in txt for k in HOUSEHOLD) else "fun"
    return BUCKET_MAP.get(cat, "other")

def time_of_day(h):
    if 5 <= h < 11: return "morning"
    if 11 <= h < 14: return "midday"
    if 14 <= h < 17: return "afternoon"
    if 17 <= h < 21: return "evening"
    return "night"

# Meal from purchase time, food receipts only (ranges are adjustable)
MEALS = [(5*60, 10*60+30, "breakfast"), (10*60+30, 14*60+30, "lunch"),
         (14*60+30, 17*60, "afternoon snack"), (17*60, 21*60, "dinner")]

def meal_for(bucket, dt):
    if bucket != "food": return ""
    m = dt.hour*60 + dt.minute
    for a, b, name in MEALS:
        if a <= m < b: return name
    return "late-night"

def load_blocks():
    blocks = json.load(open(os.path.join(BASE, "build", "calendar_blocks.json"), encoding="utf-8"))
    out = []
    for b in blocks:
        s = datetime.fromisoformat(b["start"]).replace(tzinfo=None)
        e = datetime.fromisoformat(b["end"]).replace(tzinfo=None)
        out.append((b["prio"], (e - s).total_seconds(), s, e, b["block"], b.get("what","")))
    return out

def block_at(blocks, t):
    hits = [b for b in blocks if b[2] <= t < b[3]]
    if not hits: return ""
    hits.sort(key=lambda b: (b[0], b[1]))  # lower prio first, then shortest
    return hits[0][4]

def main():
    items = list(csv.DictReader(open(os.path.join(BASE, "clean", "invoice_items_clean.csv"), encoding="utf-8")))
    linepay = {r["invoice_no"] for r in items if "LINE POINT" in r["item"].upper()}
    blocks = load_blocks()
    imported = os.environ.get("IMPORTED_AT") or (datetime.utcnow() + timedelta(hours=8)).strftime("%Y-%m-%dT%H:%M:%S+08:00")
    rows = []
    for r in csv.DictReader(open(os.path.join(BASE, "clean", "invoices_clean.csv"), encoding="utf-8")):
        dt = datetime.fromisoformat(r["datetime"][:19])
        b = bucket_for(r["category_guess"], r["merchant"], r["merchant_raw"])
        rows.append([
            "einvoice:" + r["invoice_no"], dt.strftime("%Y-%m-%d"), dt.strftime("%H:%M"),
            round(float(r["total"])), "purchase", b, r["merchant"], "einvoice", "",
            True, "", "", imported, time_of_day(dt.hour),
            "weekend" if dt.weekday() >= 5 else "weekday",
            block_at(blocks, dt), "LINE Pay" if r["invoice_no"] in linepay else "",
            meal_for(b, dt),
        ])
    rows.sort(key=lambda x: (x[1], x[2]))
    json.dump(rows, open(os.path.join(BASE, "build", "spend_rows.json"), "w", encoding="utf-8"), ensure_ascii=False)
    with open(os.path.join(BASE, "build", "spend_rows.csv"), "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f); w.writerow(SPEND_HEADER); w.writerows(rows)
    print(len(rows), "rows")
    for i, name in [(5, "bucket"), (13, "time_of_day"), (14, "day_type"), (15, "cal_block"), (16, "pay"), (17, "meal")]:
        print(name, Counter(x[i] for x in rows).most_common())
    tot = Counter(); [tot.update({x[5]: x[3]}) for x in rows]; print("NT$ by bucket", tot.most_common())

if __name__ == "__main__":
    main()
