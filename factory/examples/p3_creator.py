"""Creator Brand Deal & Income Tracker — pipeline, invoices, overdue payments, rate calculator."""
import random, sys, datetime as dt
sys.path.insert(0, __import__("os").path.dirname(__import__("os").path.dirname(__import__("os").path.abspath(__file__))))
from kit2 import *

P, A = "2A1052", "FF5FA2"   # ameixa profunda + rosa
TABS = ["Start Here", "Dashboard", "Deals", "Expenses", "Rate Calculator", "Settings"]
k = Kit2(P, A, rows=400, tabs=TABS)
k.start("Brand Deal & Income Tracker",
        "Every brand deal from pitch to payment, the invoices brands still owe you, and what to charge for the next one.",
        [("Set your basics", "Settings: today's date (automatic), platforms, deliverables and your CPM rates. Rate Calculator: your followers and views."),
         ("Log every deal", "Deals: one row per deal. Move it through the stages. Add the invoice date and when it gets paid."),
         ("Chase and grow", "The dashboard shows what's overdue, your weighted pipeline, best platforms and best brands.")],
        ["Payment status is automatic: Not invoiced, Awaiting, Overdue or Paid. Overdue rows turn red.",
         "Pipeline value is weighted by stage: a pitch counts 10%, a signed deal 90%.",
         "Rate Calculator gives a starting price from your views and CPM. Add usage rights and exclusivity on top.",
         "Income counts when the brand pays you, which is how most creators report it.",
         "Google Sheets: everything works the same. Delete the example rows when you start."],
        "For personal use. Please don't share or resell this file.")
STAGES = ["Pitched", "Negotiating", "Signed", "Content live", "Invoiced", "Paid", "Lost"]
PROB = [0.1, 0.4, 0.9, 1, 1, 1, 0]
refs, lists = k.settings(
    [("Today (automatic)", "=TODAY()", DATE, "Used for overdue days. Leave the formula unless you want to check a past date."),
     ("Tax year", 2026, "0", None),
     ("Default payment terms (days)", 30, "0", None),
     ("Usage rights uplift", 0.3, PCT, "Added to your rate when a brand can reuse your content in ads."),
     ("Exclusivity uplift", 0.25, PCT, "Added when you can't work with competitors for a period."),
     ("Monthly income goal", 6000, CUR0, None)],
    [("Platforms", ["Instagram", "TikTok", "YouTube", "Newsletter", "Podcast", "Blog"]),
     ("Stages", STAGES),
     ("Deliverables", ["Reel", "TikTok video", "Story set", "Feed post", "YouTube integration", "YouTube dedicated", "Newsletter ad", "UGC video", "Bundle"]),
     ("Expense categories", ["Equipment", "Software", "Props & product", "Editing help", "Travel", "Agency / manager fee", "Other"])])
TODAY, YEAR, TERMS = refs["Today (automatic)"], refs["Tax year"], refs["Default payment terms (days)"]
arr_st = "{" + ",".join(f'"{s}"' for s in STAGES) + "}"
arr_p = "{" + ",".join(str(p) for p in PROB) + "}"

random.seed(11)
brands = ["Lumen Skin", "Driftwood Co.", "Pocket Plan", "Nova Fit", "Bloom Tea", "Northside Coffee", "Kite Travel", "Juniper Home",
          "Velvet Lab", "Sunday Studio", "Peak Nutrition", "Mira Jewelry", "Halo Sleep", "Atlas Bags", "Fable Books", "Oak & Ivy"]
plat_deliv = {"Instagram": ["Reel", "Story set", "Feed post"], "TikTok": ["TikTok video"], "YouTube": ["YouTube integration", "YouTube dedicated"],
              "Newsletter": ["Newsletter ad"]}
base = {"Reel": 1400, "Story set": 650, "Feed post": 900, "TikTok video": 1100, "YouTube integration": 2600, "YouTube dedicated": 5200, "Newsletter ad": 700}
deals = []
for i in range(38):
    pitch = dt.date(2026, 1, 3) + dt.timedelta(days=int(330 * (i / 38) ** 0.8) + random.randint(-4, 4))
    plat = random.choices(list(plat_deliv), weights=[5, 4, 2, 2])[0]
    dl = random.choice(plat_deliv[plat])
    fee = round(base[dl] * random.uniform(0.7, 1.5) / 50) * 50
    usage = random.random() < 0.3
    if usage:
        fee = round(fee * 1.3 / 50) * 50
    age = (dt.date(2026, 12, 9) - pitch).days
    if age < 25:
        stage = random.choice(["Pitched", "Pitched", "Negotiating"])
    elif age < 50:
        stage = random.choice(["Negotiating", "Signed", "Content live", "Invoiced"])
    else:
        stage = random.choices(["Paid", "Lost"], weights=[14, 2])[0]
    due = pitch + dt.timedelta(days=random.randint(10, 20)) if stage not in ("Pitched", "Negotiating", "Lost") else None
    inv = due + dt.timedelta(days=random.randint(1, 4)) if stage in ("Invoiced", "Paid") else None
    terms = random.choice([30, 30, 45]) if inv else None
    paid = inv + dt.timedelta(days=terms + random.randint(-10, 6)) if stage == "Paid" else None
    if paid and paid > dt.date(2026, 12, 8):
        stage, paid = "Invoiced", None
    deals.append([random.choice(brands), "", plat, dl, stage, pitch, fee, "Yes" if usage else "No", due, inv, terms, paid])
