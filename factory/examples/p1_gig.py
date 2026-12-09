"""Rideshare & Delivery Driver — True Profit, Mileage & Tax Tracker."""
import random, sys, datetime as dt
sys.path.insert(0, __import__("os").path.dirname(__import__("os").path.dirname(__import__("os").path.abspath(__file__))))
from kit2 import *

P, A = "14213D", "C6F432"   # azul-noite + lima elétrico
TABS = ["Start Here", "Dashboard", "Shifts", "Expenses", "Taxes", "Settings"]
k = Kit2(P, A, rows=600, tabs=TABS)

k.start(
    "Driver Profit & Tax Tracker",
    "Know what you really earn per hour after gas and wear, and how much to put aside for taxes.",
    [("Set your numbers", "Open Settings: tax year, IRS mileage rate, what your car really costs per mile and your tax rates."),
     ("Log every shift", "Shifts tab: date, app, hours, miles and payout. Profit, $/hour and your mileage deduction fill in."),
     ("Check your dashboard", "See true hourly pay, best app, monthly trend and the tax to set aside each quarter.")],
    ["Car cost per mile = gas + maintenance + tires + depreciation. Start with $0.20–0.30 and refine it from your Expenses tab.",
     "Mileage deduction uses the IRS standard rate you enter in Settings. Check the current rate every January.",
     "The Taxes tab compares the standard mileage method with actual vehicle expenses and uses whichever saves you more.",
     "Tax figures are estimates for planning only (self-employment + a flat income tax rate). They are not tax advice.",
     "Google Sheets: everything works the same. Delete the example rows (Shifts and Expenses) when you start."],
    "For personal use. Please don't share or resell this file. Not affiliated with any rideshare or delivery app.")

refs, lists = k.settings(
    [("Tax year", 2026, "0", "Dashboard and quarterly taxes use this year."),
     ("IRS standard mileage rate ($/mile)", 0.70, '"$"0.000', "Update every January from irs.gov."),
     ("My car cost per mile", 0.24, '"$"0.000', "Gas, maintenance, tires and depreciation per mile."),
     ("Income tax rate (estimate)", 0.12, PCT, "Your expected federal + state rate on profit."),
     ("Self-employment tax rate", 0.153, PCT, "15.3% Social Security + Medicare."),
     ("Weekly profit goal", 900, CUR0, None)],
    [("Apps", ["Uber", "Lyft", "DoorDash", "Uber Eats", "Instacart", "Grubhub", "Amazon Flex", "Spark"]),
     ("Expense categories", ["Gas", "Maintenance & repairs", "Insurance", "Car wash", "Lease or loan interest",
                             "Registration & fees", "Phone & data", "Supplies", "Parking & tolls", "Other"]),
     ("Vehicle categories", ["Gas", "Maintenance & repairs", "Insurance", "Car wash", "Lease or loan interest", "Registration & fees"])])
YEAR, RATE, CPM, ITR, SET = refs["Tax year"], refs["IRS standard mileage rate ($/mile)"], refs["My car cost per mile"], refs["Income tax rate (estimate)"], refs["Self-employment tax rate"]

# ---------- amostra
random.seed(11)
apps = ["Uber", "Lyft", "DoorDash", "Uber Eats", "Instacart"]
w = [0.34, 0.16, 0.26, 0.14, 0.10]
per_hr = {"Uber": 27, "Lyft": 24, "DoorDash": 21, "Uber Eats": 20, "Instacart": 23}
per_mile = {"Uber": 1.35, "Lyft": 1.30, "DoorDash": 1.55, "Uber Eats": 1.50, "Instacart": 1.25}
shifts = []
d = dt.date(2026, 1, 3)
while d <= dt.date(2026, 11, 28):
    for _ in range(random.choice([1, 1, 1, 2])):
        app = random.choices(apps, w)[0]
        hrs = round(random.uniform(2.5, 7.5), 1)
        pay = round(hrs * per_hr[app] * random.uniform(0.75, 1.1), 2)
        miles = round(pay / per_mile[app] * random.uniform(0.85, 1.15), 1)
        tips = round(pay * random.uniform(0.08, 0.32), 2) if app != "Uber" else round(pay * random.uniform(0.03, 0.12), 2)
        bonus = random.choice([0, 0, 0, 0, 15, 25, 40])
        tolls = random.choice([0, 0, 0, 0, 0, 3.5, 6.25, 12])
        shifts.append([d, app, hrs, miles, pay, tips, bonus, tolls, None])
    d += dt.timedelta(days=random.choice([1, 1, 2, 2, 3]))
