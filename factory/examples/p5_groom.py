"""Dog Grooming Business Manager — appointments, price by size & coat, rebook reminders, vaccine expiry."""
import random, sys, datetime as dt
sys.path.insert(0, __import__("os").path.dirname(__import__("os").path.dirname(__import__("os").path.abspath(__file__))))
from kit2 import *

P, A = "0E3B47", "FF8C61"   # teal profundo + coral
TABS = ["Start Here", "Dashboard", "Appointments", "Clients & Pets", "Price List", "Expenses", "Settings"]
k = Kit2(P, A, rows=600, tabs=TABS)
k.start("Dog Grooming Business Manager",
        "Appointments, prices by size and coat, who is due to rebook, and whose vaccines are about to expire.",
        [("Set your prices", "Price List: your full-groom price and minutes for each size and coat. Services get a multiplier (bath = 65%, etc.)."),
         ("Add clients & pets", "Clients & Pets: owner, pet, breed, size, coat, rabies expiry and how often they should come back."),
         ("Book & track", "Appointments: pick the pet and the service. Price, time and $/hour fill in. The dashboard shows the rest.")],
        ["Price and minutes come from your Price List, so changing a price updates every new appointment.",
         "Rebook status: Due soon, Overdue or Booked, from each pet's last visit and rebook interval.",
         "Vaccine status flags rabies certificates that are expired or expire within 30 days.",
         "Only appointments marked Done count as revenue. No-shows are tracked for your no-show rate.",
         "Google Sheets: everything works the same. Delete the example rows when you start."],
        "For personal use. Please don't share or resell this file.")
SIZES = ["Small", "Medium", "Large", "X-Large"]
COATS = ["Short", "Medium", "Long / double", "Curly / doodle"]
SERV = [("Full groom", 1.0), ("Bath & tidy", 0.65), ("Puppy intro", 0.5), ("De-shed treatment", 0.85), ("Hand strip", 1.4), ("Nails & ears only", 0.25)]
refs, lists = k.settings(
    [("Today (automatic)", "=TODAY()", DATE, "Used for rebook and vaccine alerts. Leave the formula."),
     ("Tax year", 2026, "0", None),
     ("Vaccine warning (days)", 30, "0", None),
     ("Rebook warning (days)", 7, "0", None),
     ("Monthly revenue goal", 6500, CUR0, None)],
    [("Sizes", SIZES), ("Coats", COATS), ("Services", [s for s, _ in SERV]),
     ("Appointment status", ["Booked", "Done", "No-show", "Cancelled"]),
     ("Expense categories", ["Shampoo & products", "Tools & blades", "Rent", "Utilities", "Insurance", "Marketing", "Software", "Laundry", "Other"])])
TODAY, YEAR, VW, RW = (refs[x] for x in ("Today (automatic)", "Tax year", "Vaccine warning (days)", "Rebook warning (days)"))

# ---------------------------------------------------------------- Price list (built first so formulas can point at it)
ws = k._sheet("Price List", "C2410C")
k.header(ws, "Price List", "Your prices and times by size and coat. Every appointment reads from here.", 9, "Price List")
k.widths(ws, [22, 16, 16, 16, 16, 14, 14, 2.5])
grid = [[55, 65, 75, 80], [65, 75, 90, 100], [80, 90, 110, 125], [95, 110, 135, 150]]
mins = [[60, 70, 80, 90], [70, 80, 95, 110], [85, 95, 115, 130], [100, 115, 140, 160]]
def table_grid(top, title, data, fmt):
    ws.cell(top - 1, 2, title).font = font(9, True, P)
    c = ws.cell(top, 2, "Size / coat"); c.font = font(9, True, "FFFFFF"); c.fill = fill(k.P2); c.alignment = Alignment(indent=1, vertical="center")
    for j in range(4):
        h = ws.cell(top, 3 + j, f"=Settings!$G${FIRST + j}"); h.font = font(9, True, "FFFFFF"); h.fill = fill(k.P2)
        h.alignment = Alignment(horizontal="center", vertical="center")
    ws.row_dimensions[top].height = 24
    for i in range(4):
        r = top + 1 + i
        s = ws.cell(r, 2, f"=Settings!$E${FIRST + i}"); s.font = font(10, True, P); s.alignment = Alignment(indent=1)
        s.border = Border(bottom=side("E9ECF1"))
        for j in range(4):
            v = ws.cell(r, 3 + j, data[i][j]); v.number_format = fmt; v.font = font(11, True, "1A56DB"); v.fill = fill("FFF3C4")
            v.alignment = Alignment(horizontal="center"); v.border = Border(bottom=side("F0D98A"), right=side("F7E7AE"))
        ws.row_dimensions[r].height = 22
