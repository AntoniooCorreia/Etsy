import ExcelJS from 'exceljs'
import { translateRowFormula, type ProductSpec, type SheetSpec } from './spec'

export const DATA_ROWS = 300
const HEADER_ROW = 3
const FIRST_DATA_ROW = 4
const LAST_DATA_ROW = FIRST_DATA_ROW + DATA_ROWS - 1

const I18N = {
  en: { start: 'Start Here', total: 'Total', yes: 'Yes', no: 'No', how: 'How to use', ai: 'This template was created with AI assistance and automatically checked for formula errors.', dash: 'Dashboard', note: 'Type only in the white cells. Grey columns calculate automatically.' },
  pt: { start: 'Comece Aqui', total: 'Total', yes: 'Sim', no: 'Não', how: 'Como usar', ai: 'Este template foi criado com assistência de IA e verificado automaticamente quanto a erros de fórmulas.', dash: 'Dashboard', note: 'Escreve só nas células brancas. As colunas cinzentas calculam sozinhas.' },
  es: { start: 'Empieza Aquí', total: 'Total', yes: 'Sí', no: 'No', how: 'Cómo usar', ai: 'Esta plantilla se creó con ayuda de IA y se verificó automáticamente para evitar errores de fórmulas.', dash: 'Dashboard', note: 'Escribe solo en las celdas blancas. Las columnas grises se calculan solas.' },
} as const

const CURRENCY_FMT = { EUR: '#,##0.00 "€"', USD: '"$"#,##0.00', GBP: '"£"#,##0.00' } as const