deals.sort(key=lambda d: d[5])
k.table("Deals", "One row per deal, from pitch to payment. Gray columns calculate themselves.", [
    dict(h="Brand", w=17),
    dict(h="Contact", w=14),
    dict(h="Platform", w=12, dv=lists["Platforms"]),
    dict(h="Deliverable", w=17, dv=lists["Deliverables"]),
    dict(h="Stage", w=13, dv=lists["Stages"]),
    dict(h="Pitch date", w=12, fmt=DATE),
    dict(h="Fee", w=11, fmt=CUR0, total="sum"),
    dict(h="Usage rights?", w=10, dv='"Yes,No"', align="center"),
    dict(h="Content due", w=12, fmt=DATE),
    dict(h="Invoice date", w=12, fmt=DATE),
    dict(h="Terms (days)", w=9, fmt="0"),
    dict(h="Paid on", w=12, fmt=DATE),
    dict(h="Payment due", w=12, fmt=DATE, kind="calc", f=lambda r: f'=IF(K{r}="","",K{r}+IF(L{r}="",{TERMS},L{r}))'),
    dict(h="Payment status", w=13, kind="calc", f=lambda r: f'=IF($B{r}="","",IF(F{r}="Lost","Lost",IF(M{r}<>"","Paid",IF(K{r}="","Not invoiced",IF({TODAY}>N{r},"Overdue","Awaiting")))))'),
    dict(h="Days late", w=9, fmt="0", kind="calc", f=lambda r: f'=IF(O{r}="Overdue",{TODAY}-N{r},"")'),
    dict(h="Weighted value", w=12, fmt=CUR0, kind="calc", total="sum", f=lambda r: f'=IF(OR($B{r}="",F{r}=""),"",H{r}*IFERROR(INDEX({arr_p},MATCH(F{r},{arr_st},0)),0))',
         note="Fee x chance of closing at this stage."),
    dict(h="Notes", w=22)],
    deals, tab="DB2777", bars=["Fee"],
    status={"Payment status": [("Overdue", "FEE2E2", "B91C1C"), ("Awaiting", "FEF3C7", "92400E"), ("Paid", "DCFCE7", "166534"), ("Lost", "E5E7EB", "6B7280"), ("Not invoiced", "EDE9FE", "5B21B6")],
            "Stage": [("Paid", "DCFCE7", "166534"), ("Lost", "E5E7EB", "6B7280"), ("Signed", "FCE7F3", "9D174D"), ("Invoiced", "FEF3C7", "92400E")]})

exp = []
for d_, c, t, a in [((1, 12), "Software", "Editing app (year)", 299), ((2, 3), "Equipment", "Ring light", 129), ((3, 20), "Equipment", "Lavalier mics", 179),
                    ((4, 2), "Props & product", "Set props", 86), ((5, 15), "Editing help", "Freelance editor: May", 420), ((6, 15), "Editing help", "Freelance editor: June", 420),
                    ((7, 8), "Travel", "Shoot location trip", 312), ((8, 1), "Software", "Scheduling tool", 180), ((9, 10), "Equipment", "New lens", 649),
                    ((10, 15), "Editing help", "Freelance editor: Oct", 480), ((11, 4), "Agency / manager fee", "Manager commission", 560), ((11, 20), "Props & product", "Holiday set", 140)]:
    exp.append([dt.date(2026, *d_), c, t, a])
k.table("Expenses", "What you spend to create. Keep receipts: most of this is deductible.", [
    dict(h="Date", w=13, fmt=DATE),
    dict(h="Category", w=20, dv=lists["Expense categories"]),
    dict(h="Description", w=28),
    dict(h="Amount", w=12, fmt=CUR, total="sum"),
    dict(h="Brand / deal (optional)", w=20),
    dict(h="Month", w=9, kind="calc", f=lambda r: f'=IF($B{r}="","",TEXT(B{r},"mmm"))')],
    exp, tab="9D174D", bars=["Amount"])

