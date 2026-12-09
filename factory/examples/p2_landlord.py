"""Landlord Rental Property Manager — rent roll, payments, expenses, Schedule E."""
import random, sys, datetime as dt
sys.path.insert(0, __import__("os").path.dirname(__import__("os").path.dirname(__import__("os").path.abspath(__file__))))
from kit2 import *

P, A = "12372E", "FF8A5C"   # verde-esmeralda escuro + coral
TABS = ["Start Here", "Dashboard", "Rent Roll", "Payments", "Expenses", "Schedule E", "Settings"]
k = Kit2(P, A, rows=500, tabs=TABS)
k.start("Rental Property Manager",
        "Every unit, every payment and every expense in one place, with your Schedule E totals ready at tax time.",
        [("Add your properties", "Settings: property names, the month you are checking, late fee and year. Then list each unit in Rent Roll."),
         ("Log money in and out", "Payments: every rent, late fee and deposit. Expenses: every bill, by Schedule E category."),
         ("Read the dashboard", "Collected, outstanding, occupancy, net cash flow per property and leases ending soon.")],
        ["Rent Roll shows the status of the month you pick in Settings: Paid, Partial, Unpaid or Vacant.",
         "Leases ending in 60 days or less are flagged so you can start renewals early.",
         "Schedule E categories follow the IRS form lines. Totals are per property and per year.",
         "This is an organisation tool, not tax or legal advice. Confirm with your tax professional.",
         "Google Sheets: everything works the same. Delete the example rows when you start."],
        "For personal use. Please don't share or resell this file.")
props = ["Maple Duplex", "Oak St House", "Pine Apartments"]
refs, lists = k.settings(
    [("Tax year", 2026, "0", None),
     ("Month to check (any date in it)", dt.date(2026, 11, 1), DATE, "Rent Roll status and 'outstanding' use this month."),
     ("Late fee (flat)", 75, CUR0, "Used in your notes and reminders."),
     ("Grace period (days)", 5, "0", None),
     ("Lease alert (days before end)", 60, "0", None)],
    [("Properties", props + ["Property 4"]),
     ("Payment types", ["Rent", "Late fee", "Deposit", "Pet fee", "Other"]),
     ("Schedule E categories", ["Advertising", "Auto & travel", "Cleaning & maintenance", "Commissions", "Insurance",
                                "Legal & professional fees", "Management fees", "Mortgage interest", "Repairs", "Supplies",
                                "Taxes", "Utilities", "HOA fees", "Other"]),
     ("Methods", ["Bank transfer", "Zelle", "Check", "Cash", "Portal"])])
YEAR, MONTH = refs["Tax year"], refs["Month to check (any date in it)"]
ALERT = refs["Lease alert (days before end)"]
MS = f"DATE(YEAR({MONTH}),MONTH({MONTH}),1)"
ME = f"EDATE({MS},1)"

units = [("Maple Duplex", "Maple A", "J. Rivera", 1450, 1, dt.date(2025, 8, 1), dt.date(2026, 7, 31), 1450),
         ("Maple Duplex", "Maple B", "T. Nguyen", 1395, 1, dt.date(2026, 3, 1), dt.date(2027, 2, 28), 1395),
         ("Oak St House", "Oak House", "The Parkers", 2150, 1, dt.date(2025, 6, 1), dt.date(2026, 12, 31), 2150),
         ("Pine Apartments", "Pine 1", "M. Okafor", 1180, 1, dt.date(2026, 1, 1), dt.date(2026, 12, 31), 1180),
         ("Pine Apartments", "Pine 2", "", 1150, 1, None, None, None),
         ("Pine Apartments", "Pine 3", "A. Silva", 1225, 5, dt.date(2025, 10, 1), dt.date(2027, 9, 30), 1225)]
