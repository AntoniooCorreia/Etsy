import { PDFDocument, PDFName, PDFString, StandardFonts, rgb, type PDFPage, type PDFFont } from 'pdf-lib'

/**
 * PDF de entrega (o ficheiro que o comprador descarrega no Etsy).
 * Mesmo desenho do modelo do Canva: fundo creme, títulos verde-petróleo,
 * duas caixas com cabeçalho amarelo e botões com links.
 */

const TEAL = rgb(0x26 / 255, 0x5b / 255, 0x66 / 255)
const CREAM = rgb(0xf3 / 255, 0xf1 / 255, 0xea / 255)
const PAPER = rgb(0xfa / 255, 0xf9 / 255, 0xf5 / 255)
const YELLOW = rgb(0xe3 / 255, 0xb5 / 255, 0x17 / 255)
const LIGHT = rgb(0xf5 / 255, 0xf5 / 255, 0xef / 255)

/** As fontes standard só têm WinAnsi: troca caracteres que não existem. */
const clean = (s: string) =>
  s
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/[^\x20-\x7e\xa0-\xff]/g, '')

/** Parte o texto em linhas que cabem em `max`. Uma palavra mais larga do que a linha é partida, nunca sai da página. */
function wrap(text: string, font: PDFFont, size: number, max: number) {
  const fits = (t: string) => font.widthOfTextAtSize(t, size) <= max
  const lines: string[] = []
  let line = ''
  for (let w of clean(text).split(/\s+/)) {
    const test = line ? `${line} ${w}` : w
    if (fits(test)) {
      line = test
      continue
    }
    if (line) lines.push(line)
    while (!fits(w)) {
      let n = w.length - 1
      while (n > 1 && !fits(w.slice(0, n))) n--
      lines.push(w.slice(0, n))
      w = w.slice(n)
    }
    line = w
  }
  if (line) lines.push(line)
  return lines
}

/** O maior tamanho em que o texto cabe numa linha. Se nem no mínimo couber, passa a várias linhas. */
function fit(text: string, font: PDFFont, size: number, min: number, max: number) {
  let s = size
  while (s > min && font.widthOfTextAtSize(clean(text), s) > max) s = Math.max(min, s - 0.5)
  return { size: s, lines: wrap(text, font, s, max) }
}

function link(page: PDFPage, doc: PDFDocument, x: number, y: number, w: number, h: number, url: string) {
  const annot = doc.context.obj({
    Type: 'Annot',
    Subtype: 'Link',
    Rect: [x, y, x + w, y + h],
    Border: [0, 0, 0],
    A: { Type: 'Action', S: 'URI', URI: PDFString.of(url) },
  })
  const ref = doc.context.register(annot)
  const existing = page.node.lookup(PDFName.of('Annots'))
  if (existing && 'push' in existing) (existing as unknown as { push: (r: unknown) => void }).push(ref)
  else page.node.set(PDFName.of('Annots'), doc.context.obj([ref]))
}

export type Deliverable = { label: string; sub?: string; button: string; url: string }

const DEFAULT_STEPS = [
  'Use the links above to get your files (make a copy, open the template or download).',
  'Follow the "Start Here" page or notes included in the product.',
  'Replace the example content with your own.',
]

const PAGE_W = 612
const PAGE_H = 792
const M = 46
const W = PAGE_W - M * 2
/** Abaixo desta linha só fica a nota de licença. */
const BOTTOM = 62

/**
 * PDF de entrega genérico: um bloco por entrega (Google Sheets, Excel, Canva, Notion, ZIP...).
 * `format` aparece por baixo do nome do produto (ex.: "Canva template").
 * Nada é cortado: o texto encolhe ou muda de linha, as caixas crescem com ele e, se não couber tudo, continua noutra página.
 */
export async function buildDeliveryPdf(opts: { productName: string; format?: string; items: Deliverable[]; steps?: string[] }) {
  // com pouco espaço, tenta primeiro as caixas mais baixas; só depois passa a duas páginas
  const roomy = opts.items.length <= 2 ? await draw(opts, false) : null
  const doc = roomy?.getPageCount() === 1 ? roomy : await draw(opts, true)
  return doc.save()
}