table_grid(8, "FULL GROOM PRICE", grid, CUR0)
table_grid(15, "MINUTES ON THE TABLE", mins, '0" min"')
ws.cell(21, 2, "SERVICES").font = font(9, True, P)
for j, h in enumerate(["Service", "% of full groom", "Small, short", "X-Large, doodle"]):
    c = ws.cell(22, 2 + j, h); c.font = font(9, True, "FFFFFF"); c.fill = fill(k.P2)
    c.alignment = Alignment(horizontal="left" if j == 0 else "center", indent=1 if j == 0 else 0, vertical="center")
ws.row_dimensions[22].height = 24
for i, (s_, m) in enumerate(SERV):
    r = 23 + i
    a = ws.cell(r, 2, f"=Settings!$I${FIRST + i}"); a.font = font(10, True, P); a.alignment = Alignment(indent=1)
    b = ws.cell(r, 3, m); b.number_format = "0%"; b.font = font(11, True, "1A56DB"); b.fill = fill("FFF3C4"); b.alignment = Alignment(horizontal="center")
    c1 = ws.cell(r, 4, f"=ROUND($C$9*C{r},0)"); c1.number_format = CUR0; c1.alignment = Alignment(horizontal="center")
    c2 = ws.cell(r, 5, f"=ROUND($F$12*C{r},0)"); c2.number_format = CUR0; c2.alignment = Alignment(horizontal="center")
    for c in range(2, 6):
        ws.cell(r, c).border = Border(bottom=side("E9ECF1"))
ws.merge_cells("B30:F31")
n = ws.cell(30, 2, "Price = full groom price for the pet's size and coat x the service %. Add-ons (teeth, bows, matting fee) go in Appointments.")
n.font = font(8, False, "7A828E", True); n.alignment = Alignment(wrap_text=True, vertical="top")
k.preview["Price List"] = "A1:I31"
PG, MG, SV, SM = "'Price List'!$C$9:$F$12", "'Price List'!$C$16:$F$19", "'Price List'!$B$23:$B$28", "'Price List'!$C$23:$C$28"
SZ, CT = "'Price List'!$B$9:$B$12", "'Price List'!$C$8:$F$8"

random.seed(33)
owners = ["Carter", "Bennett", "Hughes", "Price", "Reyes", "Foster", "Morgan", "Ellis", "Brooks", "Hayes", "Reed", "Wells", "Grant", "Shaw",
          "Patel", "Kim", "Lopez", "Walsh", "Novak", "Diaz", "Quinn", "Burke", "Silva", "Ward", "Cole", "Fox", "Lane", "Moss", "Hart", "Webb",
          "Stone", "Rowe", "Park", "Sloan", "Vega", "Adler", "Baker", "Cruz", "Dunn", "Erikson", "Flynn", "Gale", "Holt", "Ivers", "Jordan", "Keane", "Lowe", "Mercer", "Nash", "Ortiz", "Pike", "Ramos", "Soto", "Tate", "Underwood", "Vance", "Wolfe", "York", "Zane", "Abbott", "Blake", "Chen", "Doyle", "Eaton", "Frost", "Gibbs", "Hale", "Irwin", "Judd", "Knox"]
pets = ["Bella", "Max", "Luna", "Charlie", "Daisy", "Milo", "Coco", "Teddy", "Rosie", "Buddy", "Bailey", "Ollie", "Lola", "Murphy", "Penny",
        "Winston", "Nala", "Biscuit", "Maple", "Ziggy", "Hazel", "Otis", "Pepper", "Gus", "Willow", "Moose", "Lucy", "Finn", "Ruby", "Waffles",
        "Juno", "Bear", "Olive", "Archie", "Poppy", "Benny", "Cleo", "Duke", "Ellie", "Frankie", "Ginger", "Hank", "Ivy", "Jax", "Kona", "Louie", "Mabel", "Nico", "Oscar", "Pip", "Remy", "Sadie", "Toby", "Uma", "Vinnie", "Wally", "Xena", "Yogi", "Zoe", "Bruno", "Cookie", "Dexter", "Enzo", "Fiona", "Georgie", "Harley", "Indie", "Jasper", "Koda", "Lulu"]
