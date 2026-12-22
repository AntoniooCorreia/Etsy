import type { TaskRow, PdfOutput, ProductOutput } from './gemini-spec'
import { toSpec } from './gemini-spec'
import { previewFor, type PreviewTable } from './preview'
import { IMAGE_H, IMAGE_W, buildImages, pngSize } from './produto-imagens'
import { PALETTES, SIZES, buildPages, type SizeName } from './produto-paginas'
import { buildWorkbook, checkWorkbook } from './xlsx'

/**
 * Do texto validado aos ficheiros do produto: imagens do anúncio e ficheiro que o comprador descarrega.
 * Só código deste servidor: nenhuma chamada ao Gemini nem ao Claude. Lança Error se algum ficheiro não passar na validação.
 */

export type BuiltFile = { nome: string; papel: 'imagem' | 'entrega'; tipo: string; bytes: Buffer; detalhe: string }

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
/** Nome da loja no Etsy, que assina a folha inicial. */
const SHOP = '101BackDropS'
/** Limite do Etsy por ficheiro digital. */
const MAX_DELIVERY = 20 * 1024 * 1024

export async function buildProductFiles(task: Pick<TaskRow, 'product'>, output: ProductOutput): Promise<BuiltFile[]> {
  const p = task.product!
  const palette = PALETTES[p.tema]
  const files: BuiltFile[] = []
  let visual: Parameters<typeof buildImages>[0]['visual']

  if (p.formato === 'pdf') {
    const doc = (output as PdfOutput).documento
    const built = {} as Record<SizeName, Awaited<ReturnType<typeof buildPages>>>
    for (const size of ['letter', 'a4'] as const) {
      const b = (built[size] = await buildPages(doc, { name: output.anuncio.nome_curto, lang: p.idioma, size, palette }))
      files.push({ nome: `${p.slug}-${size}.pdf`, papel: 'entrega', tipo: 'application/pdf', bytes: Buffer.from(b.pdf), detalhe: `${SIZES[size].label}, ${b.pages.length} páginas` })
    }
    visual = { kind: 'pdf', pages: built.letter.pages }
  } else {
    const spec = toSpec(task, output as Exclude<ProductOutput, PdfOutput>)
    const bytes = await buildWorkbook(spec, SHOP, { aiNote: false })
    const problems = await checkWorkbook(bytes, spec)
    if (problems.length) throw new Error(`XLSX reprovado na validação: ${problems.join('; ')}`)
    files.push({ nome: `${p.slug}.xlsx`, papel: 'entrega', tipo: XLSX, bytes, detalhe: `${spec.workbook.sheets.length + 2} folhas` })
    const sheets = ['dashboard', ...spec.workbook.sheets.map((_, i) => String(i))].map((w) => previewFor(spec, w)).filter((x): x is PreviewTable => !!x)
    visual = { kind: 'xlsx', sheets }
  }
  const big = files.find((f) => f.bytes.length > MAX_DELIVERY)
  if (big) throw new Error(`${big.nome} passa dos 20 MB que o Etsy aceita por ficheiro.`)

  const images = await buildImages({ capa: output.capa, lang: p.idioma, palette, visual })
  images.forEach((bytes, i) => {
    const s = pngSize(bytes)
    if (s?.w !== IMAGE_W || s.h !== IMAGE_H) throw new Error(`A imagem ${i + 1} não ficou com ${IMAGE_W}×${IMAGE_H}.`)
    files.push({ nome: `imagem-${i + 1}.png`, papel: 'imagem', tipo: 'image/png', bytes, detalhe: `${s.w}×${s.h}` })
  })
  return files
}
