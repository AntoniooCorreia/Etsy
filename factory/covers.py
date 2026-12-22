"""Sistema visual das imagens do anúncio (2000×1500, 4:3) — lote 2.

Mesma linguagem em todos os produtos; só mudam as cores e os textos:
 01 capa: fundo escuro em gradiente, título enorme com palavra em destaque, portátil + telemóvel
    com o produto real, cartões flutuantes com números reais, selos.
 02 o que está incluído: grelha de separadores com miniaturas reais.
 03 dashboard em destaque com chamadas.
 04 funcionalidade-chave num tablet.
 05 como funciona + compatibilidade + entrega.
"""
import math
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

W, H = 2000, 1500
# O Etsy também recorta a capa em quadrado (x 250–1750): o conteúdo da capa é desenhado numa tela
# maior e reduzido, para textos, cartões e dispositivos caberem todos dentro desse quadrado.
COVER_SCALE = 0.78
EDGE = 60  # margem mínima à direita dos cartões, nas coordenadas da capa
FD = "/usr/share/fonts/opentype/inter/"
BLACK, XB, BOLD, SEMI, MED, REG = (FD + f"Inter-{w}.otf" for w in ("Black", "ExtraBold", "Bold", "SemiBold", "Medium", "Regular"))


def f(path, size):
    return ImageFont.truetype(path, size)


def fitf(d, path, size, text, width, least=14):
    """Fonte no tamanho pedido, ou no maior que faça `text` caber em `width`."""
    while size > least and d.textlength(text, font=f(path, size)) > width:
        size -= 1
    return f(path, size)


def rgb(h, a=None):
    t = tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))
    return t + (a,) if a is not None else t


def mixc(c1, c2, t):
    return tuple(round(a + (b - a) * t) for a, b in zip(c1, c2))


def trim(img, pad=0):
    img = img.convert("RGB")
    bg = Image.new("RGB", img.size, (255, 255, 255))
    box = ImageChops.difference(img, bg).getbbox()
    if not box:
        return img
    return img.crop((max(0, box[0] - pad), max(0, box[1] - pad), min(img.width, box[2] + pad), min(img.height, box[3] + pad)))


def crop_frac(img, x0, y0, x1, y1):
    return img.crop((int(img.width * x0), int(img.height * y0), int(img.width * x1), int(img.height * y1)))


def gradient_bg(P, dark=0.45, glow=None):
    """Gradiente diagonal + brilho suave do acento + pontos discretos."""
    base = rgb(P)
    deep = mixc(base, (0, 0, 0), dark)
    img = Image.new("RGB", (W, H), deep)
    px = img.load()
    for y in range(0, H, 2):
        for x in range(0, W, 2):
            t = (x / W * 0.55 + (H - y) / H * 0.45)
            c = mixc(deep, mixc(base, (255, 255, 255), 0.06), t)
            px[x, y] = c
            if x + 1 < W:
                px[x + 1, y] = c
            if y + 1 < H:
                px[x, y + 1] = c
                if x + 1 < W:
                    px[x + 1, y + 1] = c
    if glow:
        g = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        gd = ImageDraw.Draw(g)
        for (cx, cy, r, a) in glow["spots"]:
            gd.ellipse([cx - r, cy - r, cx + r, cy + r], fill=rgb(glow["color"], a))
        g = g.filter(ImageFilter.GaussianBlur(160))
        img = Image.alpha_composite(img.convert("RGBA"), g).convert("RGB")
    d = ImageDraw.Draw(img)
    dot = mixc(base, (255, 255, 255), 0.16)
    for y in range(40, H, 46):
        for x in range(40, W, 46):
            d.ellipse([x - 1.5, y - 1.5, x + 1.5, y + 1.5], fill=dot)
    return img