export function colLetter(index: number): string {
  let n = index + 1
  let s = ''
  while (n > 0) {
    const m = (n - 1) % 26
    s = String.fromCharCode(65 + m) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}

const argb = (hex: string) => 'FF' + hex.replace('#', '').toUpperCase()
const q = (s: string) => s.replace(/"/g, '""')

type ColInfo = { header: string; letter: string; type: string; computed: boolean; options?: string[] }

export function sheetColumns(sheet: SheetSpec): ColInfo[] {
  const cols: ColInfo[] = sheet.columns.map((c, i) => ({
    header: c.header, letter: colLetter(i), type: c.type, computed: false, options: c.options,
  }))
  sheet.computed.forEach((c, i) => {
    cols.push({ header: c.header, letter: colLetter(sheet.columns.length + i), type: c.type, computed: true })
  })
  return cols
}

function rangeRef(sheet: string, letter: string) {
  return `'${sheet}'!$${letter}$${FIRST_DATA_ROW}:$${letter}$${LAST_DATA_ROW}`
}

function numFmt(type: string, currency: keyof typeof CURRENCY_FMT): string | undefined {
  switch (type) {
    case 'currency': return CURRENCY_FMT[currency]
    case 'percent': return '0.0%'
    case 'number': return '#,##0.##'
    case 'date': return 'dd/mm/yyyy'
    default: return undefined
  }
}

function sampleValue(v: string | number | boolean | null, type: string, t: (typeof I18N)[keyof typeof I18N]) {
  if (v === null || v === '') return null
  if (type === 'date' && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const [y, m, d] = v.split('-').map(Number)
    return new Date(Date.UTC(y, m - 1, d))
  }
  if (type === 'checkbox') return v === true || v === t.yes || v === 'Yes' ? t.yes : t.no
  if (['number', 'currency', 'percent'].includes(type) && typeof v === 'string') {
    const n = Number(v.replace(',', '.').replace(/[^\d.-]/g, ''))
    return Number.isFinite(n) ? n : null
  }
  return v
}

/** aiNote: a nota "criado com assistência de IA" na folha inicial (nos produtos da loja Etsy não vai: regra do António de 12/12). */
export async function buildWorkbook(spec: ProductSpec, storeName: string, { aiNote = true } = {}): Promise<Buffer> {
  const { workbook: w, listing } = spec
  const t = I18N[listing.language]
  const primary = argb(w.theme.primary)
  const accent = argb(w.theme.accent)
  const wb = new ExcelJS.Workbook()
  wb.creator = storeName
  wb.created = new Date()

  const titleRow = (ws: ExcelJS.Worksheet, text: string, span: number) => {
    ws.mergeCells(1, 1, 1, Math.max(span, 2))
    const c = ws.getCell(1, 1)
    c.value = text
    c.font = { bold: true, size: 16, color: { argb: 'FFFFFFFF' } }
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: primary } }
    c.alignment = { vertical: 'middle', indent: 1 }
    ws.getRow(1).height = 30
  }

  // ---------- Comece aqui ----------
  const start = wb.addWorksheet(t.start, { properties: { tabColor: { argb: accent } } })
  start.columns = [{ width: 4 }, { width: 100 }]
  titleRow(start, listing.title.slice(0, 80), 2)
  start.getCell('B3').value = listing.subtitle
  start.getCell('B3').font = { italic: true, size: 12 }
  start.getCell('B5').value = t.how
  start.getCell('B5').font = { bold: true, size: 13, color: { argb: primary } }
  w.instructions.forEach((line, i) => {
    const c = start.getCell(`B${6 + i}`)
    c.value = `${i + 1}. ${line}`
    c.alignment = { wrapText: true, vertical: 'top' }
  })
  const after = 7 + w.instructions.length
  start.getCell(`B${after}`).value = t.note
  if (aiNote) start.getCell(`B${after + 2}`).value = t.ai
  start.getCell(`B${after + 2}`).font = { italic: true, size: 9, color: { argb: 'FF777777' } }
  start.getCell(`B${after + 3}`).value = `© ${new Date().getFullYear()} ${storeName}`
  start.getCell(`B${after + 3}`).font = { size: 9, color: { argb: 'FF777777' } }

  // ---------- Dashboard (preenchido depois de sabermos as colunas) ----------
  const dash = wb.addWorksheet(t.dash, { properties: { tabColor: { argb: primary } } })

  // ---------- Folhas de dados ----------
  const colIndex = new Map<string, Map<string, ColInfo>>()
  for (const s of w.sheets) {
    const cols = sheetColumns(s)
    colIndex.set(s.name, new Map(cols.map((c) => [c.header, c])))
    const ws = wb.addWorksheet(s.name, {
      views: [{ state: 'frozen', ySplit: HEADER_ROW }],
    })
    ws.columns = cols.map((c) => {
      const spec = s.columns.find((x) => x.header === c.header)
      return { width: spec?.width ?? Math.max(12, Math.min(40, c.header.length + 6)) }
    })
    titleRow(ws, s.name, cols.length)

    const headerToCol = new Map(cols.map((c) => [c.header, c.letter]))
    const lastInput = colLetter(s.columns.length - 1)
    const fmtType = (c: ColInfo) => (c.type === 'checkbox' || c.type === 'dropdown' ? 'text' : c.type)

    // cabeçalho
    cols.forEach((c, i) => {
      const cell = ws.getCell(HEADER_ROW, i + 1)
      cell.value = c.header
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: c.computed ? 'FF555555' : primary } }
      cell.alignment = { vertical: 'middle', wrapText: true }
    })
    ws.getRow(HEADER_ROW).height = 24
    ws.autoFilter = { from: { row: HEADER_ROW, column: 1 }, to: { row: HEADER_ROW, column: cols.length } }

    // totais na linha 2
    if (s.totals) {
      ws.getCell(2, 1).value = t.total
      ws.getCell(2, 1).font = { bold: true }
      cols.forEach((c, i) => {
        if (i === 0) return
        if (['number', 'currency'].includes(c.type)) {
          const cell = ws.getCell(2, i + 1)
          cell.value = { formula: `SUBTOTAL(109,${c.letter}${FIRST_DATA_ROW}:${c.letter}${LAST_DATA_ROW})` }
          cell.numFmt = numFmt(c.type, w.currency) ?? ''
          cell.font = { bold: true }
        }
      })
    }

    // linhas de dados
    for (let r = FIRST_DATA_ROW; r <= LAST_DATA_ROW; r++) {
      const sample = s.sample_rows[r - FIRST_DATA_ROW]
      cols.forEach((c, i) => {
        const cell = ws.getCell(r, i + 1)
        const fmt = numFmt(fmtType(c), w.currency)
        if (fmt) cell.numFmt = fmt
        if (c.computed) {
          const comp = s.computed.find((x) => x.header === c.header)!
          const expr = translateRowFormula(comp.formula, headerToCol, r)
          cell.value = { formula: `IF(COUNTA(A${r}:${lastInput}${r})=0,"",IFERROR(${expr},""))` }
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2F2F2' } }
        } else if (sample) {
          const v = sampleValue(sample[i] ?? null, c.type, t)
          if (v !== null) cell.value = v as ExcelJS.CellValue
        }
      })
    }

    // listas suspensas
    cols.forEach((c) => {
      const options = c.type === 'checkbox' ? [t.yes, t.no] : c.type === 'dropdown' ? c.options : undefined
      if (!options) return
      // a API de intervalo existe em runtime mas não está nos tipos do exceljs
      ;(ws as unknown as { dataValidations: { add: (range: string, v: ExcelJS.DataValidation) => void } }).dataValidations.add(`${c.letter}${FIRST_DATA_ROW}:${c.letter}${LAST_DATA_ROW}`, {
        type: 'list',
        allowBlank: true,
        formulae: [`"${options.map((o) => o.replace(/"/g, '')).join(',')}"`],
      })
    })
  }

  // ---------- Dashboard ----------
  dash.columns = [{ width: 3 }, { width: 38 }, { width: 22 }, { width: 3 }]
  titleRow(dash, w.dashboard.title, 3)
  let row = 3
  for (const m of w.dashboard.metrics) {
    const col = colIndex.get(m.sheet)!.get(m.column)!
    const v = rangeRef(m.sheet, col.letter)
    const f = m.filter ? rangeRef(m.sheet, colIndex.get(m.sheet)!.get(m.filter.column)!.letter) : null
    const eq = m.filter ? `"${q(m.filter.equals)}"` : ''
    let formula: string
    switch (m.agg) {
      case 'sum': formula = f ? `SUMIFS(${v},${f},${eq})` : `SUM(${v})`; break
      case 'average': formula = `IFERROR(${f ? `AVERAGEIFS(${v},${f},${eq})` : `AVERAGE(${v})`},0)`; break
      case 'count': formula = f ? `COUNTIFS(${f},${eq})` : `SUMPRODUCT(--(LEN(${v})>0))`; break
      case 'max': formula = f ? `MAXIFS(${v},${f},${eq})` : `MAX(${v})`; break
      case 'min': formula = f ? `MINIFS(${v},${f},${eq})` : `MIN(${v})`; break
    }
    dash.getCell(row, 2).value = m.label
    const cell = dash.getCell(row, 3)
    cell.value = { formula }
    cell.font = { bold: true, size: 13, color: { argb: primary } }
    const fmt = m.agg === 'count' ? '0' : numFmt(col.type, w.currency)
    if (fmt) cell.numFmt = fmt
    row++
  }
  for (const b of w.dashboard.breakdowns) {
    row += 1
    const group = colIndex.get(b.sheet)!.get(b.group_by)!
    const value = colIndex.get(b.sheet)!.get(b.value_column)!
    const title = dash.getCell(row, 2)
    title.value = b.title
    title.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: accent } }
    dash.getCell(row, 3).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: accent } }
    row++
    for (const opt of group.options ?? []) {
      dash.getCell(row, 2).value = opt
      const g = rangeRef(b.sheet, group.letter)
      const vref = rangeRef(b.sheet, value.letter)
      const cell = dash.getCell(row, 3)
      cell.value = { formula: b.agg === 'sum' ? `SUMIFS(${vref},${g},"${q(opt)}")` : `COUNTIFS(${g},"${q(opt)}")` }
      const fmt = b.agg === 'count' ? '0' : numFmt(value.type, w.currency)
      if (fmt) cell.numFmt = fmt
      row++
    }
  }

  const out = await wb.xlsx.writeBuffer()
  return Buffer.from(out as ArrayBuffer)
}

