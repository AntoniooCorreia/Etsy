import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ImageResponse } from 'next/og'
import type { ReactElement, ReactNode } from 'react'
import type { PreviewTable } from './preview'
import { latin, type Page, type Palette } from './produto-paginas'

/** Imagens do anúncio (2000×1500, 4:3), desenhadas a partir de modelos fixos: só mudam textos, cores e páginas. */

export const IMAGE_W = 2000
export const IMAGE_H = 1500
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
  const size = dash ? width / 28 : Math.min(width / 40, width / n / 6.6)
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

/** Capa, o que inclui, por dentro (1 a 4) e como funciona. */
export async function buildImages(o: { capa: { titulo: string; subtitulo: string; destaques: string[] }; lang: Lang; palette: Palette; visual: ProductVisual }): Promise<Buffer[]> {
  const { palette: p, visual: v } = o
  const t = T[o.lang]
  const capa = { titulo: latin(o.capa.titulo), subtitulo: latin(o.capa.subtitulo), destaques: o.capa.destaques.map(latin) }
  // o número vem do ficheiro gerado, nunca do Gemini
  const facts = v.kind === 'pdf' ? ['PDF', `${v.pages.length} ${t.pages}`, 'US Letter + A4'] : ['Excel + Google Sheets', `${v.sheets.length - 1} ${t.sheets}`]
  const longest = Math.max(...capa.titulo.split(/\s+/).map((w) => w.length))
  const titleSize = Math.min(capa.titulo.length <= 24 ? 132 : capa.titulo.length <= 42 ? 108 : 84, 1500 / longest)
  const pdf = v.kind === 'pdf' ? v.pages : []
  const inner = pdf.slice(1)

  const els: ReactElement[] = [
    <div key="capa" style={{ display: 'flex', width: '100%', height: '100%', backgroundImage: `linear-gradient(120deg, ${p.primary}, #14211F)`, fontFamily: 'Arimo', color: '#fff' }}>
      <div style={{ ...col, width: 980, padding: '0 40px 0 100px', justifyContent: 'center' }}>
        <div style={{ display: 'flex', width: 150, height: 14, background: p.accent, marginBottom: 44 }} />
        <div style={{ display: 'flex', fontSize: titleSize, fontWeight: 700, lineHeight: 1.05 }}>{capa.titulo}</div>
        <div style={{ display: 'flex', fontSize: 46, lineHeight: 1.3, marginTop: 36, color: '#E6ECEA' }}>{capa.subtitulo}</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', marginTop: 56 }}>
          {facts.map((f) => (
            <div key={f} style={{ display: 'flex', background: p.accent, color: '#1B2625', fontWeight: 700, fontSize: 36, padding: '16px 28px', borderRadius: 14, marginRight: 18, marginBottom: 18 }}>{f}</div>
          ))}
        </div>
      </div>
      <div style={{ display: 'flex', position: 'relative', width: 1020, height: '100%' }}>
        {v.kind === 'pdf' ? (
          [inner[1], inner[0]].filter(Boolean).map((pg, i, a) => (
            <div key={i} style={{ position: 'absolute', display: 'flex', left: a.length === 1 ? 140 : i ? 60 : 330, top: a.length === 1 ? 260 : i ? 330 : 190 }}><Sheet page={pg} width={a.length === 1 ? 740 : 620} rotate={i ? -4 : 5} /></div>
          ))
        ) : (
          <>
            <div style={{ position: 'absolute', display: 'flex', left: 60, top: 170 }}><Grid table={v.sheets[1] ?? v.sheets[0]} width={900} palette={p} t={t} /></div>
            <div style={{ position: 'absolute', display: 'flex', left: 0, top: 800 }}><Grid table={v.sheets[0]} width={760} palette={p} t={t} rows={5} /></div>
          </>
        )}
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
  for (const el of els) out.push(await render(el))
  return out
}