breeds = [("Shih Tzu", "Small", "Long / double"), ("Goldendoodle", "Large", "Curly / doodle"), ("Labrador", "Large", "Short"),
          ("Cavapoo", "Small", "Curly / doodle"), ("Golden Retriever", "Large", "Long / double"), ("Yorkie", "Small", "Long / double"),
          ("Cocker Spaniel", "Medium", "Long / double"), ("Bernedoodle", "X-Large", "Curly / doodle"), ("Beagle", "Medium", "Short"),
          ("Husky", "Large", "Long / double"), ("Maltese", "Small", "Long / double"), ("Schnauzer", "Medium", "Medium"),
          ("Aussie Shepherd", "Large", "Long / double"), ("Newfoundland", "X-Large", "Long / double"), ("Border Terrier", "Small", "Medium")]
clients = []
for i in range(70):
    br, sz, ct = random.choice(breeds)
    vac = dt.date(2026, 12, 9) + dt.timedelta(days=random.choice([-40, 12, 25, 90, 180, 240, 300, 400, 520, 640, 700, 760]))
    clients.append([f"{random.choice(['A.', 'J.', 'M.', 'S.', 'K.', 'R.', 'T.', 'L.'])} {owners[i]}", f"(555) {random.randint(200, 899)}-{random.randint(1000, 9999)}",
                    pets[i], br, sz, ct, vac, random.choice([4, 6, 6, 8, 8, 10, 12])])
CL = "Clients & Pets"
k.table(CL, "One row per pet. Rebook and vaccine alerts calculate themselves.", [
    dict(h="Owner", w=13),
    dict(h="Phone", w=14),
    dict(h="Pet", w=10),
    dict(h="Breed", w=16),
    dict(h="Size", w=9, dv=lists["Sizes"]),
    dict(h="Coat", w=14, dv=lists["Coats"]),
    dict(h="Rabies expires", w=12, fmt=DATE),
    dict(h="Rebook every (wks)", w=10, fmt="0", align="center"),
    dict(h="Pet ID", w=17, kind="calc", f=lambda r: f'=IF(D{r}="","",D{r}&" - "&TRIM(RIGHT(SUBSTITUTE(B{r}," ",REPT(" ",30)),30)))',
         note="Pick this in Appointments."),
    dict(h="Visits", w=7, fmt="0", kind="calc", f=lambda r: f'=IF(J{r}="","",COUNTIFS(Appointments!$C${FIRST}:$C${k.LAST},J{r},Appointments!$G${FIRST}:$G${k.LAST},"Done"))'),
    dict(h="Last visit", w=12, fmt=DATE, kind="calc", f=lambda r: f'=IF(OR(J{r}="",K{r}=0),"",_xlfn.MAXIFS(Appointments!$B${FIRST}:$B${k.LAST},Appointments!$C${FIRST}:$C${k.LAST},J{r},Appointments!$G${FIRST}:$G${k.LAST},"Done"))'),
    dict(h="Next due", w=12, fmt=DATE, kind="calc", f=lambda r: f'=IF(OR(L{r}="",I{r}=""),"",L{r}+I{r}*7)'),
    dict(h="Rebook", w=10, kind="calc", f=lambda r: (f'=IF(M{r}="","",IF(COUNTIFS(Appointments!$C${FIRST}:$C${k.LAST},J{r},Appointments!$G${FIRST}:$G${k.LAST},"Booked")>0,"Booked",'
                                                     f'IF({TODAY}>M{r},"Overdue",IF({TODAY}>=M{r}-{RW},"Due soon","OK"))))')),
    dict(h="Vaccine", w=13, kind="calc", f=lambda r: f'=IF(D{r}="","",IF(H{r}="","Missing",IF(H{r}<{TODAY},"Expired",IF(H{r}-{TODAY}<={VW},"Expires soon","OK"))))'),
    dict(h="Total spent", w=11, fmt=CUR0, kind="calc", total="sum", f=lambda r: f'=IF(J{r}="","",SUMIFS(Appointments!$L${FIRST}:$L${k.LAST},Appointments!$C${FIRST}:$C${k.LAST},J{r}))'),
    dict(h="Temperament / notes", w=22)],
    clients, tab="0E7490", bars=["Total spent"],
    status={"Rebook": [("Overdue", "FEE2E2", "B91C1C"), ("Due soon", "FEF3C7", "92400E"), ("Booked", "DCFCE7", "166534"), ("OK", "ECFEFF", "0E7490")],
            "Vaccine": [("Expired", "FEE2E2", "B91C1C"), ("Expires soon", "FFEDD5", "C2410C"), ("Missing", "FEE2E2", "B91C1C"), ("OK", "ECFDF5", "047857")]})