# ---------------------------------------------------------------- Rate calculator
ws = k._sheet("Rate Calculator", "BE185D")
k.header(ws, "Rate Calculator", "A starting price from your real numbers. Yellow cells are yours. Then adjust for usage and exclusivity.", 9, "Rate Calculator")
k.widths(ws, [24, 14, 14, 14, 21, 15, 17, 2.5])
def hdr(r, labels):
    for j, h in enumerate(labels):
        c = ws.cell(r, 2 + j, h); c.font = font(9, True, "FFFFFF"); c.fill = fill(k.P2)
        c.alignment = Alignment(horizontal="left" if j == 0 else "right", indent=1 if j == 0 else 0, vertical="center")
    ws.row_dimensions[r].height = 24
ws.cell(6, 2, "YOUR AUDIENCE").font = font(9, True, P)
hdr(7, ["Platform", "Followers", "Avg views", "Engagement", "CPM ($ per 1k views)", "Base rate", "Per 1k followers"])
aud = [("Instagram", 48000, 14500, 0.042, 70), ("TikTok", 61000, 22000, 0.061, 40), ("YouTube", 18500, 9800, 0.051, 95), ("Newsletter", 9200, 4100, 0.48, 60)]
for i, (pl, fo, vi, en, cpm) in enumerate(aud):
    r = 8 + i
    ws.cell(r, 2, pl).font = font(10, True, P)
    for j, (v, fmt) in enumerate(((fo, NUM), (vi, NUM), (en, PCT), (cpm, CUR0))):
        c = ws.cell(r, 3 + j, v); c.number_format = fmt; c.font = font(10, True, "1A56DB"); c.fill = fill("FFF3C4")
        c.border = Border(bottom=side("F0D98A"))
    b = ws.cell(r, 7, f"=IF(D{r}=\"\",\"\",D{r}/1000*F{r}*(1+MAX(0,E{r}-0.03)*5))"); b.number_format = CUR0; b.font = font(10, True, P); b.fill = fill(k.T1)
    p = ws.cell(r, 8, f"=IFERROR(G{r}/(C{r}/1000),\"\")"); p.number_format = CUR; p.font = font(10, False, "4B5563"); p.fill = fill(k.T1)
    for c in range(2, 9):
        ws.cell(r, c).border = Border(bottom=side("E9ECF1"))
ws.merge_cells("B12:H12")
n = ws.cell(12, 2, "Base rate = avg views ÷ 1,000 × CPM, plus a bonus when engagement is above 3%. It is a starting point, not a rule.")
n.font = font(8, False, "7A828E", True)
ws.cell(14, 2, "PRICE A DEAL").font = font(9, True, P)
hdr(15, ["Deliverable", "Platform", "Quantity", "Usage rights?", "Exclusivity?", "Suggested price", "Ask for (+15%)"])
quotes = [("Reel", "Instagram", 1, "No", "No"), ("Story set", "Instagram", 2, "No", "No"), ("TikTok video", "TikTok", 1, "Yes", "No"),
          ("YouTube integration", "YouTube", 1, "No", "No"), ("Newsletter ad", "Newsletter", 2, "No", "No"), ("Bundle", "Instagram", 3, "Yes", "Yes")]
mult = {"Reel": 1, "Story set": 0.45, "Feed post": 0.7, "TikTok video": 1, "YouTube integration": 1, "YouTube dedicated": 2.2,
        "Newsletter ad": 1, "UGC video": 0.6, "Bundle": 0.85}
dv_d = DataValidation(type="list", formula1=lists["Deliverables"]); dv_p = DataValidation(type="list", formula1=lists["Platforms"])
dv_y = DataValidation(type="list", formula1='"Yes,No"')
for d in (dv_d, dv_p, dv_y):
    ws.add_data_validation(d)
