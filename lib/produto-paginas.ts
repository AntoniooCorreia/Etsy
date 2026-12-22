import { PDFDocument, PDFRawStream, StandardFonts, decodePDFRawStream, rgb, type PDFFont } from 'pdf-lib'
import type { Bloco, Documento } from './gemini-spec'

/**
 * Páginas de um produto imprimível, desenhadas por código a partir de dados (sem IA e sem browser).
 * O mesmo desenho serve para o PDF e para as imagens do anúncio: cada página é uma lista de retângulos e
 * linhas de texto já medidas, por isso a pré-visualização mostra exatamente o que o comprador recebe.
 */

export type Palette = { primary: string; accent: string; soft: string }
export const PALETTES = {
  petroleo: { primary: '#265B66', accent: '#E3B517', soft: '#EEF4F4' },
  floresta: { primary: '#2F5D50', accent: '#E9A23B', soft: '#EEF4F0' },
  noite: { primary: '#27345C', accent: '#F0A6A0', soft: '#EFF1F7' },
  terracota: { primary: '#8A4B38', accent: '#E8B66B', soft: '#F8F1EC' },
  ameixa: { primary: '#5B3A5E', accent: '#E3B7C8', soft: '#F5F0F5' },
} as const satisfies Record<string, Palette>
export type PaletteName = keyof typeof PALETTES

export const SIZES = { letter: { w: 612, h: 792, label: 'US Letter' }, a4: { w: 595.28, h: 841.89, label: 'A4' } } as const
export type SizeName = keyof typeof SIZES

type Rect = { k: 'rect'; x: number; y: number; w: number; h: number; fill?: string; stroke?: string }
type Text = { k: 'text'; x: number; y: number; size: number; bold: boolean; color: string; text: string }
/** Coordenadas em pontos, com a origem no canto superior esquerdo; o y do texto é a linha de base. */
export type Page = { w: number; h: number; ops: (Rect | Text)[] }

const INK = '#23302F'
const MUTED = '#6C726F'
const RULE = '#C9CFCC'
const M = 48
const TOP = 104
const BOTTOM = 56
export const MAX_PAGES = 40

/** As fontes do PDF só têm o alfabeto latino ocidental: troca o que tem equivalente e tira o resto. */
export function latin(s: string) {
  return s
    .replace(/[‘’‚′]/g, "'").replace(/[“”„″]/g, '"').replace(/[‐‑‒–—−]/g, '-').replace(/…/g, '...').replace(/[•●▪]/g, '-')
    .replace(/[^\x20-\x7e\xa0-\xff€\n]/g, '')
}

type Fonts = { reg: PDFFont; bold: PDFFont }

export function wrap(text: string, font: PDFFont, size: number, max: number): string[] {
  const fits = (s: string) => font.widthOfTextAtSize(s, size) <= max
  const out: string[] = []
  for (const para of latin(text).split('\n')) {
    let line = ''
    for (let word of para.split(/\s+/).filter(Boolean)) {
      // uma palavra maior do que a linha parte-se, em vez de sair da página
      while (!fits(word)) {
        let n = word.length - 1
        while (n > 1 && !fits(word.slice(0, n))) n--
        if (line) out.push(line)
        line = ''
        out.push(word.slice(0, n))
        word = word.slice(n)
      }
      const next = line ? `${line} ${word}` : word
      if (fits(next)) line = next
      else {
        out.push(line)
        line = word
      }
    }
    if (line) out.push(line)
  }
  return out
}

const CONT: Record<string, string> = { en: 'continued', pt: 'continuação', es: 'continuación' }

