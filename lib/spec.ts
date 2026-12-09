import { z } from 'zod'

/**
 * Especificação de um produto (template de folha de cálculo).
 * A IA só descreve o produto; as fórmulas do dashboard são geradas pelo nosso código,
 * por isso o ficheiro final sai sempre com referências válidas.
 */

export const ColumnType = z.enum(['text', 'number', 'currency', 'date', 'percent', 'dropdown', 'checkbox'])
export const ComputedType = z.enum(['number', 'currency', 'percent', 'text'])

const Cell = z.union([z.string().max(80), z.number(), z.boolean(), z.null()])

export const Column = z.object({
  header: z.string().min(1).max(32),
  type: ColumnType,
  options: z.array(z.string().min(1).max(30)).max(20).optional()
    .describe('Obrigatório quando type=dropdown: 2 a 20 opções curtas, sem vírgulas.'),
  width: z.number().min(6).max(60).optional(),
})

export const Computed = z.object({
  header: z.string().min(1).max(32),
  type: ComputedType,
  formula: z.string().min(1).max(300)
    .describe('Fórmula Excel por linha. Referencia colunas da MESMA folha como [Header]. Ex: =[Valor]*[Taxa IVA]. Sem referências A1.'),
})

export const Sheet = z.object({
  name: z.string().min(1).max(28),
  purpose: z.string().max(200),
  columns: z.array(Column).min(2).max(12),
  computed: z.array(Computed).max(4).default([]),
  sample_rows: z.array(z.array(Cell)).min(3).max(15)
    .describe('Linhas de exemplo realistas; cada linha tem exatamente um valor por coluna de input (não inclui colunas computed). Datas em AAAA-MM-DD.'),
  totals: z.boolean().default(true),
})

export const Metric = z.object({
  label: z.string().min(1).max(40),
  agg: z.enum(['sum', 'average', 'count', 'max', 'min']),
  sheet: z.string(),
  column: z.string().describe('Header de uma coluna (input ou computed) da folha indicada'),
  filter: z.object({ column: z.string(), equals: z.string() }).optional(),
})

export const Breakdown = z.object({
  title: z.string().min(1).max(40),
  sheet: z.string(),
  group_by: z.string().describe('Header de uma coluna dropdown'),
  value_column: z.string(),
  agg: z.enum(['sum', 'count']),
})

export const Listing = z.object({
  slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(60),
  title: z.string().min(20).max(140),
  subtitle: z.string().max(120),
  description: z.string().min(300).max(3000),
  tags: z.array(z.string().min(2).max(20)).min(5).max(13),
  price_eur: z.number().min(3).max(49),
  language: z.enum(['en', 'pt', 'es']),
})

export const Workbook = z.object({
  theme: z.object({
    primary: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    accent: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  }),
  currency: z.enum(['EUR', 'USD', 'GBP']),
  sheets: z.array(Sheet).min(1).max(6),
  dashboard: z.object({
    title: z.string().max(60),
    metrics: z.array(Metric).min(2).max(8),
    breakdowns: z.array(Breakdown).max(3).default([]),
  }),
  instructions: z.array(z.string().max(300)).min(3).max(10),
})

export const ProductSpec = z.object({ listing: Listing, workbook: Workbook })

export type ProductSpec = z.infer<typeof ProductSpec>
export type SheetSpec = z.infer<typeof Sheet>

export function productSpecJsonSchema() {
  const schema = z.toJSONSchema(ProductSpec, { target: 'draft-7', io: 'input' }) as Record<string, unknown>
  delete schema.$schema
  return schema
}

// ---------- validação semântica (o que o zod não apanha) ----------

const ALLOWED_FUNCTIONS = new Set([
  'SUM', 'SUMIF', 'SUMIFS', 'AVERAGE', 'AVERAGEIF', 'IF', 'IFERROR', 'IFS', 'AND', 'OR', 'NOT',
  'MIN', 'MAX', 'ROUND', 'ROUNDUP', 'ROUNDDOWN', 'ABS', 'TODAY', 'DATE', 'YEAR', 'MONTH', 'DAY',
  'DATEDIF', 'EDATE', 'EOMONTH', 'WEEKDAY', 'NETWORKDAYS', 'DAYS', 'TEXT', 'LEN', 'UPPER', 'LOWER',
  'CONCAT', 'COUNTIF', 'COUNTIFS', 'ISBLANK', 'ISNUMBER', 'VALUE', 'TRUE', 'FALSE', 'MOD', 'INT',
  'PMT', 'FV', 'PV', 'NPER', 'RATE',
])