# Maple A renewed: show an updated lease end
units[0] = ("Maple Duplex", "Maple A", "J. Rivera", 1495, 1, dt.date(2026, 8, 1), dt.date(2027, 1, 31), 1450)
RR = "Rent Roll"
k.table(RR, "One row per unit. Status is for the month you pick in Settings.", [
    dict(h="Property", w=17, dv=lists["Properties"]),
    dict(h="Unit", w=11),
    dict(h="Tenant", w=15),
    dict(h="Monthly rent", w=12, fmt=CUR0, total="sum"),
    dict(h="Due day", w=8, fmt="0"),
    dict(h="Lease start", w=12, fmt=DATE),
    dict(h="Lease end", w=12, fmt=DATE),
    dict(h="Deposit held", w=12, fmt=CUR0, total="sum"),
    dict(h="Paid this month", w=13, fmt=CUR0, kind="calc", total="sum",
         f=lambda r: f'=IF($C{r}="","",SUMIFS(Payments!$F${FIRST}:$F${k.LAST},Payments!$C${FIRST}:$C${k.LAST},$C{r},Payments!$D${FIRST}:$D${k.LAST},"Rent",Payments!$B${FIRST}:$B${k.LAST},">="&{MS},Payments!$B${FIRST}:$B${k.LAST},"<"&{ME}))'),
    dict(h="Still due", w=11, fmt=CUR0, kind="calc", total="sum", f=lambda r: f'=IF(OR($C{r}="",$D{r}=""),"",MAX(0,E{r}-J{r}))'),
    dict(h="Status", w=10, kind="calc", f=lambda r: f'=IF($C{r}="","",IF($D{r}="","Vacant",IF(J{r}>=E{r},"Paid",IF(J{r}>0,"Partial","Unpaid"))))'),
    dict(h="Days left on lease", w=11, fmt="0", kind="calc", f=lambda r: f'=IF(OR($C{r}="",H{r}=""),"",H{r}-{MS})'),
    dict(h="Lease alert", w=12, kind="calc", f=lambda r: f'=IF(OR($C{r}="",H{r}=""),"",IF(M{r}<0,"Expired",IF(M{r}<={ALERT},"Renew soon","OK")))'),
    dict(h="Contact / notes", w=22)],
    [[u[0], u[1], u[2], u[3], u[4], u[5], u[6], u[7]] for u in units], tab="2F855A",
    status={"Status": [("Paid", "DCFCE7", "166534"), ("Partial", "FEF3C7", "92400E"), ("Unpaid", "FEE2E2", "B91C1C"), ("Vacant", "E5E7EB", "4B5563")],
            "Lease alert": [("Renew soon", "FFEDD5", "C2410C"), ("Expired", "FEE2E2", "B91C1C"), ("OK", "ECFDF5", "047857")]},
    preview_rows=14)

random.seed(5)
pay = []
for m in range(1, 12):
    for u in units:
        prop, unit, ten, rent, due, ls, le, dep = u
        if not ten or (unit == "Maple B" and m < 3):
            continue
        if unit == "Pine 1" and m == 11:
            pay.append([dt.date(2026, m, 6), unit, "Rent", 600, "Zelle"]); continue
        if unit == "Oak House" and m == 11:
            continue
        late = random.random() < 0.12
        day = due + (random.randint(6, 12) if late else random.randint(-3, 2))
        day = max(1, min(28, day))
        r = rent if not (unit == "Maple A" and m < 8) else 1450
        pay.append([dt.date(2026, m, day), unit, "Rent", r, random.choice(["Bank transfer", "Zelle", "Portal", "Check"])])
        if late:
            pay.append([dt.date(2026, m, day), unit, "Late fee", 75, "Zelle"])
pay.append([dt.date(2026, 2, 24), "Maple B", "Deposit", 1395, "Bank transfer"])
pay.sort(key=lambda x: x[0])
k.table("Payments", "Every dollar in: rent, late fees, deposits. Pick the unit; the property fills in.", [
    dict(h="Date", w=13, fmt=DATE),
    dict(h="Unit", w=12, dv=f"'{RR}'!$C${FIRST}:$C${k.LAST}"),
    dict(h="Type", w=11, dv=lists["Payment types"]),
    dict(h="Amount", w=12, fmt=CUR, total="sum"),
    dict(h="Method", w=14, dv=lists["Methods"]),
    dict(h="Property", w=17, kind="calc", f=lambda r: f'=IF($B{r}="","",IFERROR(INDEX(\'{RR}\'!$B${FIRST}:$B${k.LAST},MATCH(C{r},\'{RR}\'!$C${FIRST}:$C${k.LAST},0)),""))'),
    dict(h="Counts as income", w=13, fmt=CUR, kind="calc", total="sum", f=lambda r: f'=IF($B{r}="","",IF(D{r}="Deposit",0,E{r}))',
         note="Deposits are held, not income."),
    dict(h="Notes", w=22)],
    [[p[0], p[1], p[2], p[3], p[4]] for p in pay], tab="D97706",
    status={"Type": [("Late fee", "FFEDD5", "C2410C"), ("Deposit", "E0E7FF", "3730A3")]})
# fix the Paid-this-month formula: Payments columns are B Date, C Unit, D Type, E Amount
for r in range(FIRST, k.LAST + 1):
    k.wb[RR].cell(r, 10).value = f'=IF($C{r}="","",SUMIFS(Payments!$E${FIRST}:$E${k.LAST},Payments!$C${FIRST}:$C${k.LAST},$C{r},Payments!$D${FIRST}:$D${k.LAST},"Rent",Payments!$B${FIRST}:$B${k.LAST},">="&{MS},Payments!$B${FIRST}:$B${k.LAST},"<"&{ME}))'