function layout(doc: Documento, name: string, lang: string, size: SizeName, p: Palette, f: Fonts): Page[] {
  const { w, h } = SIZES[size]
  const inner = w - 2 * M
  const pages: Page[] = []
  let page!: Page
  let y = 0
  const rect = (x: number, yy: number, ww: number, hh: number, o: { fill?: string; stroke?: string }) => page.ops.push({ k: 'rect', x, y: yy, w: ww, h: hh, ...o })
  const text = (x: number, yy: number, t: string, sz: number, o: { bold?: boolean; color?: string } = {}) =>
    page.ops.push({ k: 'text', x, y: yy, size: sz, bold: !!o.bold, color: o.color ?? INK, text: t })
  const blank = () => {
    if (pages.length >= MAX_PAGES) throw new Error(`O documento passa de ${MAX_PAGES} páginas.`)
    page = { w, h, ops: [] }
    pages.push(page)
  }

  // folha de rosto
  blank()
  rect(0, 0, w, h, { fill: p.primary })
  rect(M, h * 0.3, 72, 6, { fill: p.accent })
  y = h * 0.3 + 54
  for (const l of wrap(doc.titulo, f.bold, 38, inner)) {
    text(M, y, l, 38, { bold: true, color: '#FFFFFF' })
    y += 45
  }
  y += 4
  for (const l of wrap(doc.subtitulo, f.reg, 17, inner)) {
    text(M, y, l, 17, { color: '#FFFFFF' })
    y += 24
  }
  if (y > h - 60) throw new Error('O título da folha de rosto não cabe na página.')

  for (const pg of doc.paginas) {
    const start = (cont: boolean) => {
      blank()
      rect(0, 0, w, 76, { fill: p.primary })
      rect(0, 76, w, 4, { fill: p.accent })
      const title = cont ? `${pg.titulo} (${CONT[lang] ?? CONT.en})` : pg.titulo
      const sz = [24, 20, 17, 14].find((s) => wrap(title, f.bold, s, inner).length === 1) ?? 12
      text(M, 47, wrap(title, f.bold, sz, inner)[0], sz, { bold: true, color: '#FFFFFF' })
      y = TOP
    }
    const need = (hh: number) => {
      if (y + hh > h - BOTTOM) start(true)
    }
    const lines = (t: string, sz: number, x = M, width = inner, o: { bold?: boolean; color?: string } = {}) => {
      for (const l of wrap(t, o.bold ? f.bold : f.reg, sz, width)) {
        need(sz * 1.4)
        text(x, y + sz, l, sz, o)
        y += sz * 1.4
      }
    }

    start(false)
    if (pg.subtitulo) {
      lines(pg.subtitulo, 12, M, inner, { color: MUTED })
      y += 10
    }
    for (const [bi, b] of pg.blocos.entries()) {
      if (b.titulo) {
        need(60) // um título nunca fica sozinho no fundo da página
        lines(b.titulo, 14, M, inner, { bold: true, color: p.primary })
        y += 4
      }
      drawBlock(b, bi === pg.blocos.length - 1)
      y += 16
    }

    function drawBlock(b: Bloco, last: boolean) {
      switch (b.tipo) {
        case 'texto':
          return lines(b.texto!, 11.5)
        case 'nota': {
          const ls = wrap(b.texto!, f.reg, 11.5, inner - 32)
          // uma nota maior do que uma página segue como texto normal
          if (ls.length * 16 + 22 > h - BOTTOM - TOP) return lines(b.texto!, 11.5)
          need(ls.length * 16 + 22)
          rect(M, y, inner, ls.length * 16 + 22, { fill: p.soft })
          rect(M, y, 5, ls.length * 16 + 22, { fill: p.accent })
          ls.forEach((l, i) => text(M + 18, y + 23 + i * 16, l, 11.5))
          y += ls.length * 16 + 22
          return
        }
        case 'lista':
        case 'checklist':
          for (const item of b.itens!) {
            const ls = wrap(item, f.reg, 11.5, inner - 26)
            ls.forEach((l, i) => {
              need(i ? 16 : 22)
              if (i === 0) {
                if (b.tipo === 'checklist') rect(M + 1, y + 2, 12, 12, { stroke: p.primary })
                else rect(M + 5, y + 6, 4.5, 4.5, { fill: p.accent })
              }
              text(M + 26, y + 12, l, 11.5)
              y += 16
            })
            y += 6
          }
          return
        case 'escrever':
          for (let i = 0; i < b.linhas_vazias!; i++) {
            need(28)
            rect(M, y + 24, inner, 0.8, { fill: RULE })
            y += 28
          }
          return
        case 'caixas': {
          const cols = b.itens!.length === 1 ? 1 : b.itens!.length <= 4 || b.itens!.length % 3 ? 2 : 3
          const gap = 12
          const bw = (inner - gap * (cols - 1)) / cols
          const rows = Array.from({ length: Math.ceil(b.itens!.length / cols) }, (_, r) => b.itens!.slice(r * cols, (r + 1) * cols).map((t) => wrap(t, f.bold, 11, bw - 20)))
          const heights = rows.map((row) => Math.max(...row.map((l) => l.length)) * 15 + 96)
          // no fim da página, as caixas crescem até a encher
          const free = h - BOTTOM - y - heights.reduce((a, x) => a + x + gap, 0)
          const grow = last && free > 0 ? free / rows.length : 0
          for (const [r, row] of rows.entries()) {
            const bh = heights[r] + grow
            need(bh + gap - 0.01)
            row.forEach((ls, c) => {
              const x = M + c * (bw + gap)
              rect(x, y, bw, bh, { stroke: p.primary })
              ls.forEach((l, j) => text(x + 10, y + 19 + j * 15, l, 11, { bold: true, color: p.primary }))
            })
            y += bh + gap
          }
          return
        }
        case 'tabela': {
          const cols = b.colunas!
          const n = cols.length
          // largura pelo conteúdo, sem deixar nenhuma coluna ficar com menos de metade da média
          const want = cols.map((c, i) => Math.max(...[c, ...(b.linhas ?? []).map((r) => r[i] ?? '')].map((t) => Math.min(latin(t).length, 40)), 4))
          const floor = inner / n / 2
          const spare = inner - floor * n
          const total = want.reduce((a, x) => a + x, 0)
          const cw = want.map((x) => floor + (spare * x) / total)
          const sz = n > 5 ? 9 : 10.5
          const draw = (cells: string[], head: boolean, zebra: boolean) => {
            const ls = cells.map((c, i) => wrap(c, head ? f.bold : f.reg, sz, cw[i] - 14))
            const rh = Math.max(24, Math.max(...ls.map((l) => l.length)) * (sz + 3.5) + 11)
            if (y + rh > h - BOTTOM) {
              start(true)
              if (!head) draw(cols, true, false)
            }
            let x = M
            ls.forEach((l, i) => {
              rect(x, y, cw[i], rh, { fill: head ? p.primary : zebra ? p.soft : '#FFFFFF', stroke: RULE })
              l.forEach((t, j) => text(x + 7, y + 7 + sz * 0.85 + j * (sz + 3.5), t, sz, { bold: head, color: head ? '#FFFFFF' : INK }))
              x += cw[i]
            })
            y += rh
          }
          // o cabeçalho nunca fica sozinho no fundo da página
          need(56)
          draw(cols, true, false)
          const rows = [...(b.linhas ?? []).map((r) => cols.map((_, i) => r[i] ?? '')), ...Array.from({ length: b.linhas_vazias ?? 0 }, () => cols.map(() => ''))]
          rows.forEach((r, i) => draw(r, false, i % 2 === 1))
          return
        }
      }
    }
  }

  pages.forEach((pg, i) => {
    if (i === 0) return
    page = pg
    text(M, h - 26, wrap(name, f.reg, 8.5, inner - 60)[0] ?? '', 8.5, { color: MUTED })
    const num = `${i + 1} / ${pages.length}`
    text(w - M - f.reg.widthOfTextAtSize(num, 8.5), h - 26, num, 8.5, { color: MUTED })
  })
  return pages
}

