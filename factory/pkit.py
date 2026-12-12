"""Kit para imprimíveis/PDF preenchíveis (reportlab)."""
from reportlab.lib.pagesizes import letter
from reportlab.lib.colors import HexColor, white
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

G = "/usr/share/fonts/truetype/google-fonts/"
for name, path in {
    "Serif": G + "ofl/cardo/Cardo-Regular.ttf", "Serif-B": G + "ofl/cardo/Cardo-Bold.ttf", "Serif-I": G + "ofl/cardo/Cardo-Italic.ttf",
    "Crim": G + "ofl/crimsontext/CrimsonText-Regular.ttf", "Crim-I": G + "ofl/crimsontext/CrimsonText-Italic.ttf",
    "Crim-SB": G + "ofl/crimsontext/CrimsonText-SemiBold.ttf",
    "Sans": G + "Poppins-Regular.ttf", "Sans-M": G + "Poppins-Medium.ttf", "Sans-B": G + "Poppins-Bold.ttf",
    "Sans-L": G + "Poppins-Light.ttf", "Display": G + "ofl/anton/Anton-Regular.ttf",
}.items():
    pdfmetrics.registerFont(TTFont(name, path))

W, H = letter
C = lambda h: HexColor("#" + h)


class Doc:
    def __init__(self, path, title, theme):
        self.c = canvas.Canvas(path, pagesize=letter)
        self.c.setTitle(title)
        self.c.setAuthor("")
        self.c.setCreator("")
        self.c.setProducer("")
        self.t = theme
        self.n = 0
        self.fid = 0

    # ---------- campos preenchíveis
    def text(self, x, y, w, h=16, name=None, size=10, multiline=False, line=True, align=0):
        self.fid += 1
        name = name or f"f{self.fid}"
        c = self.c
        if line and not multiline:
            c.setStrokeColor(C(self.t["line"]))
            c.setLineWidth(0.6)
            c.line(x, y, x + w, y)
        c.acroForm.textfield(name=name, x=x, y=y + 1, width=w, height=h, fontName="Helvetica", fontSize=size,
                             borderWidth=0, fillColor=None, textColor=C(self.t["ink"]),
                             fieldFlags="multiline" if multiline else "", forceBorder=False, maxlen=0)
        if align:
            pass

    def box(self, x, y, s=10, name=None):
        self.fid += 1
        self.c.acroForm.checkbox(name=name or f"c{self.fid}", x=x, y=y, size=s, buttonStyle="check",
                                 borderColor=C(self.t["accent"]), fillColor=white, textColor=C(self.t["ink"]),
                                 borderWidth=0.8, forceBorder=True)

    # ---------- desenho
    def page(self):
        if self.n:
            self.c.showPage()
        self.n += 1
        c = self.c
        c.setFillColor(C(self.t["paper"]))
        c.rect(0, 0, W, H, stroke=0, fill=1)

    def header(self, kicker, title, sub=None):
        c, t = self.c, self.t
        c.setFillColor(C(t["accent"]))
        c.setFont("Sans-M", 8.5)
        c.drawString(54, H - 58, " ".join(kicker.upper()))
        c.setFillColor(C(t["ink"]))
        c.setFont(t.get("title_font", "Serif"), 30)
        c.drawString(52, H - 92, title)
        if sub:
            c.setFont("Crim-I", 12.5)
            c.setFillColor(C(t["muted"]))
            c.drawString(54, H - 112, sub)
        c.setStrokeColor(C(t["accent"]))
        c.setLineWidth(1.2)
        c.line(54, H - 124, 54 + 46, H - 124)
        return H - 150

    def footer(self, text):
        c, t = self.c, self.t
        c.setFont("Sans", 7.5)
        c.setFillColor(C(t["muted"]))
        c.drawString(54, 30, text)
        c.drawRightString(W - 54, 30, str(self.n))

    def label(self, x, y, s, size=7.5, color=None):
        self.c.setFont("Sans-M", size)
        self.c.setFillColor(C(color or self.t["muted"]))
        self.c.drawString(x, y, s.upper())

    def table(self, top, cols, rows, row_h=22, prefill=None, head_bg=None, check_col=None):
        """cols: [(label, width)], rows: n; prefill: {row: {col: text}}; devolve o y final."""
        c, t = self.c, self.t
        x0 = 54
        tw = sum(w for _, w in cols)
        c.setFillColor(C(head_bg or t["band"]))
        c.roundRect(x0, top - 20, tw, 20, 4, stroke=0, fill=1)
        x = x0
        for lab, w in cols:
            c.setFont("Sans-M", 7.5)
            c.setFillColor(C(t["ink"]))
            c.drawString(x + 7, top - 13.5, lab.upper())
            x += w
        y = top - 20
        for r in range(rows):
            y -= row_h
            if r % 2 == 1:
                c.setFillColor(C(t["zebra"]))
                c.rect(x0, y, tw, row_h, stroke=0, fill=1)
            x = x0
            for j, (lab, w) in enumerate(cols):
                pre = (prefill or {}).get(r, {}).get(j)
                if check_col is not None and j == check_col:
                    self.box(x + w / 2 - 5, y + row_h / 2 - 5)
                elif pre:
                    c.setFont("Crim-SB", 10.5)
                    c.setFillColor(C(t["ink"]))
                    c.drawString(x + 7, y + row_h / 2 - 3.5, pre)
                else:
                    self.text(x + 5, y + 4, w - 10, row_h - 8, line=False, size=9)
                x += w
            c.setStrokeColor(C(t["line"]))
            c.setLineWidth(0.4)
            c.line(x0, y, x0 + tw, y)
        x = x0
        for _, w in cols[:-1]:
            x += w
            c.setStrokeColor(C(t["line"]))
            c.line(x, y, x, top - 20)
        return y

    def save(self):
        self.c.showPage()
        self.c.save()
