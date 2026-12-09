"""Photographer Business Tracker — sessions, deposits & balances, CODB pricing, profit per hour."""
import random, sys, datetime as dt
sys.path.insert(0, __import__("os").path.dirname(__import__("os").path.dirname(__import__("os").path.abspath(__file__))))
from kit2 import *

P, A = "1F1D1B", "D4A373"   # carvão + dourado champanhe
TABS = ["Start Here", "Dashboard", "Sessions", "Expenses", "Pricing", "Settings"]
k = Kit2(P, A, rows=400, tabs=TABS)
k.start("Photography Business Tracker",
        "Every session, deposit and balance in one place, your real profit per hour, and the price you need to charge.",
        [("Set your numbers", "Settings: session types, per-session costs and mileage rate. Pricing: your yearly costs, salary goal and sessions per year."),
         ("Log every booking", "Sessions: date, client, package, deposit, hours shooting and editing. Mark the balance paid when it comes in."),
         ("Price with confidence", "The dashboard shows collected vs owed and profit per hour. Pricing tells you your minimum session price.")],
        ["Status is automatic: Booked, Deposit in, Balance due, Overdue or Paid in full.",
         "Profit per hour counts shooting AND editing time, which is where most photographers undercharge.",
         "Cost of doing business (CODB) = your yearly costs + salary goal + tax, divided by your sessions.",
         "This is a planning tool, not tax advice. Check deductions with your accountant.",
         "Google Sheets: everything works the same. Delete the example rows when you start."],
        "For personal use. Please don't share or resell this file.")
refs, lists = k.settings(
    [("Today (automatic)", "=TODAY()", DATE, "Used to find overdue balances. Leave the formula."),
     ("Tax year", 2026, "0", None),
     ("Mileage rate ($/mile)", 0.70, '"$"0.000', "Check the current IRS rate."),
     ("Per-session cost (gallery, prints, card fees)", 45, CUR0, None),
     ("Balance due (days before session)", 0, "0", "0 = balance due on the session day."),
     ("Monthly revenue goal", 7000, CUR0, None)],
    [("Session types", ["Wedding", "Engagement", "Family", "Newborn", "Portrait", "Branding", "Event", "Mini session"]),
     ("Lead sources", ["Instagram", "Referral", "Google", "Past client", "Website", "Vendor"]),
     ("Expense categories", ["Gear", "Software & gallery", "Insurance", "Marketing", "Education", "Studio rent", "Props", "Second shooter", "Travel", "Other"])])
TODAY, YEAR, MR, PSC, BD = (refs[x] for x in ("Today (automatic)", "Tax year", "Mileage rate ($/mile)",
                                               "Per-session cost (gallery, prints, card fees)", "Balance due (days before session)"))
random.seed(21)
first = ["Emma", "Liam", "Olivia", "Noah", "Ava", "Mason", "Sophia", "Lucas", "Mia", "Ethan", "Grace", "Leo", "Chloe", "Owen", "Ella", "Jack", "Ruby", "Henry"]
last = ["Carter", "Bennett", "Hughes", "Price", "Reyes", "Foster", "Morgan", "Ellis", "Brooks", "Hayes", "Reed", "Wells", "Grant", "Shaw"]
spec = {"Wedding": (3200, 4800, 9, 30, 0.3, 60), "Engagement": (450, 650, 1.5, 4, 0.3, 25), "Family": (380, 550, 1.2, 3, 0.3, 18),
        "Newborn": (520, 750, 3, 5, 0.3, 12), "Portrait": (250, 380, 1, 2, 0.3, 10), "Branding": (650, 1100, 2.5, 5, 0.4, 20),
        "Event": (600, 1200, 4, 6, 0.3, 30), "Mini session": (150, 225, 0.4, 0.8, 1.0, 8)}
w = {"Wedding": 2, "Engagement": 3, "Family": 6, "Newborn": 3, "Portrait": 4, "Branding": 3, "Event": 2, "Mini session": 6}
rows = []
for i in range(64):
    t = random.choices(list(w), weights=list(w.values()))[0]
    lo, hi, sh, ed, dep, mi = spec[t]
    date = dt.date(2026, 1, 10) + dt.timedelta(days=int(i * 365 / 64) + random.randint(-3, 3))
    price = round(random.uniform(lo, hi) / 25) * 25
    deposit = round(price * dep / 25) * 25
    booked = date - dt.timedelta(days=random.randint(20, 160 if t == "Wedding" else 60))
    dep_paid = booked + dt.timedelta(days=random.randint(0, 3))
    bal_paid = None
    if date < dt.date(2026, 12, 9):
        bal_paid = date - dt.timedelta(days=random.randint(0, 7)) if random.random() < 0.93 else None
    if deposit >= price:
        bal_paid = None
    rows.append([date, f"{random.choice(first)} {random.choice(last)}", t, random.choice(lists_src := ["Instagram", "Referral", "Google", "Past client", "Website", "Vendor"]),
                 price, deposit, dep_paid if dep_paid <= dt.date(2026, 12, 9) else None, bal_paid,
                 round(sh * random.uniform(0.9, 1.15), 1), round(ed * random.uniform(0.8, 1.3), 1), round(mi * random.uniform(0.6, 1.6))])
