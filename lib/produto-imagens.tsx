import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ImageResponse } from 'next/og'
import type { ReactElement, ReactNode } from 'react'
import type { PreviewTable } from './preview'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { latin, wrap, type Page, type Palette } from './produto-paginas'

/** Imagens do anúncio (2000×1500, 4:3), desenhadas a partir de modelos fixos: só mudam textos, cores e páginas. */

export const IMAGE_W = 2000
export const IMAGE_H = 1500
/**
 * Área segura da capa. O Etsy corta a primeira imagem ao centro, em miniaturas quadradas, ao alto e ao baixo
 * (help.etsy.com/hc/articles/115015663347). Tudo o que interessa na capa fica dentro deste retângulo:
 * sobrevive a um corte ao centro até 4:5 ao alto e, na altura, até 2000×1300. Fora dele só há fundo.
 */
export const COVER_SAFE = { x: 400, y: 100, w: 1200, h: 1300 } as const
/** O Etsy aceita mais, mas a partir daqui as imagens repetem-se. */
export const MAX_IMAGES = 7

// Arimo tem as mesmas larguras da Helvetica do PDF: as linhas já medidas caem no mesmo sítio
const font = (w: 400 | 700) => readFile(join(process.cwd(), 'assets/fonts', `arimo-latin-${w}-normal.woff`))
let fonts: Promise<[Buffer, Buffer]> | null = null

async function render(el: ReactElement): Promise<Buffer> {
  const [reg, bold] = await (fonts ??= Promise.all([font(400), font(700)]))
  const res = new ImageResponse(el, {
    width: IMAGE_W, height: IMAGE_H,
    fonts: [{ name: 'Arimo', data: reg, weight: 400 }, { name: 'Arimo', data: bold, weight: 700 }],
  })
  return Buffer.from(await res.arrayBuffer())
}

/** Largura e altura lidas do próprio PNG, ou null se não for um PNG. */
export function pngSize(b: Buffer) {
  return b.length > 24 && b.readUInt32BE(0) === 0x89504e47 ? { w: b.readUInt32BE(16), h: b.readUInt32BE(20) } : null
}

const T = {
  en: { yes: 'Yes', no: 'No', inside: "What's included", look: 'A look inside', how: 'How it works', pages: 'pages', sheets: 'sheets + dashboard', dl: 'Instant digital download', none: 'No physical item is shipped.', auto: 'auto',
    pdf: ['Purchase and download the PDF files', 'Print at home or at a print shop, US Letter or A4', 'Use it, and print it again whenever you need'],
    xlsx: ['Purchase and download the .xlsx file', 'Open it in Excel, or upload it to Google Sheets', 'Replace the example rows with your own data'] },
  pt: { yes: 'Sim', no: 'Não', inside: 'O que inclui', look: 'Por dentro', how: 'Como funciona', pages: 'páginas', sheets: 'folhas + dashboard', dl: 'Download digital imediato', none: 'Não é enviado nenhum artigo físico.', auto: 'auto',
    pdf: ['Compra e descarrega os ficheiros PDF', 'Imprime em casa ou numa gráfica, US Letter ou A4', 'Usa e volta a imprimir sempre que precisares'],
    xlsx: ['Compra e descarrega o ficheiro .xlsx', 'Abre no Excel, ou carrega para o Google Sheets', 'Troca as linhas de exemplo pelos teus dados'] },
  es: { yes: 'Sí', no: 'No', inside: 'Qué incluye', look: 'Por dentro', how: 'Cómo funciona', pages: 'páginas', sheets: 'hojas + panel', dl: 'Descarga digital inmediata', none: 'No se envía ningún artículo físico.', auto: 'auto',
    pdf: ['Compra y descarga los archivos PDF', 'Imprime en casa o en una imprenta, US Letter o A4', 'Úsalo y vuelve a imprimirlo cuando quieras'],
    xlsx: ['Compra y descarga el archivo .xlsx', 'Ábrelo en Excel, o súbelo a Google Sheets', 'Cambia las filas de ejemplo por tus datos'] },
} as const
export type Lang = keyof typeof T

const col = { display: 'flex', flexDirection: 'column' } as const