exp = []
mort = {"Maple Duplex": 640, "Oak St House": 720, "Pine Apartments": 980}
for m in range(1, 12):
    for p, v in mort.items():
        exp.append([dt.date(2026, m, 1), p, "Mortgage interest", "Bank", round(v * (1 - m * 0.003), 2)])
    exp.append([dt.date(2026, m, 10), "Pine Apartments", "Utilities", "City water", round(random.uniform(180, 260), 2)])
    exp.append([dt.date(2026, m, 15), "Pine Apartments", "Cleaning & maintenance", "Common areas", 140])
    exp.append([dt.date(2026, m, 20), "Maple Duplex", "Utilities", "Trash + water", round(random.uniform(90, 130), 2)])
for d_, p, c, v, a in [((3, 4), "Oak St House", "Repairs", "Plumber", 485), ((5, 18), "Maple Duplex", "Repairs", "Roof patch", 1240),
                       ((6, 2), "Pine Apartments", "Insurance", "Annual policy", 2640), ((6, 2), "Maple Duplex", "Insurance", "Annual policy", 1580),
                       ((6, 2), "Oak St House", "Insurance", "Annual policy", 1310), ((4, 10), "Oak St House", "Taxes", "Property tax H1", 2280),
                       ((10, 10), "Oak St House", "Taxes", "Property tax H2", 2280), ((4, 12), "Pine Apartments", "Taxes", "Property tax H1", 3410),
                       ((10, 12), "Pine Apartments", "Taxes", "Property tax H2", 3410), ((4, 14), "Maple Duplex", "Taxes", "Property tax", 3960),
                       ((2, 8), "Maple Duplex", "Advertising", "Listing for Maple B", 89), ((9, 22), "Pine Apartments", "Repairs", "Water heater", 1325),
                       ((7, 3), "Pine Apartments", "Legal & professional fees", "Lease review", 350), ((11, 5), "Pine Apartments", "Advertising", "Listing for Pine 2", 129),
                       ((8, 16), "Oak St House", "Supplies", "Smoke detectors", 96)]:
    exp.append([dt.date(2026, *d_), p, c, v, a])
exp.sort(key=lambda x: x[0])
k.table("Expenses", "Every bill, by property and Schedule E category.", [
    dict(h="Date", w=13, fmt=DATE),
    dict(h="Property", w=17, dv=lists["Properties"]),
    dict(h="Category", w=24, dv=lists["Schedule E categories"]),
    dict(h="Paid to / description", w=24),
    dict(h="Amount", w=12, fmt=CUR, total="sum"),
    dict(h="Receipt saved?", w=11, dv='"Yes,No"'),
    dict(h="Month", w=9, kind="calc", f=lambda r: f'=IF($B{r}="","",TEXT(B{r},"mmm"))')],
    [e + ["Yes"] for e in exp], tab="B45309", bars=["Amount"])

pinc, pprop, pdate = k.rng("Payments", "Counts as income"), k.rng("Payments", "Property"), k.rng("Payments", "Date")
eamt, eprop, ecat, edate = k.rng("Expenses", "Amount"), k.rng("Expenses", "Property"), k.rng("Expenses", "Category"), k.rng("Expenses", "Date")
yr = lambda rd: f'{rd},">="&DATE({YEAR},1,1),{rd},"<"&DATE({YEAR}+1,1,1)'

# ---------- Schedule E
ws = k._sheet("Schedule E", "7C3AED")
k.header(ws, "Schedule E summary", "Yearly totals per property, by IRS Schedule E line. Hand this to your tax preparer.", 9, "Schedule E")
k.widths(ws, [30, 16, 16, 16, 16, 16, 14, 2.5])
heads = ["Line", "=Settings!$E$8", "=Settings!$E$9", "=Settings!$E$10", "=Settings!$E$11", "All properties"]
for j, h in enumerate(heads):
    c = ws.cell(HDR, 2 + j, h); c.font = font(9, True, "FFFFFF"); c.fill = fill(k.P2)
    c.alignment = Alignment(horizontal="left" if j == 0 else "right", indent=1 if j == 0 else 0, vertical="center")
ws.row_dimensions[HDR].height = 26
def row(r, label, fn, bold=False, bg="FFFFFF", color="23272F"):
    c = ws.cell(r, 2, label); c.font = font(10, bold, color); c.fill = fill(bg); c.alignment = Alignment(indent=1)
    c.border = Border(bottom=side("E9ECF1"))
    for j in range(4):
        v = ws.cell(r, 3 + j, fn(f"{L(3 + j)}${HDR}")); v.number_format = CUR0; v.font = font(10, bold, color); v.fill = fill(bg)
        v.border = Border(bottom=side("E9ECF1"))
    t = ws.cell(r, 7, f"=SUM(C{r}:F{r})"); t.number_format = CUR0; t.font = font(10, True, color); t.fill = fill(k.T1 if bg == "FFFFFF" else bg)
    t.border = Border(bottom=side("E9ECF1"))
