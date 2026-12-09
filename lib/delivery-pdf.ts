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

function wrap(text: string, font: PDFFont, size: number, max: number) {
  const words = clean(text).split(/\s+/)
  const lines: string[] = []
  let line = ''
  for (const w of words) {
    const test = line ? `${line} ${w}` : w
    if (font.widthOfTextAtSize(test, size) > max && line) {
      lines.push(line)
      line = w
    } else line = test
  }
  if (line) lines.push(line)
  return lines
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

export async function buildDeliveryPdf(opts: { productName: string; sheetsCopyUrl: string; xlsxUrl: string }) {
  const doc = await PDFDocument.create()
  doc.setTitle(clean(`${opts.productName} - download links`))
  doc.setAuthor('')
  doc.setCreator('')
  doc.setProducer('')
  const page = doc.addPage([612, 792])
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const reg = await doc.embedFont(StandardFonts.Helvetica)
  const M = 46
  const W = 612 - M * 2

  page.drawRectangle({ x: 0, y: 0, width: 612, height: 792, color: CREAM })

  let y = 792 - 48 - 50
  page.drawText('Thank you for', { x: M, y, size: 50, font: bold, color: TEAL })
  y -= 52
  page.drawText('your purchase!', { x: M, y, size: 50, font: bold, color: TEAL })

  y -= 40
  for (const l of wrap(`${opts.productName} -`, bold, 21, W)) {
    page.drawText(l, { x: M, y, size: 21, font: bold, color: TEAL })
    y -= 26
  }
  page.drawText('Excel & Google Sheets', { x: M, y, size: 21, font: bold, color: TEAL })
  y -= 30

  const box = (top: number, heading: string, sub: string, button: string, url: string) => {
    const h = 138
    const bottom = top - h
    page.drawRectangle({ x: M, y: bottom, width: W, height: h, color: PAPER, borderColor: YELLOW, borderWidth: 2 })
    page.drawRectangle({ x: M, y: top - 48, width: W, height: 48, color: YELLOW })
    page.drawText(heading.toUpperCase(), { x: M + 24, y: top - 32, size: 20, font: bold, color: TEAL })
    page.drawText(sub, { x: M + 24, y: top - 72, size: 14, font: reg, color: TEAL })
    const bw = 300
    const bh = 38
    const bx = M + 24
    const by = bottom + 18
    page.drawRectangle({ x: bx, y: by, width: bw, height: bh, color: TEAL })
    const tw = bold.widthOfTextAtSize(button, 14)
    page.drawText(button, { x: bx + (bw - tw) / 2, y: by + 13, size: 14, font: bold, color: LIGHT })
    link(page, doc, bx, by, bw, bh, url)
    return bottom
  }

  y = box(y, 'Open in Google Sheets', 'Click to make your own private copy', 'MAKE MY COPY', opts.sheetsCopyUrl) - 16
  y = box(y, 'Download for Excel', 'Download the .xlsx file', 'DOWNLOAD XLSX', opts.xlsxUrl) - 34

  page.drawText('Get started in 3 steps', { x: M, y, size: 20, font: bold, color: TEAL })
  y -= 26
  const steps = [
    'Click your link above and make a copy (Google Sheets) or download the file (Excel).',
    "Open the 'Start Here' tab and follow the steps.",
    'Delete the example rows and add your own data.',
  ]
  steps.forEach((s, i) => {
    page.drawText(`${i + 1}.`, { x: M + 4, y, size: 13, font: bold, color: TEAL })
    for (const l of wrap(s, reg, 13, W - 30)) {
      page.drawText(l, { x: M + 24, y, size: 13, font: reg, color: TEAL })
      y -= 18
    }
    y -= 2
  })

  y -= 22
  page.drawText('Need help?', { x: M, y, size: 20, font: bold, color: TEAL })
  y -= 22
  page.drawText("Message us on Etsy and we'll help within 1 business day.", { x: M, y, size: 13, font: reg, color: TEAL })

  page.drawText("For personal use in your own business. Please don't share or resell this file or its links.", {
    x: M,
    y: 38,
    size: 10,
    font: reg,
    color: TEAL,
  })

  return doc.save()
}