def pid(c):
    return f"{c[2]} - {c[0].split()[-1]}"
appts = []
for c in clients:
    every = c[7] * 7
    d = dt.date(2026, 1, 5) + dt.timedelta(days=random.randint(0, every))
    while d < dt.date(2027, 1, 10):
        if d.weekday() == 6:
            d += dt.timedelta(days=1)
        future = d > dt.date(2026, 12, 9)
        st = "Booked" if future else random.choices(["Done", "No-show", "Cancelled"], weights=[94, 3, 3])[0]
        if future and random.random() < 0.4:
            break
        svc = random.choices([s for s, _ in SERV], weights=[60, 20, 3, 8, 2, 7])[0]
        appts.append([d, pid(c), svc, random.choice([0, 0, 0, 10, 15]), random.choice([0, 5, 10, 10, 15, 20]) if st == "Done" else 0, st,
                      random.choice(["Card", "Card", "Cash", "App"]) if st == "Done" else ""])
        if future:
            break
        d += dt.timedelta(days=every + random.randint(-4, 21))
appts.sort(key=lambda a: a[0])
k.table("Appointments", "Pick the pet and the service. Price, time and $/hour come from your Price List.", [
    dict(h="Date", w=13, fmt=DATE),
    dict(h="Pet", w=17, dv=f"'{CL}'!$J${FIRST}:$J${k.LAST}"),
    dict(h="Service", w=16, dv=lists["Services"]),
    dict(h="Add-ons", w=9, fmt=CUR0, total="sum"),
    dict(h="Tip", w=8, fmt=CUR0, total="sum"),
    dict(h="Status", w=10, dv=lists["Appointment status"]),
    dict(h="Paid by", w=9, dv='"Card,Cash,App,Check"'),
    dict(h="Size", w=9, kind="calc", f=lambda r: f"=IF($C{r}=\"\",\"\",IFERROR(INDEX('{CL}'!$F${FIRST}:$F${k.LAST},MATCH(C{r},'{CL}'!$J${FIRST}:$J${k.LAST},0)),\"\"))"),
    dict(h="Coat", w=13, kind="calc", f=lambda r: f"=IF($C{r}=\"\",\"\",IFERROR(INDEX('{CL}'!$G${FIRST}:$G${k.LAST},MATCH(C{r},'{CL}'!$J${FIRST}:$J${k.LAST},0)),\"\"))"),
    dict(h="Price", w=9, fmt=CUR0, kind="calc",
         f=lambda r: f'=IF(OR(I{r}="",D{r}=""),"",IFERROR(ROUND(INDEX({PG},MATCH(I{r},{SZ},0),MATCH(J{r},{CT},0))*INDEX({SM},MATCH(D{r},{SV},0)),0),""))'),
    dict(h="Charged", w=10, fmt=CUR0, kind="calc", total="sum", f=lambda r: f'=IF($B{r}="","",IF(G{r}="Done",N(K{r})+E{r},0))'),
    dict(h="Minutes", w=8, fmt="0", kind="calc",
         f=lambda r: f'=IF(OR(I{r}="",D{r}=""),"",IFERROR(ROUND(INDEX({MG},MATCH(I{r},{SZ},0),MATCH(J{r},{CT},0))*INDEX({SM},MATCH(D{r},{SV},0)),0),""))'),
    dict(h="$ per hour", w=9, fmt=CUR0, kind="calc", f=lambda r: f'=IF(OR(L{r}=0,L{r}="",N(M{r})=0),"",(L{r}+F{r})/M{r}*60)'),
    dict(h="Notes", w=20)],
    appts, tab="0F766E", bars=["$ per hour"],
    status={"Status": [("Done", "DCFCE7", "166534"), ("Booked", "E0F2FE", "075985"), ("No-show", "FEE2E2", "B91C1C"), ("Cancelled", "E5E7EB", "6B7280")]})

exp = []
for m in range(1, 12):
    exp += [[dt.date(2026, m, 1), "Rent", "Salon rent", 1150], [dt.date(2026, m, 6), "Shampoo & products", "Shampoo, conditioner, cologne", random.choice([140, 165, 190])],
            [dt.date(2026, m, 15), "Utilities", "Water + power", random.choice([160, 185, 210])], [dt.date(2026, m, 20), "Software", "Booking app", 39],
            [dt.date(2026, m, 25), "Laundry", "Towels", 45]]