row(FIRST, "Rents received (line 3)", lambda h: f"=SUMIFS({pinc},{pprop},{h},{yr(pdate)})", True, k.T1, P)
cats = ["Advertising", "Auto & travel", "Cleaning & maintenance", "Commissions", "Insurance", "Legal & professional fees",
        "Management fees", "Mortgage interest", "Repairs", "Supplies", "Taxes", "Utilities", "HOA fees", "Other"]
for i, cat in enumerate(cats):
    rr = FIRST + 1 + i
    cell = f"Settings!$I${FIRST + i}"
    row(rr, f"={cell}", lambda h, cell=cell: f"=SUMIFS({eamt},{eprop},{h},{ecat},{cell},{yr(edate)})")
te = FIRST + 1 + len(cats)
row(te, "Total expenses", lambda h: f"=SUM({h[0]}{FIRST + 1}:{h[0]}{te - 1})", True, k.T1, P)
row(te + 1, "Net income before depreciation", lambda h: f"={h[0]}{FIRST}-{h[0]}{te}", True, P, "FFFFFF")
ws.merge_cells(start_row=te + 3, start_column=2, end_row=te + 4, end_column=7)
n = ws.cell(te + 3, 2, "Depreciation is not included: ask your tax preparer. Deposits are excluded from rents. Totals use the tax year in Settings.")
n.font = font(9, False, "7A828E", True); n.alignment = Alignment(wrap_text=True, vertical="top")
ws.freeze_panes = ws.cell(FIRST, 3)
k.preview["Schedule E"] = f"A1:I{te + 4}"

rst, rrent, rdue, rdep, rlease = (k.rng(RR, h) for h in ("Status", "Monthly rent", "Still due", "Deposit held", "Lease alert"))
runit = k.rng(RR, "Unit")
k.dashboard("Portfolio Dashboard", "Updates as you log payments and expenses. Nothing to type here.",
    [("Rent collected", f"=SUMIFS({pinc},{yr(pdate)})", CUR0, "this tax year, excl. deposits", False),
     ("Net cash flow", f"='Schedule E'!G{te + 1}", CUR0, "income minus all expenses", True),
     ("Outstanding", f"=SUM({rdue})", CUR0, "still due for the month checked", False),
     ("Occupancy", f'=IFERROR(1-COUNTIF({rst},"Vacant")/COUNTA({runit}),0)', PCT, "occupied units / all units", False),
     ("Expenses", f"=SUMIFS({eamt},{yr(edate)})", CUR0, "this tax year", False),
     ("Units", f"=COUNTA({runit})", NUM, "across all properties", False),
     ("Deposits held", f"=SUM({rdep})", CUR0, "owed back at move-out", False),
     ("Leases to renew", f'=COUNTIF({rlease},"Renew soon")+COUNTIF({rlease},"Expired")', NUM, "ending soon or expired", False)],
    dict(title="Income vs expenses by month", year_ref=YEAR, kind="col", fmt=CUR0, series=[
        ("Income", lambda a, b: f'=SUMIFS({pinc},{pdate},">="&{a},{pdate},"<"&{b})'),
        ("Expenses", lambda a, b: f'=SUMIFS({eamt},{edate},">="&{a},{edate},"<"&{b})')]),
    dict(title="Where the money goes", label_head="Category", value_head="Spent",
         labels=[f"=Settings!$I${FIRST + i}" for i in range(14)], fmt=CUR0,
         formula=lambda cell: f"=SUMIFS({eamt},{ecat},{cell},{yr(edate)})"),
    ranking=dict(title="Performance by property", headers=["Property", "Income", "Expenses", "Net", "Margin"],
                 cols=[2, 3, 5, 6, 8],
                 rows=[[f"=Settings!$E${FIRST + i}",
                        f"='Schedule E'!{L(3 + i)}{FIRST}",
                        f"='Schedule E'!{L(3 + i)}{te}",
                        f"='Schedule E'!{L(3 + i)}{te + 1}",
                        f"=IFERROR('Schedule E'!{L(3 + i)}{te + 1}/'Schedule E'!{L(3 + i)}{FIRST},0)"] for i in range(4)],
                 fmts=[None, CUR0, CUR0, CUR0, PCT], bars=[3]))
print(k.save(sys.argv[1] if len(sys.argv) > 1 else "out/landlord.xlsx"))