def shadow(canvas, box, radius=28, blur=40, offset=(0, 26), alpha=120):
    x0, y0, x1, y1 = box
    pad = blur * 3
    sh = Image.new("RGBA", (x1 - x0 + pad * 2, y1 - y0 + pad * 2), (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle([pad, pad, pad + x1 - x0, pad + y1 - y0], radius, fill=(0, 0, 0, alpha))
    sh = sh.filter(ImageFilter.GaussianBlur(blur))
    canvas.alpha_composite(sh, (x0 - pad + offset[0], y0 - pad + offset[1]))


def rounded(img, r):
    m = Image.new("L", img.size, 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, img.width - 1, img.height - 1], r, fill=255)
    out = Image.new("RGBA", img.size, (0, 0, 0, 0))
    out.paste(img, (0, 0), m)
    return out


def fit(img, w, h):
    """Escala para preencher w×h e corta (ancorado ao topo-esquerda)."""
    s = max(w / img.width, h / img.height)
    im = img.resize((math.ceil(img.width * s), math.ceil(img.height * s)), Image.LANCZOS)
    return im.crop((0, 0, w, h))


def fitw(img, w, h):
    """Escala pela largura; corta em baixo ou completa com branco."""
    s = w / img.width
    im = img.convert("RGB").resize((w, max(1, round(img.height * s))), Image.LANCZOS)
    out = Image.new("RGB", (w, h), (255, 255, 255))
    out.paste(im.crop((0, 0, w, min(h, im.height))), (0, 0))
    return out


def laptop(canvas, shot, x, y, w):
    """Portátil: ecrã com moldura escura + base. Devolve a caixa do ecrã."""
    sw = w
    sh_ = int(w * 0.625)
    bez = int(w * 0.022)
    shadow(canvas, (x, y, x + sw, y + sh_ + int(w * 0.05)), radius=30, blur=45, alpha=150)
    d = ImageDraw.Draw(canvas)
    d.rounded_rectangle([x, y, x + sw, y + sh_], radius=int(w * 0.025), fill=(22, 24, 29))
    d.rounded_rectangle([x + 2, y + 2, x + sw - 2, y + sh_ - 2], radius=int(w * 0.024), outline=(70, 74, 84), width=2)
    inner = (x + bez, y + bez, x + sw - bez, y + sh_ - bez)
    scr = fit(shot, inner[2] - inner[0], inner[3] - inner[1])
    canvas.paste(scr, inner[:2])
    cam = x + sw // 2
    d.ellipse([cam - 5, y + bez // 2 - 5, cam + 5, y + bez // 2 + 5], fill=(60, 64, 72))
    base_h = int(w * 0.035)
    d.polygon([(x - int(w * 0.06), y + sh_), (x + sw + int(w * 0.06), y + sh_),
               (x + sw + int(w * 0.04), y + sh_ + base_h), (x - int(w * 0.04), y + sh_ + base_h)], fill=(196, 200, 208))
    d.rectangle([x - int(w * 0.06), y + sh_, x + sw + int(w * 0.06), y + sh_ + 6], fill=(220, 224, 230))
    d.rounded_rectangle([cam - int(w * 0.08), y + sh_, cam + int(w * 0.08), y + sh_ + 12], 6, fill=(170, 174, 182))
    return inner


def device(canvas, shot, x, y, w, h, radius=40, bezel=18, color=(18, 20, 24)):
    """Tablet / telemóvel genérico."""
    shadow(canvas, (x, y, x + w, y + h), radius=radius, blur=40, alpha=150)
    d = ImageDraw.Draw(canvas)
    d.rounded_rectangle([x, y, x + w, y + h], radius, fill=color)
    d.rounded_rectangle([x + 2, y + 2, x + w - 2, y + h - 2], radius - 2, outline=(78, 82, 92), width=2)
    iw, ih = w - 2 * bezel, h - 2 * bezel
    scr = rounded(fit(shot, iw, ih).convert("RGB"), max(8, radius - bezel))
    canvas.alpha_composite(scr, (x + bezel, y + bezel))
    return (x + bezel, y + bezel, x + w - bezel, y + h - bezel)


def window(canvas, shot, x, y, w, h, title=""):
    """Janela de browser clara com 3 pontos."""
    shadow(canvas, (x, y, x + w, y + h), radius=22, blur=40, alpha=110)
    d = ImageDraw.Draw(canvas)
    d.rounded_rectangle([x, y, x + w, y + h], 22, fill=(255, 255, 255))
    bar = 54
    d.rounded_rectangle([x, y, x + w, y + bar + 22], 22, fill=(238, 240, 244))
    d.rectangle([x, y + bar, x + w, y + bar + 22], fill=(255, 255, 255))
    for i, c in enumerate(((255, 95, 87), (254, 188, 46), (40, 200, 64))):
        d.ellipse([x + 26 + i * 30, y + 19, x + 44 + i * 30, y + 37], fill=c)
    if title:
        d.rounded_rectangle([x + w // 2 - 260, y + 12, x + w // 2 + 260, y + 42], 15, fill=(255, 255, 255))
        tw = d.textlength(title, font=f(MED, 20))
        d.text((x + w // 2 - tw / 2, y + 15), title, font=f(MED, 20), fill=(110, 116, 128))
    scr = fitw(shot, w - 4, h - bar - 4)
    m = Image.new("L", scr.size, 0)
    ImageDraw.Draw(m).rounded_rectangle([0, -30, scr.width, scr.height - 1], 20, fill=255)
    canvas.paste(scr, (x + 2, y + bar + 2), m)


def sheet(canvas, img, cx, cy, h, angle=0):
    """Folha impressa (retrato) rodada, com sombra, centrada em (cx, cy)."""
    im = img.convert("RGB")
    w = int(h * im.width / im.height)
    im = im.resize((w, h), Image.LANCZOS)
    pad = 60
    layer = Image.new("RGBA", (w + pad * 2, h + pad * 2), (0, 0, 0, 0))
    sh = Image.new("RGBA", layer.size, (0, 0, 0, 0))
    ImageDraw.Draw(sh).rectangle([pad + 6, pad + 18, pad + w + 6, pad + h + 18], fill=(0, 0, 0, 120))
    sh = sh.filter(ImageFilter.GaussianBlur(22))
    layer.alpha_composite(sh)
    layer.paste(im, (pad, pad))
    ImageDraw.Draw(layer).rectangle([pad, pad, pad + w - 1, pad + h - 1], outline=(0, 0, 0, 28), width=2)
    layer = layer.rotate(angle, resample=Image.BICUBIC, expand=True)
    canvas.alpha_composite(layer, (int(cx - layer.width / 2), int(cy - layer.height / 2)))


def chip(canvas, x, y, label, value, P, A, dark=False, w=None, right=None, maxw=460):
    """Cartão flutuante com um número real. Nunca passa de `right`: encolhe a letra e recua."""
    d = ImageDraw.Draw(canvas)
    fv, fl = fitf(d, BLACK, 58, value, maxw - 80), fitf(d, SEMI, 22, label.upper(), maxw - 80)
    w = w or int(max(d.textlength(value, font=fv), d.textlength(label.upper(), font=fl)) + 80)
    h = 140
    if right is not None:
        x = int(min(x, right - w))
    shadow(canvas, (x, y, x + w, y + h), radius=24, blur=28, alpha=110, offset=(0, 16))
    bg = rgb(P) if dark else (255, 255, 255)
    d.rounded_rectangle([x, y, x + w, y + h], 24, fill=bg)
    d.rounded_rectangle([x, y + 24, x + 10, y + h - 24], 5, fill=rgb(A))
    d.text((x + 38, y + 24), label.upper(), font=fl, fill=mixc(bg, (120, 126, 138) if not dark else (255, 255, 255), 0.85))
    d.text((x + 36, y + 54 + (58 - fv.size) // 2), value, font=fv, fill=rgb(A) if dark else rgb(P))
    return w


def pill(d, x, y, text, bg, fg, size=26, padx=26, pady=14, font_path=BOLD):
    ft = f(font_path, size)
    tw = d.textlength(text, font=ft)
    d.rounded_rectangle([x, y, x + tw + padx * 2, y + size + pady * 2], (size + pady * 2) // 2, fill=bg)
    d.text((x + padx, y + pady - size * 0.08), text, font=ft, fill=fg)
    return x + tw + padx * 2


def pills(d, x, y, items, bg, fg, size, padx, pady, gap, width, font_path=BOLD):
    """Fila de selos: reduz a letra e o espaço até a fila caber em `width`."""
    total = lambda z: sum(d.textlength(t, font=f(font_path, z)) + 2 * padx * z / size for t in items) + gap * (len(items) - 1)
    z = size
    while z > 14 and total(z) > width:
        z -= 1
    for t in items:
        x = pill(d, x, y + (size - z) // 2, t, bg, fg, size=z, padx=int(padx * z / size), pady=pady, font_path=font_path) + gap


def check(d, x, y, A, P, s=38):
    d.ellipse([x, y, x + s, y + s], fill=rgb(A))
    d.line([(x + s * 0.27, y + s * 0.52), (x + s * 0.44, y + s * 0.69), (x + s * 0.74, y + s * 0.33)], fill=rgb(P), width=max(4, s // 8))


def headline(d, x, y, lines, accent_word, A, size=112, color=(255, 255, 255), lh=1.04, width=None):
    """Escreve o título linha a linha; a palavra em destaque vai na cor de acento."""
    if width:
        size = min(fitf(d, BLACK, size, line, width).size for line in lines)
    ft = f(BLACK, size)
    for line in lines:
        cx = x
        for word in line.split(" "):
            col = rgb(A) if word.strip(",.").lower() in accent_word else color
            d.text((cx, y), word, font=ft, fill=col)
            cx += d.textlength(word + " ", font=ft)
        y += int(size * lh)
    return y


# ===================================================================== imagens
def cover(out, s, pages):
    P, A = s["P"], s["A"]
    c = gradient_bg(P, glow=dict(color=A, spots=[(1500, 520, 420, 70), (300, 1300, 380, 40)])).convert("RGBA")
    # desenha à escala 1 numa tela maior e reduz no fim: tudo fica dentro do recorte quadrado
    c = c.resize((round(W / COVER_SCALE), round(H / COVER_SCALE)), Image.LANCZOS)
    ox, oy = (c.width - (W + 80)) // 2, (c.height - H) // 2
    d = ImageDraw.Draw(c)
    x = ox + 100
    # largura do texto até às folhas, ou até ao portátil (título) e ao telemóvel (linhas e pontos)
    wide, narrow = (730, 730) if s.get("paper") else (790, 690)
    kick = s["kicker"].upper()
    pill(d, x, oy + 96, kick, rgb(A), rgb(P), size=fitf(d, BOLD, 26, kick, wide - 52).size)
    y = headline(d, x, oy + 186, s["headline"], s["accent"], A, size=s.get("hsize", 112), width=wide)
    y += 48
    fs = f(MED, min(fitf(d, MED, 36, t, narrow).size for t in s["sub"]))
    fb = f(SEMI, min(fitf(d, SEMI, 34, t, narrow - 60).size for t in s["bullets"]))
    for line in s["sub"]:
        d.text((x, y), line, font=fs, fill=mixc(rgb(P), (255, 255, 255), 0.8))
        y += 50
    y += 34
    for b in s["bullets"]:
        check(d, x, y + 4, A, P)
        d.text((x + 60, y + (34 - fb.size) // 2), b, font=fb, fill=(255, 255, 255))
        y += 64
    if s.get("paper"):
        # folhas impressas empilhadas (produtos PDF / imprimíveis)
        a, b, cpage = s["cover_pages"]
        sheet(c, pages[a], ox + 1250, oy + 760, 900, angle=8)
        sheet(c, pages[b], ox + 1690, oy + 700, 900, angle=-6)
        sheet(c, pages[cpage], ox + 1460, oy + 820, 980, angle=1)
    else:
        # dispositivos
        dash = trim(pages[2])
        lap = laptop(c, crop_frac(dash, 0, 0, 1, 0.62), ox + 930, oy + 250, 990)
        side_shot = trim(pages[s.get("phone_page", 3)])
        device(c, crop_frac(side_shot, 0, 0, 0.42, 1), ox + 820, oy + 690, 330, 640, radius=46, bezel=14)
    # cartões com números reais
    for i, (lab, val, dark) in enumerate(s["chips"]):
        chip(c, ox + [1560, 1220, 1590][i], oy + [150, 1040, 860][i], lab, val, P, A, dark=dark, right=ox + W - EDGE)
    # rodapé: selos
    pills(d, x, oy + H - 130, s.get("badges", ("EXCEL", "GOOGLE SHEETS", "INSTANT DOWNLOAD")),
          mixc(rgb(P), (255, 255, 255), 0.12), (255, 255, 255), 24, 24, 14, 16, 1780)
    c = c.resize((W, H), Image.LANCZOS)
    c.convert("RGB").save(out, quality=93)


def inside(out, s, pages):
    P, A = s["P"], s["A"]
    c = gradient_bg(P, dark=0.55, glow=dict(color=A, spots=[(1700, 200, 300, 50)])).convert("RGBA")
    d = ImageDraw.Draw(c)
    pill(d, 100, 80, "WHAT'S INSIDE", rgb(A), rgb(P), size=24)
    headline(d, 100, 150, [s["inside_title"]], s["accent"], A, size=78, width=W - 200)
    cols, rows = 3, 2
    gx, gy, gw, gh, gap = 100, 300, 580, 520, 30
    for i, (pg, name, desc) in enumerate(s["tabs"][:6]):
        cx = gx + (i % cols) * (gw + gap)
        cy = gy + (i // cols) * (gh + gap)
        shadow(c, (cx, cy, cx + gw, cy + gh), radius=26, blur=26, alpha=120, offset=(0, 14))
        d.rounded_rectangle([cx, cy, cx + gw, cy + gh], 26, fill=(255, 255, 255))
        shot = trim(pages[pg])
        th = fit(crop_frac(shot, *s.get("inside_crop", (0, 0, 0.62, 0.5))), gw - 32, 300)
        c.alpha_composite(rounded(th, 16), (cx + 16, cy + 16))
        d.rounded_rectangle([cx + 26, cy + 336, cx + 26 + 8, cy + 380], 4, fill=rgb(A) if A != "FFFFFF" else rgb(P))
        d.text((cx + 50, cy + 334), name, font=fitf(d, XB, 40, name, gw - 76), fill=rgb(P))
        lines = wrap(d, desc, f(REG, 27), gw - 76)
        for j, ln in enumerate(lines[:3]):
            d.text((cx + 50, cy + 394 + j * 36), ln, font=f(REG, 27), fill=(88, 94, 106))
    c.convert("RGB").save(out, quality=93)


def wrap(d, text, ft, width):
    words, lines, cur = text.split(), [], ""
    for w_ in words:
        t = (cur + " " + w_).strip()
        if d.textlength(t, font=ft) > width and cur:
            lines.append(cur)
            cur = w_
        else:
            cur = t
    if cur:
        lines.append(cur)
    return lines


def spotlight(out, s, pages, page, title, kicker, points, crop=(0, 0, 1, 0.62), light=True):
    """Ecrã grande numa janela + 3 pontos numerados."""
    P, A = s["P"], s["A"]
    if light:
        c = Image.new("RGBA", (W, H), mixc(rgb(P), (255, 255, 255), 0.94) + (255,))
        d = ImageDraw.Draw(c)
        d.rectangle([0, 0, W, 10], fill=rgb(A))
        tcol, kbg, kfg, body = rgb(P), rgb(P), (255, 255, 255), (70, 76, 88)
    else:
        c = gradient_bg(P, dark=0.5, glow=dict(color=A, spots=[(200, 1300, 360, 50)])).convert("RGBA")
        d = ImageDraw.Draw(c)
        tcol, kbg, kfg, body = (255, 255, 255), rgb(A), rgb(P), mixc(rgb(P), (255, 255, 255), 0.82)
    pill(d, 100, 80, kicker.upper(), kbg, kfg, size=24)
    headline(d, 100, 150, [title], s["accent"], A if not light else s.get("A_on_light", P), size=74, color=tcol, width=W - 200)
    full = trim(pages[page])
    x0, y0, x1 = crop[0], crop[1], crop[2]
    ww, wh = 1260, 1110
    aspect = (ww - 4) / (wh - 58)
    y1 = min(1.0, y0 + (x1 - x0) * full.width / aspect / full.height)
    if full.height > full.width and crop[3] > y1:
        # folha retrato: o pedido (crop[3]) não cabe pela largura, por isso mostra-se inteiro, centrado,
        # em vez de cortar o fundo da folha (onde estão os totais das faturas e orçamentos)
        part = crop_frac(full, x0, y0, x1, min(1.0, crop[3]))
        pad = part.height // 40
        shot = Image.new("RGB", (round((part.height + 2 * pad) * aspect), part.height + 2 * pad), mixc(rgb(P), (255, 255, 255), 0.88))
        shot.paste(part, ((shot.width - part.width) // 2, pad))
    else:
        shot = crop_frac(full, x0, y0, x1, y1)
    window(c, shot, 100, 290, ww, wh, title=s["file_title"])
    y = 330
    for i, (h_, t) in enumerate(points):
        bx = 1430
        d.rounded_rectangle([bx, y, bx + 64, y + 64], 18, fill=rgb(A) if not light else rgb(P))
        num = str(i + 1)
        d.text((bx + 32 - d.textlength(num, font=f(BLACK, 36)) / 2, y + 10), num, font=f(BLACK, 36), fill=rgb(P) if not light else rgb(A))
        d.text((bx, y + 86), h_, font=fitf(d, XB, 40, h_, W - 60 - bx), fill=tcol)
        for j, ln in enumerate(wrap(d, t, f(REG, 29), 470)[:4]):
            d.text((bx, y + 140 + j * 40), ln, font=f(REG, 29), fill=body)
        y += 350
    c.convert("RGB").save(out, quality=93)


def how(out, s, pages):
    P, A = s["P"], s["A"]
    c = gradient_bg(P, dark=0.5, glow=dict(color=A, spots=[(1000, 1500, 500, 60)])).convert("RGBA")
    d = ImageDraw.Draw(c)
    pill(d, 100, 80, "HOW IT WORKS", rgb(A), rgb(P), size=24)
    headline(d, 100, 150, ["Ready in 2 minutes"], ["2", "minutes"], A, size=84)
    steps = s.get("how_steps") or [("Download", "Get the PDF from your Etsy purchases. It has two buttons."),
                                   ("Open", "Make your own Google Sheets copy in one click, or download the Excel file."),
                                   ("Track", s["how_track"])]
    x0, y0, w, h, gap = 100, 340, 580, 470, 30
    for i, (t, b) in enumerate(steps):
        x = x0 + i * (w + gap)
        shadow(c, (x, y0, x + w, y0 + h), radius=28, blur=26, alpha=110, offset=(0, 14))
        d.rounded_rectangle([x, y0, x + w, y0 + h], 28, fill=(255, 255, 255))
        d.text((x + 44, y0 + 30), f"0{i + 1}", font=f(BLACK, 110), fill=mixc(rgb(A), (255, 255, 255), 0.0) if A not in ("FFFFFF",) else rgb(P))
        d.text((x + 44, y0 + 180), t, font=f(XB, 52), fill=rgb(P))
        for j, ln in enumerate(wrap(d, b, f(REG, 30), w - 88)[:4]):
            d.text((x + 44, y0 + 260 + j * 42), ln, font=f(REG, 30), fill=(88, 94, 106))
    y = 880
    d.text((100, y), "WORKS WITH", font=f(BOLD, 26), fill=mixc(rgb(P), (255, 255, 255), 0.7))
    # até 40 px antes da miniatura do PDF (x=1430)
    pills(d, 100, y + 46, s.get("works_with", ("Microsoft Excel 2010+", "Google Sheets (free)", "Windows · Mac · iPad · Web")),
          (255, 255, 255), rgb(P), 30, 30, 18, 18, 1290, font_path=SEMI)
    y2 = 1060
    d.text((100, y2), "INCLUDED", font=f(BOLD, 26), fill=mixc(rgb(P), (255, 255, 255), 0.7))
    for j, t in enumerate(s["included"]):
        yy = y2 + 50 + j * 58
        check(d, 100, yy + 2, A, P, s=34)
        d.text((152, yy), t, font=fitf(d, SEMI, 32, t, 1390 - 152), fill=(255, 255, 255))
    # mini pré-visualização do PDF de entrega à direita
    px, py, pw, ph = 1430, 900, 470, 500
    shadow(c, (px, py, px + pw, py + ph), radius=22, blur=30, alpha=130)
    d.rounded_rectangle([px, py, px + pw, py + ph], 22, fill=(243, 241, 234))
    d.text((px + 34, py + 34), "Thank you for", font=f(BLACK, 40), fill=rgb("265B66"))
    d.text((px + 34, py + 80), "your purchase!", font=f(BLACK, 40), fill=rgb("265B66"))
    for k, (hd, btn) in enumerate(s.get("delivery_buttons", (("OPEN IN GOOGLE SHEETS", "MAKE MY COPY"), ("DOWNLOAD FOR EXCEL", "DOWNLOAD XLSX")))[:2]):
        by = py + 160 + k * 160
        d.rounded_rectangle([px + 30, by, px + pw - 30, by + 140], 10, fill=(250, 249, 245), outline=rgb("E3B517"), width=3)
        d.rounded_rectangle([px + 30, by, px + pw - 30, by + 40], 10, fill=rgb("E3B517"))
        d.text((px + 46, by + 8), hd, font=fitf(d, XB, 20, hd, pw - 92), fill=rgb("265B66"))
        fb = fitf(d, BOLD, 20, btn, pw - 140)
        bw = max(250, d.textlength(btn, font=fb) + 40)  # o botão cresce com o texto, dentro da caixa
        d.rounded_rectangle([px + 50, by + 66, px + 50 + bw, by + 114], 6, fill=rgb("265B66"))
        d.text((px + 70, by + 78), btn, font=fb, fill=(245, 245, 239))
    c.convert("RGB").save(out, quality=93)


def render_all(s, pages, outdir):
    import os
    os.makedirs(outdir, exist_ok=True)
    cover(f"{outdir}/01-cover.jpg", s, pages)
    inside(f"{outdir}/02-whats-inside.jpg", s, pages)
    spotlight(f"{outdir}/03-dashboard.jpg", s, pages, s.get("dash_page", 2), s["dash_title"], s.get("dash_kicker", "Live dashboard"),
              s["dash_points"], crop=s.get("dash_crop", (0, 0, 1, 0.66)), light=True)
    sp = s["feature"]
    spotlight(f"{outdir}/04-feature.jpg", s, pages, sp["page"], sp["title"], sp["kicker"], sp["points"], crop=sp.get("crop", (0, 0, 1, 0.7)), light=False)
    how(f"{outdir}/05-how-it-works.jpg", s, pages)