exp += [[dt.date(2026, 2, 10), "Tools & blades", "Blades + sharpening", 240], [dt.date(2026, 3, 3), "Insurance", "Groomer liability (year)", 620],
        [dt.date(2026, 6, 12), "Tools & blades", "New clippers", 329], [dt.date(2026, 9, 9), "Marketing", "Local ads + cards", 180]]
exp.sort(key=lambda e: e[0])
k.table("Expenses", "Everything you spend to run the salon.", [
    dict(h="Date", w=13, fmt=DATE),
    dict(h="Category", w=20, dv=lists["Expense categories"]),
    dict(h="Description", w=30),
    dict(h="Amount", w=12, fmt=CUR, total="sum"),
    dict(h="Month", w=9, kind="calc", f=lambda r: f'=IF($B{r}="","",TEXT(B{r},"mmm"))')],
    exp, tab="115E59", bars=["Amount"])

adate, ast, ach, atip, asize, asvc, amin = (k.rng("Appointments", h) for h in ("Date", "Status", "Charged", "Tip", "Size", "Service", "Minutes"))
rb, vac = k.rng(CL, "Rebook"), k.rng(CL, "Vaccine")
eamt, edate = k.rng("Expenses", "Amount"), k.rng("Expenses", "Date")
yr = lambda rd: f'{rd},">="&DATE({YEAR},1,1),{rd},"<"&DATE({YEAR}+1,1,1)'
k.dashboard("Salon Dashboard", "Updates as you book and finish appointments. Nothing to type here.",
    [("Revenue", f"=SUMIFS({ach},{yr(adate)})", CUR0, "done appointments this year", False),
     ("Net profit", f"=SUMIFS({ach},{yr(adate)})+SUMIFS({atip},{yr(adate)})-SUMIFS({eamt},{yr(edate)})", CUR0, "revenue + tips - expenses", True),
     ("Rebooks due", f'=COUNTIF({rb},"Overdue")+COUNTIF({rb},"Due soon")', NUM, "pets to call this week", False),
     ("Vaccines to check", f'=COUNTIF({vac},"Expired")+COUNTIF({vac},"Expires soon")+COUNTIF({vac},"Missing")', NUM, "expired or expiring soon", False),
     ("Appointments", f'=COUNTIFS({ast},"Done",{yr(adate)})', NUM, "done this year", False),
     ("Average ticket", f'=IFERROR(SUMIFS({ach},{yr(adate)})/COUNTIFS({ast},"Done",{yr(adate)}),0)', CUR0, "per appointment, before tips", False),
     ("Tips", f"=SUMIFS({atip},{yr(adate)})", CUR0, "this year", False),
     ("No-show rate", f'=IFERROR(COUNTIF({ast},"No-show")/(COUNTIF({ast},"Done")+COUNTIF({ast},"No-show")),0)', PCT, "no-shows / appointments", False)],
    dict(title="Revenue vs expenses by month", year_ref=YEAR, kind="col", fmt=CUR0, series=[
        ("Revenue", lambda a, b: f'=SUMIFS({ach},{adate},">="&{a},{adate},"<"&{b})'),
        ("Expenses", lambda a, b: f'=SUMIFS({eamt},{edate},">="&{a},{edate},"<"&{b})')]),
    dict(title="Revenue by service", label_head="Service", value_head="Revenue",
         labels=[f"=Settings!$I${FIRST + i}" for i in range(6)], fmt=CUR0,
         formula=lambda cell: f"=SUMIFS({ach},{asvc},{cell},{yr(adate)})"),
    ranking=dict(title="Which dogs pay best per hour?", headers=["Size", "Appointments", "Revenue", "Avg ticket", "$ per hour"],
                 cols=[2, 3, 5, 6, 8],
                 rows=[[f"=Settings!$E${FIRST + i}", f'=COUNTIFS({asize},Settings!$E${FIRST + i},{ast},"Done")',
                        f"=SUMIFS({ach},{asize},Settings!$E${FIRST + i})",
                        f'=IFERROR(SUMIFS({ach},{asize},Settings!$E${FIRST + i})/COUNTIFS({asize},Settings!$E${FIRST + i},{ast},"Done"),0)',
                        f'=IFERROR((SUMIFS({ach},{asize},Settings!$E${FIRST + i})+SUMIFS({atip},{asize},Settings!$E${FIRST + i}))/SUMIFS({amin},{asize},Settings!$E${FIRST + i},{ast},"Done")*60,0)'] for i in range(4)],
                 fmts=[None, NUM, CUR0, CUR0, CUR0], bars=[4]))
print(k.save(sys.argv[1] if len(sys.argv) > 1 else "out/groom.xlsx"))