/** Reabre o ficheiro gerado e procura problemas óbvios antes de ir para a loja. */
export async function checkWorkbook(buf: Buffer, spec: ProductSpec): Promise<string[]> {
  const problems: string[] = []
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(buf as unknown as ArrayBuffer)
  const expected = spec.workbook.sheets.length + 2
  if (wb.worksheets.length !== expected) problems.push(`Esperava ${expected} folhas, encontrei ${wb.worksheets.length}`)
  wb.eachSheet((ws) => {
    ws.eachRow((r) => {
      r.eachCell((c) => {
        const v = c.value as { formula?: string } | null
        const f = v && typeof v === 'object' && 'formula' in v ? v.formula : undefined
        if (f && /undefined|#REF|NaN|\[[^\]]+\]/.test(f)) problems.push(`${ws.name}!${c.address}: fórmula inválida "${f}"`)
      })
    })
  })
  // o conteúdo confere: cabeçalhos e a primeira célula de exemplo de cada folha
  for (const s of spec.workbook.sheets) {
    const ws = wb.getWorksheet(s.name)
    if (!ws) problems.push(`Falta a folha "${s.name}"`)
    else {
      sheetColumns(s).forEach((c, i) => {
        if (ws.getCell(HEADER_ROW, i + 1).value !== c.header) problems.push(`"${s.name}": falta a coluna "${c.header}"`)
      })
      const first = s.sample_rows[0]?.[0]
      if (first !== null && first !== '' && first !== undefined && ws.getCell(FIRST_DATA_ROW, 1).value == null) problems.push(`"${s.name}": faltam as linhas de exemplo`)
    }
  }
  if (buf.byteLength < 5_000) problems.push('Ficheiro demasiado pequeno')
  return problems.slice(0, 20)
}