/** Uma página do PDF, à escala. */
function Sheet({ page, width, rotate = 0 }: { page: Page; width: number; rotate?: number }) {
  const s = width / page.w
  return (
    <div style={{ display: 'flex', position: 'relative', width, height: page.h * s, background: '#fff', overflow: 'hidden', boxShadow: '0 24px 60px rgba(0,0,0,0.30)', transform: `rotate(${rotate}deg)`, flexShrink: 0 }}>
      {page.ops.map((o, i) =>
        o.k === 'rect' ? (
          <div key={i} style={{ position: 'absolute', left: o.x * s, top: o.y * s, width: o.w * s, height: Math.max(o.h * s, 1), ...(o.fill ? { background: o.fill } : {}), ...(o.stroke ? { border: `${Math.max(1, 0.9 * s)}px solid ${o.stroke}` } : {}) }} />
        ) : (
          // a linha de base fica a 0,8465 do tamanho da letra com lineHeight 1
          <div key={i} style={{ position: 'absolute', display: 'flex', left: o.x * s, top: (o.y - 0.8465 * o.size) * s, fontSize: o.size * s, lineHeight: 1, fontWeight: o.bold ? 700 : 400, color: o.color, whiteSpace: 'pre' }}>
            {o.text}
          </div>
        ),
      )}
    </div>
  )
}

