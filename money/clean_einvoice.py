"""Clean e-invoice carrier exports (手機條碼 / 載具) into two tidy tables.

Usage:
    python3 -I clean_einvoice.py <inbox_dir> <out_dir> [extra_rules.csv]

<inbox_dir> holds the monthly exports from an e-invoice app (one CSV per
month, columns 發票號碼, 消費時間, 店家名稱, 賣方統編, 消費品項, 單價, 個數,
小計, 總計; one row per line item). Writes to <out_dir>:

    invoices_clean.csv       one row per invoice, with a brand name, a first
                             category guess and a check that line items add
                             up to the invoice total
    invoice_items_clean.csv  one row per line item, tagged item / discount /
                             free

extra_rules.csv (optional, columns pattern,category) adds your own store
keywords ahead of the built-in ones. Keep it, the exports and the outputs out
of the repo: they are personal data (*.csv is git-ignored).
"""
import csv
import re
import sys
from collections import OrderedDict
from pathlib import Path

# Chain stores: legal name fragment -> short brand name.
BRANDS = [
    ('統一超商', '7-ELEVEN'), ('全家便利商店', 'FamilyMart'), ('萊爾富', 'Hi-Life'),
    ('全聯實業', 'PX Mart'), ('統康生活', 'Simple Mart'), ('康是美', 'Cosmed'), ('寶雅', 'POYA'),
    ('台灣中油', 'CPC'), ('遠東百貨', 'Far Eastern Dept Store'), ('遠東巨城', 'Big City Mall'),
    ('遠百企業', 'Far Eastern Mall'), ('太平洋崇光', 'SOGO'), ('好市多', 'Costco'),
    ('宜家家居', 'IKEA'), ('迪卡儂', 'Decathlon'), ('特力屋', 'B&Q'), ('和德昌', "McDonald's"),
    ('富利餐飲', 'KFC'), ('凱西咖啡館', 'Louisa Coffee'), ('義美', 'I-Mei'), ('誠品', 'Eslite'),
    ('台灣松本清', 'Matsumoto Kiyoshi'), ('安心食品', 'MOS Burger'), ('爭鮮', 'Sushi Express'),
]

# Generic keywords -> category. First match wins, so specific groups come first.
CATS = [
    ('Transport', ['加油站', '中油', '停車', '嘟嘟房', '高鐵', '台鐵', '客運']),
    ('Self care', ['藥局', '康是美', '松本清', '國民運動中心', '健身']),
    ('Learning', ['文具', '誠品', '圖書', '書店']),
    ('Shopping', ['百貨', '巨城', '宜家', '迪卡儂', '特力屋', '寶雅', '服裝', '服飾', '生活館', '宜得利']),
    ('Fun', ['威秀', '秀泰', '影城', '洋酒']),
    ('Food', ['超商', '便利商店', '萊爾富', '全聯', '統康', '好市多', '咖啡', '茶', '飯', '麵',
              '小吃', '餐', '食', '堡', '義美', '爭鮮', '壽司', '豆漿', '飲料', '拉麵', '烤']),
]

JUNK = re.compile(r'(信用卡號|^-{3,}$|發票載具|^付款[:：]|^\d{8,}$|^[A-Z0-9]{7}$)')
DISC = re.compile(r'(折|促|優惠|LINE POINT|折讓|買一送一|買1送1|送1|任選|\*\w{3,4}\*)')


def brand(m):
    for k, v in BRANDS:
        if k in m:
            return v
    return re.sub(r'(股份)?有限公司.*$', '', m) or m


def load_extra(path):
    rules = []
    with open(path, encoding='utf-8-sig') as f:
        for r in csv.DictReader(f):
            if r.get('pattern') and r.get('category'):
                rules.append((r['category'].strip(), [p for p in r['pattern'].split('|') if p]))
    return rules


def num(s):
    s = (s or '').strip()
    if s == '':
        return None
    v = round(float(s), 2)
    return int(v) if v == int(v) else v


def main(inbox, out, extra=None):
    cats = (load_extra(extra) if extra else []) + CATS

    def cat(m):
        for c, ks in cats:
            if any(k in m for k in ks):
                return c
        return 'Uncategorized'

    invs, items, dropped = OrderedDict(), [], 0
    for p in sorted(Path(inbox).glob('*.csv')):
        with open(p, encoding='utf-8-sig') as f:
            for r in csv.DictReader(f):
                no = r['發票號碼'].strip()
                dt = r['消費時間'].strip().replace('/', '-').replace(' ', 'T') + '+08:00'
                m, name = r['店家名稱'].strip(), r['消費品項'].strip()
                up, q, sub, tot = num(r['單價']), num(r['個數']), num(r['小計']), num(r['總計'])
                if no not in invs:
                    invs[no] = dict(invoice_no=no, datetime=dt, date=dt[:10], month=dt[:7],
                                    merchant_raw=m, merchant=brand(m), seller_tax_id=r['賣方統編'].strip(),
                                    total=tot, item_rows=0, items_sum=0, discount_sum=0,
                                    category_guess=cat(m), source_file=p.name)
                iv = invs[no]
                if (sub == 0 or sub is None) and JUNK.search(name):
                    dropped += 1
                    continue
                kind = 'discount' if (sub or 0) < 0 else ('free' if sub == 0 else 'item')
                if kind == 'item' and DISC.search(name) and (sub or 0) <= 0:
                    kind = 'discount'
                items.append(dict(invoice_no=no, datetime=dt, merchant=iv['merchant'], item=name,
                                  unit_price=up, qty=q, subtotal=sub, line_type=kind))
                iv['item_rows'] += 1
                iv['items_sum'] += sub or 0
                if (sub or 0) < 0:
                    iv['discount_sum'] += sub
    if not invs:
        sys.exit('no invoices found in ' + str(inbox))
    for iv in invs.values():
        iv['items_sum'] = round(iv['items_sum'], 2)
        iv['check'] = 'ok' if iv['items_sum'] == iv['total'] else 'mismatch'

    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    for name, rows in (('invoices_clean.csv', list(invs.values())), ('invoice_items_clean.csv', items)):
        with open(out / name, 'w', newline='', encoding='utf-8') as f:
            w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
            w.writeheader()
            w.writerows(rows)
    bad = sum(iv['check'] != 'ok' for iv in invs.values())
    unc = sum(iv['category_guess'] == 'Uncategorized' for iv in invs.values())
    print(f'invoices {len(invs)}, items {len(items)}, junk lines dropped {dropped}, '
          f'total mismatches {bad}, uncategorized {unc}')


if __name__ == '__main__':
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    main(*sys.argv[1:4])
