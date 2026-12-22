/**
 * PDF de entrega e capas: nenhum texto sai da página, da caixa ou da área segura, mesmo com os textos mais longos que o motor aceita.
 * npm run test:entrega-capas [pasta]   (com pasta, grava os ficheiros para ver)
 */
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PDFPage, type PDFFont } from 'pdf-lib'
import sharp from 'sharp'
import { buildDeliveryPdf } from '../lib/delivery-pdf'
import type { PreviewTable } from '../lib/preview'
import { COVER_SAFE, IMAGE_H, IMAGE_W, buildImages, layoutCover } from '../lib/produto-imagens'
import { PALETTES, buildPages } from '../lib/produto-paginas'
import { pdfResult } from './sample-gemini'

const out = process.argv[2]
if (out) mkdirSync(out, { recursive: true })
const save = (name: string, b: Uint8Array) => out && writeFileSync(join(out, name), b)

type Drawn = { page: PDFPage; t: string; x: number; y: number; r: number; size: number }
type Box = { page: PDFPage; x: number; y: number; w: number; h: number }
let texts: Drawn[] = []
let boxes: Box[] = []
const proto = PDFPage.prototype
const { drawText, drawRectangle } = proto
proto.drawText = function (t, o) {
  const { x = 0, y = 0, size = 0, font } = o as { x: number; y: number; size: number; font: PDFFont }
  texts.push({ page: this, t, x, y, r: x + font.widthOfTextAtSize(t, size), size })
  return drawText.call(this, t, o)
}
proto.drawRectangle = function (o = {}) {
  boxes.push({ page: this, x: o.x as number, y: o.y as number, w: o.width as number, h: o.height as number })
  return drawRectangle.call(this, o)
}

const item = (label: string, sub = 'PowerPoint, Google Slides or Keynote, 12 slides', button = 'Download PDF') => ({ label, sub, button, url: 'https://example.com/f' })
const long = 'Photography Client Questionnaires and Welcome Packet for Weddings, Families, Newborns and Seniors (US Letter, fillable)'

const deliveries: Record<string, { pages: number; o: Parameters<typeof buildDeliveryPdf>[0] }> = {
  curto: { pages: 1, o: { productName: 'Color Wheel Worksheets', format: 'Printable PDF', items: [item('US Letter'), item('A4')] } },
  // casos reais que saíam da página antes desta correção
  'rotulo-62': { pages: 1, o: { productName: 'Dog Walking & Pet Sitting Business', format: 'Excel / Google Sheets', items: [item('Dog Walking & Pet Sitting Business (Example, full sample year)'), item('Dog Walking & Pet Sitting Business (Blank, for your business)')] } },
  'quatro-entregas': { pages: 2, o: { productName: 'Editable Class Jobs Chart & Class Rules', format: 'Editable PPTX + printable PDF', items: ['editable PPTX (US Letter)', 'editable PPTX (A4)', 'printable PDF (US Letter)', 'printable PDF (A4)'].map((x) => item(`Class Jobs & Rules, ${x}`)) } },
  extremo: { pages: 4, o: { productName: long, format: long, items: Array.from({ length: 6 }, () => item(long, `${long}. ${long}`, 'Download the editable PowerPoint file for US Letter')), steps: Array.from({ length: 5 }, () => `${long}. ${'x'.repeat(140)}`) } },
}

