import Link from 'next/link'
import { PERIOD_SHORT, type UsageBoard } from '@/lib/usage-shared'
import './usage.css'

/** Cartão do Office com o resumo; todo ele abre a sala Usage. */
export function UsageCard({ board }: { board: UsageBoard | null }) {
  return (
    <Link href="/admin/office/usage" className="usage-card">
      <span className="usage-card-head"><b>Usage</b><span>Abrir a sala →</span></span>
      {!board ? (
        <span className="bad-text">Não consegui ler os registos de uso.</span>
      ) : (
        <span className="usage-card-rows">
          {board.rows.map((r) => (
            <span key={r.key} className="usage-card-row">
              <b>{r.label}</b>
              {r.cells.map((c) => (
                <span key={c.period} className={c.empty ? 'none' : c.stale ? 'stale' : ''}>
                  <small>{PERIOD_SHORT[c.period]}</small> {c.text}{c.stale && <em> desatualizado</em>}
                </span>
              ))}
            </span>
          ))}
          <span className="usage-card-row">
            <b>API do Gemini (app)</b>
            {board.api ? <span><small>Hoje</small> {board.api.day} de {board.api.dayCap} chamadas</span> : <span className="none">não consegui ler o contador</span>}
          </span>
        </span>
      )}
    </Link>
  )
}