k.table("Sessions", "One row per booking. Gray columns calculate themselves.", [
    dict(h="Session date", w=13, fmt=DATE),
    dict(h="Client", w=16),
    dict(h="Type", w=12, dv=lists["Session types"]),
    dict(h="Lead source", w=11, dv=lists["Lead sources"]),
    dict(h="Package price", w=12, fmt=CUR0, total="sum"),
    dict(h="Deposit", w=10, fmt=CUR0, total="sum"),
    dict(h="Deposit paid on", w=12, fmt=DATE),
    dict(h="Balance paid on", w=12, fmt=DATE),
    dict(h="Shoot hrs", w=8, fmt=NUM1, total="sum"),
    dict(h="Edit hrs", w=8, fmt=NUM1, total="sum"),
    dict(h="Miles", w=7, fmt=NUM, total="sum"),
    dict(h="Collected", w=11, fmt=CUR0, kind="calc", total="sum",
         f=lambda r: f'=IF($B{r}="","",IF(H{r}<>"",G{r},0)+IF(OR(I{r}<>"",G{r}>=F{r}),F{r}-G{r},0))'),
    dict(h="Still owed", w=10, fmt=CUR0, kind="calc", total="sum", f=lambda r: f'=IF($B{r}="","",F{r}-M{r})'),
    dict(h="Status", w=13, kind="calc",
         f=lambda r: f'=IF($B{r}="","",IF(N{r}<=0,"Paid in full",IF(H{r}="","Booked",IF({TODAY}>B{r}-{BD},IF({TODAY}>B{r}+7,"Overdue","Balance due"),"Deposit in"))))'),
    dict(h="Costs", w=9, fmt=CUR0, kind="calc", total="sum", f=lambda r: f'=IF($B{r}="","",{PSC}+L{r}*{MR})'),
    dict(h="Profit", w=10, fmt=CUR0, kind="calc", total="sum", f=lambda r: f'=IF($B{r}="","",F{r}-P{r})'),
    dict(h="$ per hour", w=10, fmt=CUR0, kind="calc", f=lambda r: f'=IF(OR($B{r}="",J{r}+K{r}=0),"",Q{r}/(J{r}+K{r}))',
         note="Profit / (shooting + editing hours)."),
    dict(h="Notes", w=20)],
    [[r[0], r[1], r[2], r[3], r[4], r[5], r[6], r[7], r[8], r[9], r[10]] for r in rows], tab="A16207", bars=["$ per hour"],
    status={"Status": [("Paid in full", "DCFCE7", "166534"), ("Overdue", "FEE2E2", "B91C1C"), ("Balance due", "FEF3C7", "92400E"),
                       ("Deposit in", "F5EBDD", "8A5A1E"), ("Booked", "E5E7EB", "4B5563")]})

exp = []
for m in range(1, 13):
    if m <= 11:
        exp.append([dt.date(2026, m, 3), "Software & gallery", "Editing + gallery subscriptions", 74])
        exp.append([dt.date(2026, m, 12), "Marketing", "Ads + directory listing", random.choice([90, 120, 150])])
for d_, c, t, a in [((1, 20), "Insurance", "Liability + gear insurance", 640), ((2, 14), "Gear", "85mm lens", 1299), ((3, 2), "Education", "Posing workshop", 349),
                    ((4, 18), "Props", "Newborn wraps + backdrops", 215), ((5, 9), "Second shooter", "Wedding: May", 400), ((6, 21), "Second shooter", "Wedding: June", 400),
                    ((7, 7), "Gear", "Backup body", 1650), ((8, 30), "Travel", "Destination shoot", 380), ((9, 12), "Second shooter", "Wedding: Sept", 450),
                    ((10, 4), "Props", "Fall minis set", 160), ((6, 1), "Studio rent", "Shared studio: half year", 1800), ((12, 1), "Studio rent", "Shared studio: half year", 1800)]:
    exp.append([dt.date(2026, *d_), c, t, a])
exp.sort(key=lambda e: e[0])
k.table("Expenses", "Your cost of doing business. These feed the Pricing tab.", [
    dict(h="Date", w=13, fmt=DATE),
    dict(h="Category", w=20, dv=lists["Expense categories"]),
    dict(h="Description", w=30),
    dict(h="Amount", w=12, fmt=CUR, total="sum"),
    dict(h="Month", w=9, kind="calc", f=lambda r: f'=IF($B{r}="","",TEXT(B{r},"mmm"))')],
    exp, tab="78350F", bars=["Amount"])

