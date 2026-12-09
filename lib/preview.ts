import type { ProductSpec } from './spec'

type Cell = string | number | boolean | null

export type PreviewTable = {
  title: string
  headers: { label: string; computed: boolean }[]
  rows: string[][]
  kind: 'sheet' | 'dashboard'
}

const SYM = { EUR: '€', USD: '$', GBP: '£' } as const

function fmt(v: Cell, type: string, currency: keyof typeof SYM): string {
  if (v === null || v === '') return ''
  if (typeof v === 'boolean') return v ? '✓' : '—'
  if (type === 'currency' && typeof v === 'number') {
    const n = v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    return currency === 'EUR' ? `${n} €` : `${SYM[currency]}${n}`
  }
  if (type === 'percent' && typeof v === 'number') return `${(v * 100).toFixed(1)}%`
  if (type === 'date' && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const [y, m, d] = v.split('-')
    return `${d}/${m}/${y}`
  }
  return String(v)
}

/** Dados para as imagens de pré-visualização: são os mesmos dados que vão dentro do ficheiro. */
export function previewFor(spec: ProductSpec, which: string): PreviewTable | null {
  const w = spec.workbook
  if (which === 'dashboard') {
    const rows = w.dashboard.metrics.map((m) => {
      const sheet = w.sheets.find((s) => s.name === m.sheet)
      const idx = sheet?.columns.findIndex((c) => c.header === m.column) ?? -1
      const type = sheet?.columns[idx]?.type ?? 'number'
      if (!sheet || idx < 0) return [m.label, 'auto']
      const fIdx = m.filter ? sheet.columns.findIndex((c) => c.header === m.filter!.column) : -1
      const rowsIn = sheet.sample_rows.filter((r) => !m.filter || String(r[fIdx]) === m.filter.equals)
      const nums = rowsIn.map((r) => r[idx]).filter((v): v is number => typeof v === 'number')
      let value: number
      switch (m.agg) {
        case 'sum': value = nums.reduce((a, b) => a + b, 0); break
        case 'average': value = nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0; break
        case 'count': return [m.label, String(rowsIn.filter((r) => r[idx] !== null && r[idx] !== '').length)]
        case 'max': value = nums.length ? Math.max(...nums) : 0; break
        case 'min': value = nums.length ? Math.min(...nums) : 0; break
      }
      return [m.label, fmt(value, type, w.currency)]
    })
    return { title: w.dashboard.title, headers: [{ label: '', computed: false }, { label: '', computed: false }], rows, kind: 'dashboard' }
  }
  const i = Number(which)
  const sheet = Number.isInteger(i) ? w.sheets[i] : undefined
  if (!sheet) return null
  return {
    title: sheet.name,
    kind: 'sheet',
    headers: [
      ...sheet.columns.map((c) => ({ label: c.header, computed: false })),
      ...sheet.computed.map((c) => ({ label: c.header, computed: true })),
    ],
    rows: sheet.sample_rows.slice(0, 8).map((r) => [
      ...sheet.columns.map((c, j) => fmt(r[j] ?? null, c.type, w.currency)),
      ...sheet.computed.map(() => 'ƒ auto'),
    ]),
  }
}