exp = []
d = dt.date(2026, 1, 5)
while d <= dt.date(2026, 11, 28):
    exp.append([d, "Gas", "Fill-up", round(random.uniform(42, 68), 2), 1])
    d += dt.timedelta(days=random.choice([4, 5, 6]))
for m in range(1, 12):
    exp.append([dt.date(2026, m, 12), "Phone & data", "Phone plan", 65, 0.6])
    exp.append([dt.date(2026, m, 2), "Insurance", "Rideshare insurance", 138, 0.75])
    if m % 2:
        exp.append([dt.date(2026, m, 20), "Car wash", "Wash + vacuum", 24, 1])
for m, a, t in ((3, 389.4, "Brakes"), (5, 79.99, "Oil change"), (8, 612.0, "Tires"), (10, 82.5, "Oil change")):
    exp.append([dt.date(2026, m, 14), "Maintenance & repairs", t, a, 1])
exp.append([dt.date(2026, 2, 9), "Supplies", "Phone mount + chargers", 46.9, 1])
exp.append([dt.date(2026, 4, 22), "Registration & fees", "Registration", 168, 0.75])
exp.sort(key=lambda r: r[0])

def blank(r, f):
    return f'=IF($B{r}="","",{f})'

k.table("Shifts", "One row per shift. Type in the white columns; gray columns calculate themselves.", [
    dict(h="Date", w=13, fmt=DATE),
    dict(h="App", w=13, dv=lists["Apps"]),
    dict(h="Hours", w=9, fmt=NUM1, total="sum"),
    dict(h="Miles", w=9, fmt=NUM1, total="sum"),
    dict(h="Payout", w=11, fmt=CUR, total="sum", note="What the app paid for trips/orders, before tips."),
    dict(h="Tips", w=10, fmt=CUR, total="sum"),
    dict(h="Bonuses", w=10, fmt=CUR, total="sum"),
    dict(h="Tolls & parking", w=11, fmt=CUR, total="sum"),
    dict(h="Total earned", w=12, fmt=CUR, kind="calc", total="sum", f=lambda r: blank(r, f"F{r}+G{r}+H{r}")),
    dict(h="Car cost", w=11, fmt=CUR, kind="calc", total="sum", f=lambda r: blank(r, f"E{r}*{CPM}+I{r}"),
         note="Miles × your car cost per mile + tolls & parking."),
    dict(h="True profit", w=12, fmt=CUR, kind="calc", total="sum", f=lambda r: blank(r, f"J{r}-K{r}")),
    dict(h="$ / hour", w=10, fmt=CUR, kind="calc", f=lambda r: f'=IF(OR($B{r}="",D{r}=0),"",L{r}/D{r})'),
    dict(h="$ / mile", w=10, fmt=CUR, kind="calc", f=lambda r: f'=IF(OR($B{r}="",E{r}=0),"",J{r}/E{r})'),
    dict(h="Mileage deduction", w=12, fmt=CUR, kind="calc", total="sum", f=lambda r: blank(r, f"E{r}*{RATE}")),
    dict(h="Notes", w=22)],
    shifts, tab="2E6FF2", bars=["True profit"], index=None)

k.table("Expenses", "Everything you pay to keep driving. Business % = the share used for work.", [
    dict(h="Date", w=13, fmt=DATE),
    dict(h="Category", w=22, dv=lists["Expense categories"]),
    dict(h="Description", w=26),
    dict(h="Amount", w=12, fmt=CUR, total="sum"),
    dict(h="Business %", w=11, fmt='0%', note="100% if only used for driving work."),
    dict(h="Business amount", w=14, fmt=CUR, kind="calc", total="sum", f=lambda r: blank(r, f"E{r}*IF(F{r}=\"\",1,F{r})")),
    dict(h="Type", w=11, kind="calc", f=lambda r: blank(r, f'IF(COUNTIF({lists["Vehicle categories"]},C{r})>0,"Vehicle","Other")'))],
    exp, tab="F2994A", status={"Type": [("Vehicle", "E3ECFF", "1D4ED8"), ("Other", "F3E8FF", "7E22CE")]})

S, E = "Shifts", "Expenses"
earn, miles, hours, profit, ded, tolls, sdate, sapp = (k.rng(S, h) for h in ("Total earned", "Miles", "Hours", "True profit", "Mileage deduction", "Tolls & parking", "Date", "App"))
eamt, etype, edate = k.rng(E, "Business amount"), k.rng(E, "Type"), k.rng(E, "Date")