price, typ, sdate, coll, owed, prof, sst = (k.rng("Sessions", h) for h in ("Package price", "Type", "Session date", "Collected", "Still owed", "Profit", "Status"))
shoot, edit, cost = k.rng("Sessions", "Shoot hrs"), k.rng("Sessions", "Edit hrs"), k.rng("Sessions", "Costs")
eamt, edate = k.rng("Expenses", "Amount"), k.rng("Expenses", "Date")
yr = lambda rd: f'{rd},">="&DATE({YEAR},1,1),{rd},"<"&DATE({YEAR}+1,1,1)'

# ---------------------------------------------------------------- Pricing (CODB)
ws = k._sheet("Pricing", "B45309")
k.header(ws, "Pricing: cost of doing business", "What one session really costs you, and the minimum you should charge. Yellow cells are yours.", 9, "Pricing", nav_cols=[2, 3, 5, 6, 7, 8])
k.widths(ws, [40, 16, 3, 34, 16, 14, 14, 2.5])
def line(r, label, val, fmt, inp=False, bold=False, dark=False, col=2):
    a = ws.cell(r, col, label); b = ws.cell(r, col + 1, val); b.number_format = fmt
    bg = P if dark else ("FFF3C4" if inp else ("FFFFFF" if not bold else k.T1))
    for c in (a, b):
        c.fill = fill(bg); c.border = Border(bottom=side("E9ECF1"))
    a.font = font(10, bold or dark, "FFFFFF" if dark else "23272F"); a.alignment = Alignment(indent=1)
    b.font = font(11 if (bold or dark) else 10, bold or dark or inp, "FFFFFF" if dark else ("1A56DB" if inp else P))
    ws.row_dimensions[r].height = 22
for col, t in ((2, "YOUR YEAR"), (5, "WHAT TO CHARGE")):
    c = ws.cell(7, col, t); c.font = font(9, True, "FFFFFF"); c.fill = fill(k.P2); c.alignment = Alignment(indent=1, vertical="center")
    ws.cell(7, col + 1).fill = fill(k.P2)
ws.row_dimensions[7].height = 24
line(8, "Business expenses this year (from Expenses)", f"=SUMIFS({eamt},{yr(edate)})", CUR0)
line(9, "Expected extra costs for the rest of the year", 0, CUR0, inp=True)
line(10, "Salary you want to pay yourself", 32000, CUR0, inp=True)
line(11, "Tax rate to set aside", 0.25, PCT, inp=True)
line(12, "Sessions you can shoot per year", 72, NUM, inp=True)
line(13, "Average hours per session (shoot + edit)", f"=IFERROR((SUM({shoot})+SUM({edit}))/COUNT({price}),0)", NUM1)
line(14, "Yearly total you need to earn", "=(C8+C9+C10)/(1-C11)", CUR0, bold=True)
line(8, "Cost of doing business per session", "=IFERROR(C14/C12,0)", CUR0, bold=True, col=5)
line(9, "Plus per-session costs", f"={PSC}", CUR0, col=5)
line(10, "Minimum price per session", "=F8+F9", CUR0, dark=True, col=5)
line(11, "Your average package now", f"=IFERROR(AVERAGEIFS({price},{yr(sdate)}),0)", CUR0, col=5)
line(12, "Difference", "=F11-F10", CUR0, bold=True, col=5)
line(13, "Your minimum hourly rate", "=IFERROR(F10/C13,0)", CUR0, col=5)
line(14, "Verdict", '=IF(F12>=0,"Covers costs","Raise prices")', "@", bold=True, col=5)
ws.conditional_formatting.add("F12", FormulaRule(formula=["F12<0"], font=Font(name=F, bold=True, color="B91C1C")))
ws.conditional_formatting.add("F14", FormulaRule(formula=["F12<0"], font=Font(name=F, bold=True, color="B91C1C"), fill=fill("FEE2E2")))
ws.conditional_formatting.add("F14", FormulaRule(formula=["F12>=0"], font=Font(name=F, bold=True, color="166534"), fill=fill("DCFCE7")))
ws.cell(16, 2, "MINIMUM PRICE BY SESSION TYPE").font = font(9, True, P)
for j, h in enumerate(["Session type", "Avg hours", "", "Minimum price", "Your average"]):
    if not h:
        continue
    c = ws.cell(17, 2 + j, h); c.font = font(9, True, "FFFFFF"); c.fill = fill(k.P2)
    c.alignment = Alignment(horizontal="left" if j == 0 else "right", indent=1 if j == 0 else 0, vertical="center")