const hex = (c: string) => rgb(parseInt(c.slice(1, 3), 16) / 255, parseInt(c.slice(3, 5), 16) / 255, parseInt(c.slice(5, 7), 16) / 255)

/** Desenha as páginas e devolve o PDF já verificado (reaberto e comparado com o que se desenhou). */
export async function buildPages(doc: Documento, o: { name: string; lang: string; size: SizeName; palette: Palette }): Promise<{ pages: Page[]; pdf: Uint8Array }> {
  const out = await PDFDocument.create()
  out.setTitle(latin(o.name))
  out.setAuthor('')
  out.setCreator('')
  out.setProducer('')
  const f = { reg: await out.embedFont(StandardFonts.Helvetica), bold: await out.embedFont(StandardFonts.HelveticaBold) }
  const pages = layout(doc, o.name, o.lang, o.size, o.palette, f)
  for (const p of pages) {
    const pg = out.addPage([p.w, p.h])
    for (const op of p.ops) {
      if (op.k === 'rect') {
        pg.drawRectangle({
          x: op.x, y: p.h - op.y - op.h, width: op.w, height: op.h,
          ...(op.fill ? { color: hex(op.fill) } : {}), ...(op.stroke ? { borderColor: hex(op.stroke), borderWidth: 0.9 } : {}),
        })
      } else pg.drawText(op.text, { x: op.x, y: p.h - op.y, size: op.size, font: op.bold ? f.bold : f.reg, color: hex(op.color) })
    }
  }
  const pdf = await out.save()
  const problems = await checkPdf(pdf, pages)
  if (problems.length) throw new Error(`PDF reprovado na validação: ${problems.join('; ')}`)
  return { pages, pdf }
}

/** Reabre o PDF e confere n.º de páginas, tamanho de cada uma e o texto, página a página. */
export async function checkPdf(bytes: Uint8Array, expected: Page[]): Promise<string[]> {
  const doc = await PDFDocument.load(bytes)
  const got = doc.getPages()
  if (got.length !== expected.length) return [`esperava ${expected.length} páginas, tem ${got.length}`]
  const problems: string[] = []
  got.forEach((pg, i) => {
    const e = expected[i]
    if (Math.abs(pg.getWidth() - e.w) > 0.5 || Math.abs(pg.getHeight() - e.h) > 0.5) problems.push(`página ${i + 1}: tamanho errado`)
    const want = e.ops.filter((o): o is Text => o.k === 'text').map((o) => o.text)
    const have = pageText(doc, i)
    if (want.length !== have.length || want.some((t, j) => t !== have[j])) problems.push(`página ${i + 1}: o texto não confere`)
  })
  return problems
}

// só o "€" sai do Latin-1 na codificação das fontes do PDF (WinAnsi)
const winAnsi = (h: string) => Buffer.from(h, 'hex').toString('latin1').replace(/\x80/g, '€')

/** Texto de uma página, lido do próprio ficheiro. */
function pageText(doc: PDFDocument, i: number): string[] {
  const contents = doc.getPage(i).node.normalizedEntries().Contents
  const out: string[] = []
  for (let k = 0; k < (contents?.size() ?? 0); k++) {
    const s = contents!.lookup(k)
    if (!(s instanceof PDFRawStream)) continue
    const src = Buffer.from(decodePDFRawStream(s).decode()).toString('latin1')
    for (const m of src.matchAll(/<([0-9A-Fa-f]*)>\s*Tj/g)) out.push(winAnsi(m[1]))
  }
  return out
}
