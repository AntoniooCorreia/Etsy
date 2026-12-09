"""Kit v2 — design premium para templates .xlsx (Excel + Google Sheets).

Sistema visual:
- Cabeçalho escuro em cada folha (barra de acento, título, subtítulo, navegação por separadores).
- Tabelas com cabeçalho colorido, linhas alternadas, totais no topo e colunas calculadas marcadas.
- Dashboard em grelha: cartões KPI, gráficos de tendência e de distribuição, tabelas resumo.
- Estados com cor (pago / em atraso / etc.), barras de dados nos valores.
"""
import os
from openpyxl import Workbook
from openpyxl.chart import AreaChart, BarChart, DoughnutChart, LineChart, Reference
from openpyxl.chart.label import DataLabelList
from openpyxl.chart.series import DataPoint
from openpyxl.comments import Comment
from openpyxl.formatting.rule import DataBarRule, FormulaRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter as L
from openpyxl.worksheet.datavalidation import DataValidation

F = "Arial"
CUR = '"$"#,##0.00;[Red]-"$"#,##0.00;"-"'
CUR0 = '"$"#,##0;[Red]-"$"#,##0;"-"'
NUM = '#,##0;-#,##0;"-"'
NUM1 = '#,##0.0;-#,##0.0;"-"'
PCT = '0.0%;-0.0%;"-"'
DATE = "mmm d, yyyy"
MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

HEAD, SUB, NAV, GAP, TOT, HDR, FIRST = 2, 3, 4, 5, 6, 7, 8


def font(size=10, bold=False, color="23272F", italic=False):
    return Font(name=F, size=size, bold=bold, color=color, italic=italic)


def fill(h):
    return PatternFill("solid", fgColor=h)


def side(color, style="thin"):
    return Side(style=style, color=color)


def mix(h1, h2, t):
    a = [int(h1[i:i + 2], 16) for i in (0, 2, 4)]
    b = [int(h2[i:i + 2], 16) for i in (0, 2, 4)]
    return "".join(f"{round(a[k] + (b[k] - a[k]) * t):02X}" for k in range(3))