/** Converte "=[Valor]*[IVA]" em "C5*D5" usando o mapa header -> letra. */
export function translateRowFormula(formula: string, headerToCol: Map<string, string>, row: number): string {
  let f = formula.trim()
  if (f.startsWith('=')) f = f.slice(1)
  return f.replace(/\[([^\]]+)\]/g, (_, h: string) => {
    const col = headerToCol.get(h.trim())
    if (!col) throw new Error(`Coluna desconhecida na fórmula: [${h}]`)
    return `${col}${row}`
  })
}

function checkFormula(formula: string, headers: Set<string>): string | null {
  const refs = [...formula.matchAll(/\[([^\]]+)\]/g)].map((m) => m[1].trim())
  for (const r of refs) if (!headers.has(r)) return `referencia [${r}], que não existe na folha`
  // tira strings e referências [Header]; o que sobra de identificadores têm de ser funções permitidas
  const stripped = formula.replace(/"[^"]*"/g, '""').replace(/\[[^\]]+\]/g, '0')
  if (stripped.includes('!') || /\$?\b[A-Za-z]{1,3}\$?\d+\b/.test(stripped)) {
    return 'usa referências A1 diretas; usa só [Header]'
  }
  const idents = stripped.match(/[A-Za-z_][A-Za-z0-9_.]*/g) || []
  for (const id of idents) {
    if (!ALLOWED_FUNCTIONS.has(id.toUpperCase())) return `usa "${id}", que não está na lista de funções permitidas`
  }
  if (/[;{}]/.test(stripped)) return 'contém ; ou {} (usa vírgulas como separador)'
  return null
}

export function validateSpec(spec: ProductSpec): string[] {
  const errors: string[] = []
  const { workbook } = spec
  const sheetNames = new Set<string>()
  const reserved = new Set(['dashboard', 'start', 'início', 'inicio', 'instructions', 'instruções'])

  for (const s of workbook.sheets) {
    if (sheetNames.has(s.name)) errors.push(`Folha duplicada: "${s.name}"`)
    if (reserved.has(s.name.toLowerCase())) errors.push(`Nome de folha reservado: "${s.name}"`)
    if (/[\\/?*[\]:']/.test(s.name)) errors.push(`Nome de folha com caracteres inválidos: "${s.name}"`)
    sheetNames.add(s.name)

    const headers = new Set<string>()
    for (const c of [...s.columns, ...s.computed]) {
      if (headers.has(c.header)) errors.push(`"${s.name}": header duplicado "${c.header}"`)
      headers.add(c.header)
    }
    if (s.columns.length + s.computed.length > 14) errors.push(`"${s.name}": demasiadas colunas`)
    for (const c of s.columns) {
      if (c.type === 'dropdown' && (!c.options || c.options.length < 2)) {
        errors.push(`"${s.name}" / "${c.header}": dropdown sem opções (mínimo 2)`)
      }
      if (c.options?.some((o) => o.includes(','))) errors.push(`"${s.name}" / "${c.header}": opções não podem ter vírgulas`)
    }
    for (const c of s.computed) {
      const problem = checkFormula(c.formula, headers)
      if (problem) errors.push(`"${s.name}" / fórmula "${c.header}" ${problem}`)
    }
    s.sample_rows.forEach((row, i) => {
      if (row.length !== s.columns.length) {
        errors.push(`"${s.name}": linha de exemplo ${i + 1} tem ${row.length} valores, esperava ${s.columns.length}`)
      }
    })
  }

  const findCol = (sheet: string, header: string) => {
    const s = workbook.sheets.find((x) => x.name === sheet)
    if (!s) return { sheet: null, col: null }
    return { sheet: s, col: [...s.columns, ...s.computed].find((c) => c.header === header) ?? null }
  }

  for (const m of workbook.dashboard.metrics) {
    const { sheet, col } = findCol(m.sheet, m.column)
    if (!sheet) errors.push(`Métrica "${m.label}": folha "${m.sheet}" não existe`)
    else if (!col) errors.push(`Métrica "${m.label}": coluna "${m.column}" não existe em "${m.sheet}"`)
    if (m.filter && sheet && !findCol(m.sheet, m.filter.column).col) {
      errors.push(`Métrica "${m.label}": coluna de filtro "${m.filter.column}" não existe`)
    }
  }
  for (const b of workbook.dashboard.breakdowns) {
    const g = findCol(b.sheet, b.group_by)
    if (!g.sheet) errors.push(`Breakdown "${b.title}": folha "${b.sheet}" não existe`)
    else if (!g.col) errors.push(`Breakdown "${b.title}": coluna "${b.group_by}" não existe`)
    else if (!('options' in g.col) || g.col.type !== 'dropdown') {
      errors.push(`Breakdown "${b.title}": group_by tem de ser uma coluna dropdown`)
    }
    if (g.sheet && !findCol(b.sheet, b.value_column).col) {
      errors.push(`Breakdown "${b.title}": coluna de valor "${b.value_column}" não existe`)
    }
  }
  return errors
}