ws.cell(17, 4).fill = fill(k.P2)
ws.row_dimensions[17].height = 24
for i in range(8):
    r = 18 + i; t = f"Settings!$E${FIRST + i}"
    a = ws.cell(r, 2, f"={t}"); a.font = font(10, True, P); a.alignment = Alignment(indent=1)
    h_ = ws.cell(r, 3, f'=IFERROR((SUMIFS({shoot},{typ},{t})+SUMIFS({edit},{typ},{t}))/COUNTIF({typ},{t}),"")'); h_.number_format = NUM1
    m = ws.cell(r, 5, f'=IFERROR(C{r}*$F$13+{PSC},"")'); m.number_format = CUR0; m.font = font(10, True, P)
    v = ws.cell(r, 6, f'=IFERROR(AVERAGEIFS({price},{typ},{t}),"")'); v.number_format = CUR0
    for c in range(2, 7):
        ws.cell(r, c).border = Border(bottom=side("E9ECF1"))
ws.conditional_formatting.add("F18:F25", FormulaRule(formula=['AND(ISNUMBER(F18),F18<E18)'], font=Font(name=F, bold=True, color="B91C1C"), fill=fill("FEE2E2")))
ws.conditional_formatting.add("F18:F25", FormulaRule(formula=['AND(ISNUMBER(F18),F18>=E18)'], font=Font(name=F, bold=True, color="166534"), fill=fill("DCFCE7")))
ws.merge_cells("B27:F28")
n = ws.cell(27, 2, "Minimum price by type = its average hours x your minimum hourly rate + per-session costs. Red means that type is priced below what it costs you.")
n.font = font(8, False, "7A828E", True); n.alignment = Alignment(wrap_text=True, vertical="top")
k.preview["Pricing"] = "A1:I28"

k.dashboard("Studio Dashboard", "Updates as you log sessions and expenses. Nothing to type here.",
    [("Booked revenue", f"=SUMIFS({price},{yr(sdate)})", CUR0, "all sessions this year", False),
     ("Collected", f"=SUMIFS({coll},{yr(sdate)})", CUR0, "deposits + balances in", True),
     ("Still owed", f'=SUM({owed})', CUR0, "balances not paid yet", False),
     ("Profit per hour", f"=IFERROR((SUM({prof})-SUMIFS({eamt},{yr(edate)}))/(SUM({shoot})+SUM({edit})),0)", CUR0, "after all costs, shoot + edit time", False),
     ("Sessions", f"=COUNTIFS({sdate},\">=\"&DATE({YEAR},1,1),{sdate},\"<\"&DATE({YEAR}+1,1,1))", NUM, "this year", False),
     ("Average package", f"=IFERROR(AVERAGEIFS({price},{yr(sdate)}),0)", CUR0, "per session", False),
     ("Minimum price", "=Pricing!F10", CUR0, "your cost of doing business", False),
     ("Net profit", f"=SUM({prof})-SUMIFS({eamt},{yr(edate)})", CUR0, "sessions minus all expenses", False)],
    dict(title="Revenue vs expenses by month", year_ref=YEAR, kind="col", fmt=CUR0, series=[
        ("Revenue", lambda a, b: f'=SUMIFS({price},{sdate},">="&{a},{sdate},"<"&{b})'),
        ("Expenses", lambda a, b: f'=SUMIFS({eamt},{edate},">="&{a},{edate},"<"&{b})')]),
    dict(title="Revenue by session type", label_head="Type", value_head="Revenue",
         labels=[f"=Settings!$E${FIRST + i}" for i in range(8)], fmt=CUR0,
         formula=lambda cell: f"=SUMIFS({price},{typ},{cell},{yr(sdate)})"),
    ranking=dict(title="Which sessions pay best?", headers=["Type", "Sessions", "Revenue", "Avg price", "$ per hour"],
                 cols=[2, 3, 5, 6, 8],
                 rows=[[f"=Settings!$E${FIRST + i}", f"=COUNTIF({typ},Settings!$E${FIRST + i})",
                        f"=SUMIFS({price},{typ},Settings!$E${FIRST + i})",
                        f"=IFERROR(AVERAGEIFS({price},{typ},Settings!$E${FIRST + i}),0)",
                        f"=IFERROR(SUMIFS({prof},{typ},Settings!$E${FIRST + i})/(SUMIFS({shoot},{typ},Settings!$E${FIRST + i})+SUMIFS({edit},{typ},Settings!$E${FIRST + i})),0)"] for i in range(8)],
                 fmts=[None, NUM, CUR0, CUR0, CUR0], bars=[4]))
print(k.save(sys.argv[1] if len(sys.argv) > 1 else "out/photo.xlsx"))