async function main() {
for (const [name, { pages, o }] of Object.entries(deliveries)) {
  texts = []; boxes = []
  save(`entrega-${name}.pdf`, await buildDeliveryPdf(o))
  // o desenho pode ter sido tentado duas vezes: conta só o último documento
  const doc = texts.at(-1)!.page.doc
  const last = texts.filter((t) => t.page.doc === doc)
  const rects = boxes.filter((b) => b.page.doc === doc)
  assert.equal(new Set(last.map((t) => t.page)).size, pages, `${name}: páginas`)
  for (const t of last) {
    assert.ok(t.x >= 46 && t.r <= 612 - 46 + 0.1 && t.y >= 38 && t.y + t.size <= 792, `${name}: fora da página: ${t.t}`)
    // dentro da caixa mais pequena onde começa
    const box = rects.filter((b) => b.page === t.page && t.x >= b.x && t.x <= b.x + b.w && t.y >= b.y && t.y <= b.y + b.h).sort((a, b) => a.w * a.h - b.w * b.h)[0]
    assert.ok(t.r <= box.x + box.w + 0.1 && t.y + t.size * 0.72 <= box.y + box.h + 0.1, `${name}: sai da caixa: ${t.t}`)
  }
  for (const [i, a] of last.entries())
    for (const b of last.slice(i + 1))
      if (a.page === b.page && a.x < b.r && b.x < a.r) assert.ok(Math.abs(a.y - b.y) >= Math.min(a.size, b.size) * 0.85, `${name}: textos sobrepostos: ${a.t} / ${b.t}`)
  // nada desaparece: todas as letras pedidas estão desenhadas
  const all = last.map((t) => t.t).join('').replace(/\s/g, '').toUpperCase()
  const wanted = [o.productName, o.format!, ...o.items.flatMap((i) => [i.label, i.sub, i.button]), ...(o.steps ?? []), 'Need help?']
  for (const w of wanted) assert.ok(all.includes(w!.replace(/\s/g, '').toUpperCase()), `${name}: falta «${w}»`)
}
Object.assign(proto, { drawText, drawRectangle })

const { pages } = await buildPages(pdfResult.documento as never, { name: 'x', lang: 'en', size: 'letter', palette: PALETTES.petroleo })
const table = (n: number, kind: string): PreviewTable =>
  ({ title: 'Client Appointments and Payments', kind, headers: Array.from({ length: kind === 'dashboard' ? 2 : n }, (_, i) => ({ label: `Long column ${i + 1}`, computed: i === n - 1 })), rows: Array.from({ length: 12 }, () => Array.from({ length: kind === 'dashboard' ? 2 : n }, (_, i) => `Value ${i}`)) }) as unknown as PreviewTable
const capas = {
  curta: { titulo: 'Moving Kit', subtitulo: 'Plan and pack', destaques: ['Um', 'Dois', 'Três'] },
  // 70 e 120 caracteres: os máximos do esquema
  maxima: { titulo: 'Photography Questionnaires Worldwide Appointments Organization Workbook'.slice(0, 70), subtitulo: 'Everything wonderful you need to manage your appointments, questionnaires, payments, expenses and monthly business goals', destaques: ['Um', 'Dois', 'Três'] },
  palavrao: { titulo: 'W'.repeat(70), subtitulo: 'W'.repeat(120), destaques: ['Um', 'Dois', 'Três'] },
}
for (const [name, capa] of Object.entries(capas))
  for (const visual of [{ kind: 'pdf', pages }, { kind: 'pdf', pages: pages.slice(0, 1) }, { kind: 'xlsx', sheets: [table(2, 'dashboard'), table(3, 'table')] }, { kind: 'xlsx', sheets: [table(2, 'dashboard'), table(8, 'table')] }] as const) {
    const id = `${name}-${visual.kind}-${visual.kind === 'pdf' ? visual.pages.length : visual.sheets[1].headers.length}`
    const l = await layoutCover(capa.titulo, capa.subtitulo, ['Excel + Google Sheets', '12 sheets + dashboard'])
    assert.ok(l.visual.h >= 300, `${id}: sobra pouco para o produto (${l.visual.h})`)
    const [png] = await buildImages({ capa, lang: 'en', palette: PALETTES.petroleo, visual: visual as never }, 1)
    save(`capa-${id}.png`, png)
    // fora da área segura só há o fundo (e a sombra): nenhum contorno nítido
    const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    assert.deepEqual([info.width, info.height], [IMAGE_W, IMAGE_H])
    const S = COVER_SAFE
    let worst = 0
    for (let y = 0; y < IMAGE_H; y++)
      for (let x = 1; x < IMAGE_W; x++) {
        if (x >= S.x - 1 && x <= S.x + S.w + 1 && y >= S.y - 1 && y <= S.y + S.h + 1) continue
        const i = (y * IMAGE_W + x) * 3
        for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(data[i + c] - data[i - 3 + c]))
      }
    assert.ok(worst <= 12, `${id}: há conteúdo fora da área segura (${worst})`)
  }

console.log(`${Object.keys(deliveries).length} PDFs de entrega e ${Object.keys(capas).length * 4} capas ok`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