/** Uma folha do Excel, com os mesmos dados de exemplo do ficheiro. As colunas calculadas aparecem como "auto". */
function Grid({ table, width, palette, t, rows = 8 }: { table: PreviewTable; width: number; palette: Palette; t: (typeof T)[Lang]; rows?: number }) {
  // uma caixa de verificação aparece no ficheiro como Sim/Não
  const show = (v: string) => (v === '✓' ? t.yes : v === '—' ? t.no : latin(v)) || ' '
  const dash = table.kind === 'dashboard'
  const n = table.headers.length
  const size = gridSize(table, width)
  const clip = { overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' } as const
  return (
    <div style={{ ...col, width, background: '#fff', borderRadius: 14, overflow: 'hidden', boxShadow: '0 24px 60px rgba(0,0,0,0.30)', flexShrink: 0 }}>
      <div style={{ display: 'flex', padding: size * 0.9, background: palette.primary, color: '#fff', fontWeight: 700, fontSize: size * 1.25 }}>{latin(table.title)}</div>
      {!dash && (
        <div style={{ display: 'flex', background: palette.soft }}>
          {table.headers.map((h, i) => (
            <div key={i} style={{ display: 'flex', width: width / n, padding: size * 0.6, fontSize: size * 0.86, fontWeight: 700, color: palette.primary }}>{latin(h.label)}</div>
          ))}
        </div>
      )}
      {table.rows.slice(0, rows).map((r, ri) => (
        <div key={ri} style={{ display: 'flex', borderTop: '1px solid #E3E6E4' }}>
          {r.map((v, i) => (
            <div key={i} style={{ display: 'flex', width: dash ? (i ? width * 0.35 : width * 0.65) : width / n, padding: size * 0.6, fontSize: size, justifyContent: dash && i ? 'flex-end' : 'flex-start', fontWeight: dash && i ? 700 : 400, color: dash && i ? palette.primary : table.headers[i]?.computed ? '#8A918E' : '#23302F', background: table.headers[i]?.computed ? '#F4F5F3' : '#fff', ...clip }}>
              {table.headers[i]?.computed ? t.auto : show(v)}
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

const gridSize = (table: PreviewTable, width: number) => (table.kind === 'dashboard' ? width / 28 : Math.min(width / 40, width / table.headers.length / 6.6))
/** Quantas linhas inteiras da folha cabem na altura dada (contas folgadas: a imagem nunca corta uma linha a meio). */
function gridRows(table: PreviewTable, box: { w: number; h: number }) {
  const s = gridSize(table, box.w)
  const head = s * 1.25 * 1.3 + s * 1.8 + (table.kind === 'dashboard' ? 0 : s * 0.86 * 1.3 * 2 + s * 1.2)
  return Math.max(1, Math.min(8, Math.floor((box.h - head) / (s * 1.3 + s * 1.2 + 1))))
}

/** Uma ou duas páginas inteiras lado a lado, dentro da caixa. */
function CoverPages({ pages, box }: { pages: Page[]; box: { w: number; h: number } }) {
  const ratio = Math.max(...pages.map((p) => p.h / p.w))
  const width = Math.min(box.h / ratio, (box.w - (pages.length - 1) * 60) / pages.length)
  return (
    <div style={{ display: 'flex' }}>
      {pages.map((pg, i) => (
        <div key={i} style={{ display: 'flex', marginLeft: i ? 60 : 0 }}><Sheet page={pg} width={width} /></div>
      ))}
    </div>
  )
}

const Frame = ({ palette, title, children }: { palette: Palette; title: string; children: ReactNode }) => (
  <div style={{ ...col, width: '100%', height: '100%', background: palette.soft, fontFamily: 'Arimo', padding: '90px 100px' }}>
    <div style={{ ...col, alignItems: 'flex-start' }}>
      <div style={{ display: 'flex', fontSize: 84, fontWeight: 700, color: palette.primary }}>{title}</div>
      <div style={{ display: 'flex', width: 130, height: 12, background: palette.accent, marginTop: 14 }} />
    </div>
    <div style={{ display: 'flex', flex: 1, alignItems: 'center', justifyContent: 'center' }}>{children}</div>
  </div>
)

export type ProductVisual = { kind: 'pdf'; pages: Page[] } | { kind: 'xlsx'; sheets: PreviewTable[] }

/** Textos da capa já partidos em linhas medidas, e o espaço que sobra para o produto. */
export async function layoutCover(titulo: string, subtitulo: string, facts: string[]) {
  const doc = await PDFDocument.create()
  // a Arimo das imagens tem as larguras da Helvetica
  const [bold, reg] = [await doc.embedFont(StandardFonts.HelveticaBold), await doc.embedFont(StandardFonts.Helvetica)]
  const { w, h } = COVER_SAFE
  let size = 112
  while (size > 60 && wrap(titulo, bold, size, w).length > 2) size -= 4
  const title = { size, lines: wrap(titulo, bold, size, w) }
  const sub = { size: 42, lines: wrap(subtitulo, reg, 42, w) }
  let chip = 34
  while (chip > 20 && facts.reduce((a, f) => a + bold.widthOfTextAtSize(f, chip) + 70, 0) > w) chip--
  const text = 14 + 30 + title.lines.length * title.size * 1.08 + 18 + sub.lines.length * sub.size * 1.3 + 26 + (chip * 1.2 + 28)
  return { title, sub, chip, visual: { w, h: Math.floor(h - text - 44) } }
}

/** Capa, o que inclui, por dentro (1 a 4) e como funciona. `limit` serve para desenhar só as primeiras. */
export async function buildImages(o: { capa: { titulo: string; subtitulo: string; destaques: string[] }; lang: Lang; palette: Palette; visual: ProductVisual }, limit = MAX_IMAGES): Promise<Buffer[]> {
  const { palette: p, visual: v } = o
  const t = T[o.lang]
  const capa = { titulo: latin(o.capa.titulo), subtitulo: latin(o.capa.subtitulo), destaques: o.capa.destaques.map(latin) }
  // o número vem do ficheiro gerado, nunca do Gemini
  const facts = v.kind === 'pdf' ? ['PDF', `${v.pages.length} ${t.pages}`, 'US Letter + A4'] : ['Excel + Google Sheets', `${v.sheets.length - 1} ${t.sheets}`]
  const cover = await layoutCover(capa.titulo, capa.subtitulo, facts)
  const pdf = v.kind === 'pdf' ? v.pages : []
  const inner = pdf.slice(1)

  const els: ReactElement[] = [
    <div key="capa" style={{ ...col, width: '100%', height: '100%', alignItems: 'center', backgroundImage: `linear-gradient(120deg, ${p.primary}, #14211F)`, fontFamily: 'Arimo', color: '#fff', padding: `${COVER_SAFE.y}px ${COVER_SAFE.x}px` }}>
      <div style={{ display: 'flex', width: 150, height: 14, background: p.accent, marginBottom: 30, flexShrink: 0 }} />
      {cover.title.lines.map((l, i) => (
        <div key={i} style={{ display: 'flex', fontSize: cover.title.size, height: cover.title.size * 1.08, lineHeight: 1.08, fontWeight: 700, whiteSpace: 'nowrap', flexShrink: 0 }}>{l}</div>
      ))}
      <div style={{ ...col, alignItems: 'center', marginTop: 18, flexShrink: 0 }}>
        {cover.sub.lines.map((l, i) => (
          <div key={i} style={{ display: 'flex', fontSize: cover.sub.size, height: cover.sub.size * 1.3, lineHeight: 1.3, color: '#E6ECEA', whiteSpace: 'nowrap' }}>{l}</div>
        ))}
      </div>
      <div style={{ display: 'flex', marginTop: 26, flexShrink: 0 }}>
        {facts.map((f) => (
          <div key={f} style={{ display: 'flex', background: p.accent, color: '#1B2625', fontWeight: 700, fontSize: cover.chip, lineHeight: 1.2, padding: '14px 26px', borderRadius: 14, margin: '0 9px', whiteSpace: 'nowrap' }}>{f}</div>
        ))}
      </div>
      <div style={{ display: 'flex', flex: 1, alignItems: 'center', justifyContent: 'center', marginTop: 44 }}>
        {v.kind === 'pdf' ? <CoverPages pages={(inner.length ? inner : pdf).slice(0, 2)} box={cover.visual} /> : <Grid table={v.sheets[1] ?? v.sheets[0]} width={cover.visual.w} palette={p} t={t} rows={gridRows(v.sheets[1] ?? v.sheets[0], cover.visual)} />}
      </div>
    </div>,
    <Frame key="inclui" palette={p} title={t.inside}>
      <div style={{ ...col, width: '100%' }}>
        {capa.destaques.map((d) => (
          <div key={d} style={{ display: 'flex', alignItems: 'center', background: '#fff', borderRadius: 18, padding: '32px 40px', marginBottom: 24 }}>
            <div style={{ display: 'flex', width: 30, height: 30, background: p.accent, marginRight: 34, flexShrink: 0 }} />
            <div style={{ display: 'flex', fontSize: 46, color: '#23302F' }}>{d}</div>
          </div>
        ))}
        <div style={{ display: 'flex', fontSize: 38, fontWeight: 700, color: p.primary, marginTop: 14 }}>{facts.join('  |  ')}</div>
      </div>
    </Frame>,
  ]
  if (v.kind === 'pdf') {
    // três páginas por imagem, espalhadas pelo documento se houver mais do que cabem
    const show = inner.length <= 12 ? inner : Array.from({ length: 12 }, (_, i) => inner[Math.floor((i * inner.length) / 12)])
    for (let i = 0; i < show.length && els.length < MAX_IMAGES - 1; i += 3) {
      els.push(
        <Frame key={`p${i}`} palette={p} title={t.look}>
          <div style={{ display: 'flex' }}>{show.slice(i, i + 3).map((pg, j) => <div key={j} style={{ display: 'flex', margin: '0 22px' }}><Sheet page={pg} width={560} /></div>)}</div>
        </Frame>,
      )
    }
  } else {
    for (const s of v.sheets.slice(0, MAX_IMAGES - 3)) els.push(<Frame key={s.title} palette={p} title={t.look}><Grid table={s} width={s.kind === 'dashboard' ? 1300 : 1760} palette={p} t={t} /></Frame>)
  }
  els.push(
    <Frame key="como" palette={p} title={t.how}>
      <div style={{ ...col, width: '100%' }}>
        {t[v.kind].map((s, i) => (
          <div key={s} style={{ display: 'flex', alignItems: 'center', marginBottom: 54 }}>
            <div style={{ display: 'flex', width: 118, height: 118, borderRadius: 59, background: p.primary, color: '#fff', fontSize: 58, fontWeight: 700, alignItems: 'center', justifyContent: 'center', marginRight: 46, flexShrink: 0 }}>{i + 1}</div>
            <div style={{ display: 'flex', fontSize: 52, color: '#23302F' }}>{s}</div>
          </div>
        ))}
        <div style={{ display: 'flex', fontSize: 40, color: p.primary }}><b>{t.dl}.</b><span style={{ marginLeft: 14 }}>{t.none}</span></div>
      </div>
    </Frame>,
  )
  // uma de cada vez: cada imagem de 2000×1500 ocupa dezenas de MB em memória
  const out: Buffer[] = []
  for (const el of els.slice(0, limit)) out.push(await render(el))
  return out
}