# ---------- Taxes
ws = k._sheet("Taxes", "EF4444")
k.header(ws, "Taxes", "Estimated quarterly taxes and the deduction method that saves you more. Planning estimates, not tax advice.", 9, "Taxes")
k.widths(ws, [34, 15, 15, 15, 15, 15, 15, 2.5])
def lab(r, c, t, b=False, color="23272F", size=10):
    x = ws.cell(r, c, t); x.font = font(size, b, color); return x
def val(r, c, f, fmt=CUR0, b=False, color="23272F", bg="FFFFFF"):
    x = ws.cell(r, c, f); x.number_format = fmt; x.font = font(10, b, color); x.fill = fill(bg)
    x.border = Border(bottom=side("E9ECF1")); return x
yr = YEAR
inyr = lambda rng_d: f'{rng_d},">="&DATE({yr},1,1),{rng_d},"<"&DATE({yr}+1,1,1)'
lab(7, 2, "WHICH METHOD SAVES YOU MORE?", True, P, 9)
rows = [
    ("Income this year", f"=SUMIFS({earn},{inyr(sdate)})"),
    ("Standard method: miles × IRS rate", f"=SUMIFS({ded},{inyr(sdate)})"),
    ("Actual method: vehicle expenses", f'=SUMIFS({eamt},{etype},"Vehicle",{inyr(edate)})'),
    ("Tolls & parking (both methods)", f"=SUMIFS({tolls},{inyr(sdate)})"),
    ("Other business expenses (both methods)", f'=SUMIFS({eamt},{etype},"Other",{inyr(edate)})'),
]
for i, (t, f) in enumerate(rows):
    lab(8 + i, 2, t).border = Border(bottom=side("E9ECF1")); val(8 + i, 3, f)
lab(13, 2, "Best method for you", True, P); val(13, 3, '=IF(C9>=C10,"Standard mileage","Actual expenses")', "@", True, P, k.T1)
lab(14, 2, "Total deductions", True); val(14, 3, "=MAX(C9,C10)+C11+C12", CUR0, True)
lab(15, 2, "Extra saved vs the other method"); val(15, 3, "=ABS(C9-C10)")
lab(16, 2, "Taxable profit (estimate)", True, P); val(16, 3, "=MAX(0,C8-C14)", CUR0, True, P, k.T1)
lab(17, 2, "Self-employment tax"); val(17, 3, f"=C16*0.9235*{SET}")
lab(18, 2, "Income tax (estimate)"); val(18, 3, f"=C16*{ITR}")
lab(19, 2, "Total to set aside this year", True, "FFFFFF"); ws.cell(19, 2).fill = fill(P)
val(19, 3, "=C17+C18", CUR0, True, "FFFFFF", P)
lab(21, 2, "QUARTERLY ESTIMATES (IRS PERIODS)", True, P, 9)
heads = ["Period", "Due date", "Income", "Deductions", "Profit", "Tax to set aside", "Paid", "Still to set aside"]
for j, h in enumerate(heads):
    c = ws.cell(22, 2 + j if j < 7 else 9, h) if False else ws.cell(22, 2 + j, h)
    c.font = font(9, True, "FFFFFF"); c.fill = fill(k.P2); c.alignment = Alignment(wrap_text=True, vertical="center")
ws.column_dimensions["I"].width = 15
ws.row_dimensions[22].height = 30
periods = [("Q1  Jan – Mar", 1, 1, 4, 1, (4, 15)), ("Q2  Apr – May", 4, 1, 6, 1, (6, 15)),
           ("Q3  Jun – Aug", 6, 1, 9, 1, (9, 15)), ("Q4  Sep – Dec", 9, 1, 13, 1, (1, 15))]