mtxt = "{" + ",".join(f'"{x}"' for x in mult) + "}"; mval = "{" + ",".join(str(v) for v in mult.values()) + "}"
for i, (dl, pl, q, us, ex) in enumerate(quotes):
    r = 16 + i
    for j, v in enumerate((dl, pl, q, us, ex)):
        c = ws.cell(r, 2 + j, v); c.font = font(10, j == 0, "1A56DB"); c.fill = fill("FFF3C4"); c.border = Border(bottom=side("F0D98A"))
        c.alignment = Alignment(horizontal="left" if j < 2 else "center", indent=1 if j < 2 else 0)
    dv_d.add(f"B{r}"); dv_p.add(f"C{r}"); dv_y.add(f"E{r}"); dv_y.add(f"F{r}")
    f_ = (f'=IFERROR(INDEX($G$8:$G$11,MATCH(C{r},$B$8:$B$11,0))*IFERROR(INDEX({mval},MATCH(B{r},{mtxt},0)),1)*D{r}'
          f'*(1+IF(E{r}="Yes",{refs["Usage rights uplift"]},0)+IF(F{r}="Yes",{refs["Exclusivity uplift"]},0)),"")')
    s = ws.cell(r, 7, f_); s.number_format = CUR0; s.font = font(11, True, P); s.fill = fill(k.T1)
    a = ws.cell(r, 8, f'=IFERROR(ROUND(G{r}*1.15/50,0)*50,"")'); a.number_format = CUR0; a.font = font(11, True, "FFFFFF"); a.fill = fill(P)
    ws.row_dimensions[r].height = 22
ws.merge_cells("B23:H24")
n = ws.cell(23, 2, "Quantity multiplies the rate. Bundles get a small discount per piece. Open high: brands almost always negotiate down.")
n.font = font(8, False, "7A828E", True); n.alignment = Alignment(wrap_text=True, vertical="top")
k.preview["Rate Calculator"] = "A1:I24"

fee, plat, stage, paidon, pst, wv = (k.rng("Deals", h) for h in ("Fee", "Platform", "Stage", "Paid on", "Payment status", "Weighted value"))
brand, eamt, edate, ecat = k.rng("Deals", "Brand"), k.rng("Expenses", "Amount"), k.rng("Expenses", "Date"), k.rng("Expenses", "Category")
yr = lambda rd: f'{rd},">="&DATE({YEAR},1,1),{rd},"<"&DATE({YEAR}+1,1,1)'
k.dashboard("Creator Income Dashboard", "Updates as you log deals and expenses. Nothing to type here.",
    [("Paid this year", f"=SUMIFS({fee},{yr(paidon)})", CUR0, "money in your account", False),
     ("Waiting to be paid", f'=SUMIFS({fee},{pst},"Awaiting")+SUMIFS({fee},{pst},"Overdue")', CUR0, "invoiced, not paid yet", True),
     ("Overdue", f'=SUMIFS({fee},{pst},"Overdue")', CUR0, "chase these invoices", False),
     ("Weighted pipeline", f'=SUMIFS({wv},{stage},"<>Paid",{stage},"<>Invoiced",{stage},"<>Content live")', CUR0, "open deals x chance to close", False),
     ("Net profit", f"=SUMIFS({fee},{yr(paidon)})-SUMIFS({eamt},{yr(edate)})", CUR0, "paid minus expenses", False),
     ("Deals won", f'=COUNTIF({stage},"Paid")+COUNTIF({stage},"Invoiced")+COUNTIF({stage},"Content live")+COUNTIF({stage},"Signed")', NUM, "signed or later", False),
     ("Win rate", f'=IFERROR(E11/(E11+COUNTIF({stage},"Lost")),0)', PCT, "won / (won + lost)", False),
     ("Average deal", f'=IFERROR(AVERAGEIFS({fee},{stage},"<>Lost",{stage},"<>Pitched",{stage},"<>Negotiating"),0)', CUR0, "per won deal", False)],
    dict(title="Paid vs expenses by month", year_ref=YEAR, kind="col", fmt=CUR0, series=[
        ("Paid", lambda a, b: f'=SUMIFS({fee},{paidon},">="&{a},{paidon},"<"&{b})'),
        ("Expenses", lambda a, b: f'=SUMIFS({eamt},{edate},">="&{a},{edate},"<"&{b})')]),
    dict(title="Income by platform", label_head="Platform", value_head="Paid",
         labels=[f"=Settings!$E${FIRST + i}" for i in range(6)], fmt=CUR0,
         formula=lambda cell: f"=SUMIFS({fee},{plat},{cell},{yr(paidon)})"),
    ranking=dict(title="Pipeline by stage", headers=["Stage", "Deals", "Value", "Weighted", "Share"],
                 cols=[2, 3, 5, 6, 8],
                 rows=[[f"=Settings!$G${FIRST + i}", f"=COUNTIF({stage},Settings!$G${FIRST + i})",
                        f"=SUMIFS({fee},{stage},Settings!$G${FIRST + i})", f"=SUMIFS({wv},{stage},Settings!$G${FIRST + i})",
                        f"=IFERROR(SUMIFS({fee},{stage},Settings!$G${FIRST + i})/SUM({fee}),0)"] for i in range(7)],
                 fmts=[None, NUM, CUR0, CUR0, PCT], bars=[2]))
print(k.save(sys.argv[1] if len(sys.argv) > 1 else "out/creator.xlsx"))