class Kit2:
    def __init__(self, P, A, rows=400, tabs=None):
        """P: cor principal (escura). A: acento (vibrante)."""
        self.P, self.A = P, A
        self.P2 = mix(P, "FFFFFF", 0.18)      # cabeçalhos de tabela
        self.T1 = mix(P, "FFFFFF", 0.93)      # linhas alternadas
        self.T2 = mix(P, "FFFFFF", 0.96)      # fundo do dashboard
        self.SUBTXT = mix(P, "FFFFFF", 0.72)  # texto do subtítulo
        self.rows = rows
        self.LAST = FIRST + rows - 1
        self.wb = Workbook()
        self.tabs = tabs or []
        self.cols = {}       # sheet -> {header: letter}
        self.preview = {}
        self._first = True

    # ---------------------------------------------------------------- base
    def _sheet(self, name, tab=None, index=None):
        if self._first:
            ws = self.wb.active
            ws.title = name
            self._first = False
        else:
            ws = self.wb.create_sheet(name, index) if index is not None else self.wb.create_sheet(name)
        ws.sheet_properties.tabColor = tab or self.P
        ws.sheet_view.showGridLines = False
        ws.sheet_view.zoomScale = 100
        return ws

    def header(self, ws, title, subtitle, span, active, nav_cols=None):
        """Cabeçalho escuro + barra de acento + navegação. span = n.º de colunas visíveis (inclui a calha A)."""
        ws.column_dimensions["A"].width = 2.5
        ws.row_dimensions[1].height = 6
        for c in range(1, span + 1):
            ws.cell(1, c).fill = fill(self.A)
            for r in (HEAD, SUB, NAV):
                ws.cell(r, c).fill = fill(self.P)
        ws.row_dimensions[HEAD].height = 40
        ws.row_dimensions[SUB].height = 20
        ws.row_dimensions[NAV].height = 26
        ws.row_dimensions[GAP].height = 10
        t = ws.cell(HEAD, 2, title)
        t.font = font(20, True, "FFFFFF")
        t.alignment = Alignment(vertical="center")
        s = ws.cell(SUB, 2, subtitle)
        s.font = font(10, False, self.SUBTXT)
        s.alignment = Alignment(vertical="top")
        # navegação: um "botão" por separador
        positions = nav_cols or list(range(2, span + 1))
        for name, col in zip(self.tabs, positions):
            c = ws.cell(NAV, col, name.upper())
            on = name == active
            c.font = font(8, True, self.P if on else "FFFFFF")
            c.fill = fill(self.A if on else self.P2)
            c.alignment = Alignment(horizontal="center", vertical="center")
            c.border = Border(left=side(self.P, "medium"), right=side(self.P, "medium"),
                              top=side(self.P, "thin"), bottom=side(self.P, "thin"))
            q = f"'{name}'" if " " in name else name
            c.hyperlink = f"#{q}!A1"

    def widths(self, ws, ws_widths, start=2):
        for i, w in enumerate(ws_widths):
            ws.column_dimensions[L(start + i)].width = w

    def rng(self, sheet, header, absolute=True):
        col = self.cols[sheet][header]
        q = f"'{sheet}'" if " " in sheet else sheet
        return f"{q}!${col}${FIRST}:${col}${self.LAST}" if absolute else f"{q}!{col}{FIRST}:{col}{self.LAST}"

    def ref(self, sheet, header, row):
        return f"{self.cols[sheet][header]}{row}"

    # ---------------------------------------------------------------- Start Here
    def start(self, title, promise, steps, tips, footer):
        ws = self._sheet("Start Here", self.A)
        self.header(ws, title, promise, 8, "Start Here")
        self.widths(ws, [15.5] * 7)
        r = 7
        ws.cell(r, 2, "GET STARTED IN 3 STEPS").font = font(9, True, self.P)
        r += 1
        cols = [2, 4, 6]
        for i, (head, body) in enumerate(steps[:3]):
            c = cols[i]
            ws.merge_cells(start_row=r, start_column=c, end_row=r, end_column=c + 1)
            ws.merge_cells(start_row=r + 1, start_column=c, end_row=r + 3, end_column=c + 1)
            n = ws.cell(r, c, f"{i + 1}   {head}")
            n.font = font(12, True, "FFFFFF")
            n.fill = fill(self.P)
            n.alignment = Alignment(vertical="center", indent=1)
            b = ws.cell(r + 1, c, body)
            b.font = font(10, color="3A3F47")
            b.alignment = Alignment(wrap_text=True, vertical="top", indent=1)
            for rr in range(r + 1, r + 4):
                for cc in (c, c + 1):
                    ws.cell(rr, cc).fill = fill(self.T1)
        ws.row_dimensions[r].height = 30
        for rr in range(r + 1, r + 4):
            ws.row_dimensions[rr].height = 26
        r += 5
        ws.cell(r, 2, "GOOD TO KNOW").font = font(9, True, self.P)
        r += 1
        for tip in tips:
            ws.merge_cells(start_row=r, start_column=2, end_row=r, end_column=7)
            c = ws.cell(r, 2, f"▸  {tip}")
            c.font = font(10, color="3A3F47")
            c.alignment = Alignment(wrap_text=True, vertical="center")
            ws.row_dimensions[r].height = 30 if len(tip) > 95 else 20
            r += 1
        r += 1
        ws.cell(r, 2, "COLOR KEY").font = font(9, True, self.P)
        r += 1
        for txt, bg, fg in (("Type here", "FFFFFF", "23272F"), ("Calculated for you", "EEF1F5", "5A6270"),
                            ("Edit in Settings", "FFF3C4", "1A56DB")):
            ws.merge_cells(start_row=r, start_column=2, end_row=r, end_column=3)
            ws.cell(r, 3).fill = fill(bg)
            ws.cell(r, 3).border = Border(right=side("D7DCE3"), top=side("D7DCE3"), bottom=side("D7DCE3"))
            k = ws.cell(r, 2, txt)
            k.fill = fill(bg)
            k.font = font(10, True, fg)
            k.border = Border(left=side("D7DCE3"), right=side("D7DCE3"), top=side("D7DCE3"), bottom=side("D7DCE3"))
            k.alignment = Alignment(indent=1)
            r += 1
        r += 1
        ws.merge_cells(start_row=r, start_column=2, end_row=r, end_column=7)
        f = ws.cell(r, 2, footer)
        f.font = font(9, False, "8A919C", italic=True)
        f.alignment = Alignment(wrap_text=True)
        ws.row_dimensions[r].height = 28
        self.preview["Start Here"] = f"A1:H{r}"
        return ws

    # ---------------------------------------------------------------- Settings
    def settings(self, items, lists):
        """items: [(label, value, fmt, note)] ; lists: [(title, [values])]"""
        ws = self._sheet("Settings", self.A)
        ncols = 3 + 2 * len(lists)
        self.header(ws, "Settings", "Yellow cells are yours to edit. The lists feed every dropdown in the file.", ncols + 1, "Settings")
        self.widths(ws, [34, 16] + [3, 24] * len(lists))
        for col, t in ((2, "SETTING"), (3, "VALUE")):
            c = ws.cell(HDR, col, t)
            c.font = font(9, True, "FFFFFF")
            c.fill = fill(self.P2)
            c.alignment = Alignment(vertical="center", indent=1)
        ws.row_dimensions[HDR].height = 24
        refs = {}
        for i, (label, val, fmt, note) in enumerate(items):
            r = FIRST + i
            lab = ws.cell(r, 2, label)
            lab.font = font(10)
            lab.alignment = Alignment(indent=1, vertical="center")
            lab.border = Border(bottom=side("E4E7EC"))
            v = ws.cell(r, 3, val)
            v.font = font(10, True, "1A56DB")
            v.fill = fill("FFF3C4")
            v.border = Border(bottom=side("E4E7EC"), left=side("F0D98A"), right=side("F0D98A"), top=side("F0D98A"))
            v.alignment = Alignment(horizontal="right")
            if fmt:
                v.number_format = fmt
            if note:
                v.comment = Comment(note, "Template")
            ws.row_dimensions[r].height = 20
            refs[label] = f"Settings!$C${r}"
        nr = FIRST + len(items) + 1
        for i, (label, val, fmt, note) in enumerate([x for x in items if x[3]]):
            ws.merge_cells(start_row=nr + i, start_column=2, end_row=nr + i, end_column=3)
            c = ws.cell(nr + i, 2, f"{label}: {note}")
            c.font = font(8, italic=True, color="7A828E")
            c.alignment = Alignment(wrap_text=True, vertical="top")
            ws.row_dimensions[nr + i].height = 24
        ranges = {}
        for j, (title, values) in enumerate(lists):
            col = 5 + 2 * j
            h = ws.cell(HDR, col, title.upper())
            h.font = font(9, True, "FFFFFF")
            h.fill = fill(self.P2)
            h.alignment = Alignment(vertical="center", indent=1)
            for k, val in enumerate(values):
                c = ws.cell(FIRST + k, col, val)
                c.font = font(10, color="1A56DB")
                c.fill = fill("FFFBEA")
                c.border = Border(bottom=side("F3E3A8"))
                c.alignment = Alignment(indent=1)
            # espaço para o cliente acrescentar 6 itens
            for k in range(len(values), len(values) + 6):
                c = ws.cell(FIRST + k, col)
                c.fill = fill("FFFBEA")
                c.border = Border(bottom=side("F3E3A8"))
            ranges[title] = f"Settings!${L(col)}${FIRST}:${L(col)}${FIRST + len(values) + 5}"
        ws.freeze_panes = ws.cell(FIRST, 1)
        last = max(nr + len([x for x in items if x[3]]), FIRST + max([len(v) for _, v in lists] + [0]) + 6)
        self.preview["Settings"] = f"A1:{L(ncols + 1)}{last}"
        return refs, ranges

    # ---------------------------------------------------------------- tabelas de dados
    def table(self, name, subtitle, cols, sample, tab=None, status=None, bars=None, preview_rows=22, index=None):
        """cols: [{h, w, fmt, kind: 'in'|'calc', f: lambda r: '=...', dv: range | '"a,b"', total: 'sum'|'count'|None, note}]
        status: {header: [(text, bg, fg), ...]}  bars: [header, ...]"""
        ws = self._sheet(name, tab, index)
        n = len(cols)
        self.header(ws, name, subtitle, n + 2, name)
        self.widths(ws, [c.get("w", 14) for c in cols] + [2.5])
        self.cols[name] = {c["h"]: L(2 + i) for i, c in enumerate(cols)}
        # linha de totais
        lab = ws.cell(TOT, 2)
        for i, c in enumerate(cols):
            col = 2 + i
            Lc = L(col)
            cell = ws.cell(TOT, col)
            cell.fill = fill(self.T1)
            cell.border = Border(bottom=side(self.P2, "medium"))
            if c.get("total") == "sum":
                cell.value = f"=SUBTOTAL(109,{Lc}{FIRST}:{Lc}{self.LAST})"
                cell.number_format = c.get("fmt", CUR)
                cell.font = font(10, True, self.P)
            elif c.get("total") == "count":
                cell.value = f"=SUBTOTAL(103,{Lc}{FIRST}:{Lc}{self.LAST})"
                cell.number_format = '#,##0" rows"'
                cell.font = font(10, True, self.P)
        lab.value = lab.value or "TOTAL"
        if lab.value == "TOTAL":
            lab.font = font(9, True, self.P)
            lab.alignment = Alignment(indent=1)
        ws.row_dimensions[TOT].height = 22
        # cabeçalho
        for i, c in enumerate(cols):
            col = 2 + i
            calc = c.get("kind") == "calc"
            h = ws.cell(HDR, col, c["h"])
            h.font = font(9, True, "FFFFFF")
            h.fill = fill(mix(self.P2, "7C8594", 0.55) if calc else self.P2)
            h.alignment = Alignment(vertical="center", wrap_text=True, indent=1)
            h.border = Border(right=side(self.P, "thin"))
            if c.get("note"):
                h.comment = Comment(c["note"], "Template")
            if c.get("dv"):
                src = c["dv"]
                dv = DataValidation(type="list", formula1=src if src.startswith('"') else f"={src}", allow_blank=True)
                dv.error = "Pick from the list (edit the lists in Settings)."
                dv.errorStyle = "warning"
                ws.add_data_validation(dv)
                dv.add(f"{L(col)}{FIRST}:{L(col)}{self.LAST}")
        ws.row_dimensions[HDR].height = 34
        # corpo
        for r in range(FIRST, self.LAST + 1):
            for i, c in enumerate(cols):
                cell = ws.cell(r, 2 + i)
                if c.get("fmt"):
                    cell.number_format = c["fmt"]
                cell.border = Border(bottom=side("E9ECF1"))
                if c.get("kind") == "calc":
                    cell.value = c["f"](r)
                    cell.fill = fill("EEF1F5")
                    cell.font = font(10, False, "5A6270")
                else:
                    cell.font = font(10)
                if c.get("align"):
                    cell.alignment = Alignment(horizontal=c["align"])
        for k, row in enumerate(sample):
            j = 0
            for i, c in enumerate(cols):
                if c.get("kind") == "calc":
                    continue
                if j < len(row) and row[j] is not None:
                    ws.cell(FIRST + k, 2 + i, row[j])
                j += 1
        area = f"B{FIRST}:{L(n + 1)}{self.LAST}"
        for h, rules in (status or {}).items():
            col = self.cols[name][h]
            for text, bg, fg in rules:
                ws.conditional_formatting.add(
                    f"{col}{FIRST}:{col}{self.LAST}",
                    FormulaRule(formula=[f'${col}{FIRST}="{text}"'], fill=fill(bg), font=Font(name=F, bold=True, color=fg), stopIfTrue=True))
        # linhas alternadas (depois dos estados, para os estados terem prioridade) (só nas colunas de entrada, para não esconder as calculadas)
        ws.conditional_formatting.add(
            area, FormulaRule(formula=[f"AND(MOD(ROW(),2)=0,$B{FIRST}<>\"\")"], fill=fill(self.T1), stopIfTrue=False))
        for h in bars or []:
            col = self.cols[name][h]
            ws.conditional_formatting.add(
                f"{col}{FIRST}:{col}{self.LAST}",
                DataBarRule(start_type="num", start_value=0, end_type="max", color=mix(self.A, "FFFFFF", 0.25), showValue=True))
        ws.freeze_panes = ws.cell(FIRST, 3)
        ws.auto_filter.ref = f"B{HDR}:{L(n + 1)}{self.LAST}"
        self.preview[name] = f"A1:{L(n + 2)}{FIRST + preview_rows - 1}"
        return ws

    # ---------------------------------------------------------------- Dashboard
    CARD_COLS = [(2, 3), (5, 6), (8, 9), (11, 12)]

    def dashboard(self, title, subtitle, cards, monthly, donut, ranking=None, extra_tables=None, index=1):
        """cards: [(label, formula, fmt, caption, accent:bool)] up to 8
        monthly: {title, year_ref, series: [(name, formula_for_month(m_start_ref, m_end_ref))], fmt, kind: area|line|col}
        donut: {title, labels: [..] or range rows, formula(label_cell) , fmt}
        ranking: {title, headers, rows: [[...]], fmts}"""
        ws = self._sheet("Dashboard", self.P, index)
        span = 13
        self.header(ws, title, subtitle, span + 1, "Dashboard", nav_cols=[2, 3, 5, 6, 8, 9, 11, 12])
        self.widths(ws, [15, 15, 2.5, 15, 15, 2.5, 15, 15, 2.5, 15, 15, 2.5, 2.5])
        for r in range(GAP, 80):
            for c in range(1, span + 2):
                ws.cell(r, c).fill = fill(self.T2)
        r0 = 6
        for k, (label, formula, fmt, caption, accent) in enumerate(cards):
            row = r0 + (k // 4) * 4
            c1, c2 = self.CARD_COLS[k % 4]
            for rr in range(row, row + 3):
                ws.merge_cells(start_row=rr, start_column=c1, end_row=rr, end_column=c2)
                for cc in (c1, c2):
                    cell = ws.cell(rr, cc)
                    cell.fill = fill(self.P if accent else "FFFFFF")
                    cell.border = Border(
                        left=side(self.A, "thick") if cc == c1 else None,
                        right=side("E3E7EE") if cc == c2 else None,
                        top=side("E3E7EE") if rr == row else None,
                        bottom=side("E3E7EE") if rr == row + 2 else None)
            a = ws.cell(row, c1, label.upper())
            a.font = font(8, True, self.SUBTXT if accent else "7A828E")
            a.alignment = Alignment(indent=1, vertical="bottom")
            v = ws.cell(row + 1, c1, formula)
            v.number_format = fmt
            v.font = font(22, True, "FFFFFF" if accent else self.P)
            v.alignment = Alignment(indent=1, vertical="center")
            s = ws.cell(row + 2, c1, caption)
            s.font = font(8, False, self.SUBTXT if accent else "9AA1AC", italic=True)
            s.alignment = Alignment(indent=1, vertical="top")
            ws.row_dimensions[row].height = 20
            ws.row_dimensions[row + 1].height = 34
            ws.row_dimensions[row + 2].height = 18
        rows_used = r0 + ((len(cards) - 1) // 4 + 1) * 4
        # tabela mensal (alimenta o gráfico de tendência)
        mt = rows_used + 18
        ws.cell(mt - 1, 2, monthly["title"].upper()).font = font(9, True, self.P)
        ws.cell(mt, 2, "Month").font = font(9, True, "FFFFFF")
        ws.cell(mt, 2).fill = fill(self.P2)
        scol = [3, 5, 6][:len(monthly["series"])]
        for j, (sname, _) in enumerate(monthly["series"]):
            c = ws.cell(mt, scol[j], sname)
            c.font = font(9, True, "FFFFFF")
            c.fill = fill(self.P2)
            c.alignment = Alignment(horizontal="right")
        yr = monthly["year_ref"]
        for m in range(12):
            r = mt + 1 + m
            ws.cell(r, 2, MONTHS[m]).font = font(10)
            for j, (sname, fn) in enumerate(monthly["series"]):
                start = f"DATE({yr},{m + 1},1)"
                end = f"DATE({yr},{m + 2},1)" if m < 11 else f"DATE({yr}+1,1,1)"
                c = ws.cell(r, scol[j], fn(start, end))
                c.number_format = monthly.get("fmt", CUR0)
                c.font = font(10)
            for cc in range(2, scol[-1] + 1):
                ws.cell(r, cc).fill = fill("FFFFFF")
                ws.cell(r, cc).border = Border(bottom=side("E9ECF1"))
        tr = mt + 13
        ws.cell(tr, 2, "Total").font = font(10, True, self.P)
        for j in range(len(monthly["series"])):
            Lc = L(scol[j])
            c = ws.cell(tr, scol[j], f"=SUM({Lc}{mt + 1}:{Lc}{mt + 12})")
            c.number_format = monthly.get("fmt", CUR0)
            c.font = font(10, True, self.P)
        for cc in range(2, scol[-1] + 1):
            ws.cell(tr, cc).fill = fill(self.T1)
            ws.cell(tr, cc).border = Border(top=side(self.P2, "medium"))
        # gráfico de tendência
        kind = monthly.get("kind", "area")
        ch = {"area": AreaChart, "line": LineChart, "col": BarChart}[kind]()
        if kind == "col":
            ch.type = "col"
            ch.gapWidth = 60
            ch.overlap = 0
        ch.title = monthly["title"]
        ch.style = 2
        ch.roundedCorners = False
        ch.legend.position = "b"
        ch.legend.overlay = False
        ch.title.overlay = False
        ch.x_axis.delete = False
        ch.y_axis.delete = False
        ch.y_axis.majorGridlines = None if kind == "col" else ch.y_axis.majorGridlines
        ch.y_axis.number_format = '"$"#,##0' if monthly.get("fmt", CUR0) in (CUR, CUR0) else "#,##0"
        for cidx in scol:
            ch.add_data(Reference(ws, min_col=cidx, max_col=cidx, min_row=mt, max_row=mt + 12), titles_from_data=True)
        ch.set_categories(Reference(ws, min_col=2, min_row=mt + 1, max_row=mt + 12))
        palette = [self.A, self.P2, "9AA5B1", mix(self.A, "000000", 0.3)]
        for k, s in enumerate(ch.series):
            col = palette[k % len(palette)]
            if kind == "line":
                s.graphicalProperties.line.solidFill = col
                s.graphicalProperties.line.width = 32000
                s.smooth = True
            else:
                s.graphicalProperties.solidFill = col if kind == "col" or k else mix(col, "FFFFFF", 0.15)
                s.graphicalProperties.line.solidFill = col
        ch.height, ch.width = 8.4, 15.2
        ws.add_chart(ch, f"B{rows_used + 1}")
        # distribuição (donut) + tabela
        dt = rows_used + 1
        dcol = 11
        ws.cell(mt - 1, 8, donut["title"].upper()).font = font(9, True, self.P)
        hl, hv = ws.cell(mt, 8, donut.get("label_head", "Category")), ws.cell(mt, 11, donut.get("value_head", "Amount"))
        ws.merge_cells(start_row=mt, start_column=8, end_row=mt, end_column=9)
        for c in (ws.cell(mt, 8), ws.cell(mt, 9), ws.cell(mt, 10), hv):
            c.font = font(9, True, "FFFFFF")
            c.fill = fill(self.P2)
        hv.alignment = Alignment(horizontal="right")
        for k, lab in enumerate(donut["labels"]):
            r = mt + 1 + k
            ws.merge_cells(start_row=r, start_column=8, end_row=r, end_column=9)
            lc = ws.cell(r, 8, lab)
            lc.font = font(10)
            vc = ws.cell(r, 11, donut["formula"](f"H{r}"))
            vc.number_format = donut.get("fmt", CUR0)
            vc.font = font(10)
            for cc in (8, 9, 10, 11):
                ws.cell(r, cc).fill = fill("FFFFFF")
                ws.cell(r, cc).border = Border(bottom=side("E9ECF1"))
        dend = mt + len(donut["labels"])
        dn = DoughnutChart()
        dn.title = donut["title"]
        dn.holeSize = 58
        dn.roundedCorners = False
        dn.legend.position = "r"
        dn.legend.overlay = False
        dn.title.overlay = False
        dn.add_data(Reference(ws, min_col=11, min_row=mt, max_row=dend), titles_from_data=True)
        dn.set_categories(Reference(ws, min_col=8, min_row=mt + 1, max_row=dend))
        pal = [self.P, self.A, self.P2, mix(self.A, "FFFFFF", 0.45), "9AA5B1", mix(self.P, "FFFFFF", 0.55),
               mix(self.A, "000000", 0.3), "C9CED6", mix(self.P2, self.A, 0.5), "6B7280"]
        for k in range(len(donut["labels"])):
            pt = DataPoint(idx=k)
            pt.graphicalProperties.solidFill = pal[k % len(pal)]
            pt.graphicalProperties.line.solidFill = "FFFFFF"
            dn.series[0].dPt.append(pt)
        dn.height, dn.width = 8.4, 12.4
        ws.add_chart(dn, f"{L(8)}{dt}")
        last = max(tr, dend) + 1
        # tabelas extra (ranking, etc.) por baixo
        r = last + 2
        for tb in [ranking] + (extra_tables or []):
            if not tb:
                continue
            ws.cell(r, 2, tb["title"].upper()).font = font(9, True, self.P)
            r += 1
            col_pos = tb.get("cols") or list(range(2, 2 + len(tb["headers"])))
            for j, hd in enumerate(tb["headers"]):
                c = ws.cell(r, col_pos[j], hd)
                c.font = font(9, True, "FFFFFF")
                c.fill = fill(self.P2)
                c.alignment = Alignment(horizontal="left" if j == 0 else "right", indent=1 if j == 0 else 0)
            for k, vals in enumerate(tb["rows"]):
                rr = r + 1 + k
                for j, v in enumerate(vals):
                    c = ws.cell(rr, col_pos[j], v)
                    c.font = font(10, bold=(j == 0))
                    c.fill = fill("FFFFFF")
                    c.border = Border(bottom=side("E9ECF1"))
                    if tb["fmts"][j]:
                        c.number_format = tb["fmts"][j]
                    if j == 0:
                        c.alignment = Alignment(indent=1)
                for cc in range(col_pos[0], col_pos[-1] + 1):
                    if ws.cell(rr, cc).value is None:
                        ws.cell(rr, cc).fill = fill("FFFFFF")
                        ws.cell(rr, cc).border = Border(bottom=side("E9ECF1"))
            if tb.get("bars"):
                for j in tb["bars"]:
                    Lc = L(col_pos[j])
                    ws.conditional_formatting.add(f"{Lc}{r + 1}:{Lc}{r + len(tb['rows'])}",
                                                  DataBarRule(start_type="num", start_value=0, end_type="max",
                                                              color=mix(self.A, "FFFFFF", 0.25), showValue=True))
            r += len(tb["rows"]) + 3
        self.preview["Dashboard"] = f"A1:{L(span)}{max(r - 2, last)}"
        self.dash_rows = {"monthly": mt, "chart_top": rows_used + 1}
        return ws

    # ---------------------------------------------------------------- gravar
    def save(self, out):
        if os.environ.get("PREVIEW"):
            for ws in self.wb.worksheets:
                if ws.title in self.preview:
                    ws.print_area = self.preview[ws.title]
                ws.page_setup.orientation = "landscape"
                ws.page_setup.fitToWidth = 1
                ws.page_setup.fitToHeight = 1
                ws.sheet_properties.pageSetUpPr.fitToPage = True
                for m in ("left", "right", "top", "bottom"):
                    setattr(ws.page_margins, m, 0.2)
        order = ["Start Here", "Dashboard"]
        self.wb._sheets.sort(key=lambda s: (order.index(s.title) if s.title in order else 2 + self.tabs.index(s.title) if s.title in self.tabs else 99))
        self.wb.active = 0
        self.wb.properties.creator = ""
        self.wb.properties.lastModifiedBy = ""
        self.wb.save(out)
        return out