for i, (name, m1, d1, m2, d2, due) in enumerate(periods):
    r = 23 + i
    a = f"DATE({yr},{m1},{d1})"
    b = f"DATE({yr},{m2},{d2})" if m2 <= 12 else f"DATE({yr}+1,1,1)"
    crit = lambda rd: f'{rd},">="&{a},{rd},"<"&{b}'
    lab(r, 2, name, True)
    val(r, 3, f"=DATE({yr}{'+1' if i == 3 else ''},{due[0]},{due[1]})", DATE)
    val(r, 4, f"=SUMIFS({earn},{crit(sdate)})")
    std = f"SUMIFS({ded},{crit(sdate)})"
    act = f'SUMIFS({eamt},{etype},"Vehicle",{crit(edate)})'
    oth = f'SUMIFS({tolls},{crit(sdate)})+SUMIFS({eamt},{etype},"Other",{crit(edate)})'
    val(r, 5, f'=IF($C$13="Standard mileage",{std},{act})+{oth}')
    val(r, 6, f"=MAX(0,D{r}-E{r})")
    val(r, 7, f"=F{r}*(0.9235*{SET}+{ITR})", CUR0, True, P)
    p = ws.cell(r, 8); p.fill = fill("FFFFFF"); p.number_format = CUR0; p.border = Border(bottom=side("E9ECF1"))
    val(r, 9, f"=MAX(0,G{r}-H{r})", CUR0, True, "B91C1C")
for c in range(2, 10):
    ws.cell(27, c).fill = fill(k.T1); ws.cell(27, c).border = Border(top=side(k.P2, "medium"))
lab(27, 2, "Year", True, P)
for c in (4, 5, 6, 7, 8, 9):
    Lc = L(c); val(27, c, f"=SUM({Lc}23:{Lc}26)", CUR0, True, P, k.T1)
ws.merge_cells("B29:I30")
n = ws.cell(29, 2, "Type what you actually paid each quarter in the white 'Paid' cells. Self-employment tax = profit × 92.35% × 15.3%. "
                   "Income tax uses your flat estimate from Settings. Real tax depends on your full return: confirm with a tax professional.")
n.font = font(9, False, "7A828E", True); n.alignment = Alignment(wrap_text=True, vertical="top")
ws.freeze_panes = "A7"
k.preview["Taxes"] = "A1:J30"

# ---------- Dashboard
app_cells = [f"=Settings!$E${FIRST + i}" for i in range(5)]
k.dashboard(
    "Driver Dashboard", "Live summary of every shift. Nothing to type here.",
    [("Total earned", f"=SUM({earn})", CUR0, "payouts + tips + bonuses", False),
     ("True profit", f"=SUM({profit})", CUR0, "after gas & wear on your car", True),
     ("True $ per hour", f"=IFERROR(SUM({profit})/SUM({hours}),0)", CUR, "what driving really pays you", False),
     ("Tax to set aside", "=Taxes!C19", CUR0, "self-employment + income tax", False),
     ("Hours driven", f"=SUM({hours})", NUM, "online time logged", False),
     ("Miles driven", f"=SUM({miles})", NUM, "business miles", False),
     ("Mileage deduction", f"=SUM({ded})", CUR0, "miles × IRS rate", False),
     ("Earned per mile", f"=IFERROR(SUM({earn})/SUM({miles}),0)", CUR, "target: above $1.50", False)],
    dict(title="Earnings vs true profit by month", year_ref=YEAR, kind="col", fmt=CUR0, series=[
        ("Earned", lambda a, b: f'=SUMIFS({earn},{sdate},">="&{a},{sdate},"<"&{b})'),
        ("True profit", lambda a, b: f'=SUMIFS({profit},{sdate},">="&{a},{sdate},"<"&{b})')]),
    dict(title="Where your money comes from", label_head="App", value_head="Earned",
         labels=[f"=Settings!$E${FIRST + i}" for i in range(8)], fmt=CUR0,
         formula=lambda cell: f"=SUMIFS({earn},{sapp},{cell})"),
    ranking=dict(title="Which app pays best?", headers=["App", "Earned", "Hours", "Profit / hour", "Earned / mile"],
                 cols=[2, 3, 5, 6, 8],
                 rows=[[f"=Settings!$E${FIRST + i}",
                        f"=SUMIFS({earn},{sapp},Settings!$E${FIRST + i})",
                        f"=SUMIFS({hours},{sapp},Settings!$E${FIRST + i})",
                        f"=IFERROR(SUMIFS({profit},{sapp},Settings!$E${FIRST + i})/SUMIFS({hours},{sapp},Settings!$E${FIRST + i}),0)",
                        f"=IFERROR(SUMIFS({earn},{sapp},Settings!$E${FIRST + i})/SUMIFS({miles},{sapp},Settings!$E${FIRST + i}),0)"] for i in range(8)],
                 fmts=[None, CUR0, NUM1, CUR, CUR], bars=[3]))
print(k.save(sys.argv[1] if len(sys.argv) > 1 else "/home/claude/lote2/out/gig.xlsx"))