async function draw(opts: Parameters<typeof buildDeliveryPdf>[0], compact: boolean) {
  const doc = await PDFDocument.create()
  doc.setTitle(clean(`${opts.productName} - download links`))
  doc.setAuthor('')
  doc.setCreator('')
  doc.setProducer('')
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const reg = await doc.embedFont(StandardFonts.Helvetica)

  let page!: PDFPage
  let y = 0
  const newPage = () => {
    page = doc.addPage([PAGE_W, PAGE_H])
    page.drawRectangle({ x: 0, y: 0, width: PAGE_W, height: PAGE_H, color: CREAM })
    page.drawText("For personal use in your own business. Please don't share or resell this file or its links.", { x: M, y: 38, size: 10, font: reg, color: TEAL })
    y = PAGE_H - 70
  }
  /** Garante que os próximos `h` pontos, a contar de y, cabem na página. */
  const room = (h: number) => {
    if (y - h < BOTTOM) newPage()
  }
  newPage()

  y = PAGE_H - 48 - 50
  page.drawText('Thank you for', { x: M, y, size: 50, font: bold, color: TEAL })
  y -= 52
  page.drawText('your purchase!', { x: M, y, size: 50, font: bold, color: TEAL })

  y -= 40
  const title = (text: string) => {
    for (const l of wrap(text, bold, 21, W)) {
      room(6)
      page.drawText(l, { x: M, y, size: 21, font: bold, color: TEAL })
      y -= 26
    }
  }
  title(`${opts.productName}${opts.format ? ' -' : ''}`)
  if (opts.format) title(opts.format)
  y -= 4

  const bw = 300
  const box = (it: Deliverable) => {
    const label = fit(it.label.toUpperCase(), bold, compact ? 16 : 20, 12, W - 48)
    const button = fit(it.button.toUpperCase(), bold, 14, 9, bw - 24)
    const sub = it.sub ? wrap(it.sub, reg, compact ? 11 : 14, compact ? W - bw - 64 : W - 48) : []
    const labelStep = label.size + 4
    const subStep = compact ? 13 : 18
    const hh = (compact ? 36 : 48) + (label.lines.length - 1) * labelStep
    const bh = (compact ? 34 : 38) + (button.lines.length - 1) * 12
    // compacto: a nota fica ao lado do botão; senão, por cima dele
    const h = compact ? hh + Math.max(bh + 30, sub.length * subStep + 24) : hh + bh + 52 + Math.max(0, sub.length - 1) * subStep

    room(h)
    const top = y
    const bottom = top - h
    page.drawRectangle({ x: M, y: bottom, width: W, height: h, color: PAPER, borderColor: YELLOW, borderWidth: 2 })
    page.drawRectangle({ x: M, y: top - hh, width: W, height: hh, color: YELLOW })
    label.lines.forEach((l, i) => page.drawText(l, { x: M + 24, y: top - (compact ? 25 : 32) + ((compact ? 16 : 20) - label.size) / 3 - i * labelStep, size: label.size, font: bold, color: TEAL }))

    const bx = M + 24
    const by = bottom + (compact ? 14 : 18)
    page.drawRectangle({ x: bx, y: by, width: bw, height: bh, color: TEAL })
    button.lines.forEach((l, i) => page.drawText(l, { x: bx + (bw - bold.widthOfTextAtSize(l, button.size)) / 2, y: by + bh - (compact ? 23 : 25) - i * 12, size: button.size, font: bold, color: LIGHT }))
    link(page, doc, bx, by, bw, bh, it.url)

    sub.forEach((l, i) => {
      if (compact) page.drawText(l, { x: bx + bw + 16, y: Math.max(by + 20, bottom + 12 + (sub.length - 1) * subStep) - i * subStep, size: 11, font: reg, color: TEAL })
      else page.drawText(l, { x: M + 24, y: top - hh - 24 - i * subStep, size: 14, font: reg, color: TEAL })
    })
    y = bottom - (compact ? 12 : 16)
  }
  for (const it of opts.items) box(it)
  y -= compact ? 14 : 18

  const steps = opts.steps?.length ? opts.steps : DEFAULT_STEPS
  // o título nunca fica sozinho no fim da página: leva consigo o primeiro passo
  room(26 + wrap(steps[0], reg, 13, W - 30).length * 18)
  page.drawText(`Get started in ${steps.length} ${steps.length === 1 ? 'step' : 'steps'}`, { x: M, y, size: 20, font: bold, color: TEAL })
  y -= 26
  steps.forEach((s, i) => {
    const lines = wrap(s, reg, 13, W - 30)
    room((lines.length - 1) * 18 + 4)
    page.drawText(`${i + 1}.`, { x: M + 4, y, size: 13, font: bold, color: TEAL })
    for (const l of lines) {
      room(4)
      page.drawText(l, { x: M + 24, y, size: 13, font: reg, color: TEAL })
      y -= 18
    }
    y -= 2
  })

  y -= 22
  room(26)
  page.drawText('Need help?', { x: M, y, size: 20, font: bold, color: TEAL })
  y -= 22
  page.drawText("Message us on Etsy and we'll help within 1 business day.", { x: M, y, size: 13, font: reg, color: TEAL })

  return doc
}
