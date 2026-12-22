import Link from 'next/link'
import { listCalls, type CallRow, type ProductionStatus, type TaskSummary } from '@/lib/gemini-producao'
import { Submit } from '../../submit'
import { when } from '../messages'
import { toggleProduction } from './actions'

export const STATUS_TEXT: Record<ProductionStatus['estado'], string> = { desligado: 'Desligado', ativo: 'Ativo', teto_atingido: 'Teto atingido', erro: 'Erro' }
const STATUS_BADGE: Record<ProductionStatus['estado'], string> = { desligado: 'archived', ativo: 'active', teto_atingido: 'sending', erro: 'failed' }
export const TASK_STATE: Record<TaskSummary['state'], [string, string]> = {
  queued: ['Na fila', 'ready'], running: ['A correr', 'sending'], needs_review: ['À espera do Muse', 'draft'], done: ['Aprovada', 'active'],
  failed: ['Falhou', 'failed'], blocked: ['Bloqueada', 'failed'], rejected: ['Rejeitada', 'archived'],
}
const WHO = { muse: 'Muse', antonio: 'António', claude: 'Claude' } as const
export const who = (a: keyof typeof WHO | null) => (a ? WHO[a] : '—')

/** Interruptor "Gemini assume produção", com o estado, quem mudou e quando. */
export function ProductionSwitch({ s, compact = false }: { s: ProductionStatus | null; compact?: boolean }) {
  if (!s) return <p className="muted small">Gemini assume produção: não consegui ler o estado (falta a migração?). Nada corre.</p>
  return (
    <div className="gem-switch">
      <div>
        <b>Gemini assume produção</b> <span className={`badge ${STATUS_BADGE[s.estado]}`}>{STATUS_TEXT[s.estado]}</span>
        <small>
          {s.motivo ? `${s.motivo[0].toUpperCase()}${s.motivo.slice(1)}. ` : ''}
          {s.at ? `Última mudança: ${who(s.actor)}, ${when(s.at)}. ` : 'Nunca foi ligado. '}
          Hoje: {s.hoje} de {s.daily_cap} chamadas, {s.hoje_tarefas} de {s.task_cap} em tarefas.
        </small>
        {compact && <small><Link href="/admin/office/gemini">Abrir fila e revisão →</Link></small>}
      </div>
      <form action={toggleProduction}>
        <input type="hidden" name="ativo" value={s.active ? '0' : '1'} />
        <Submit className={s.active ? 'btn danger sm' : 'btn primary sm'} pending="…">{s.active ? 'Desligar' : 'Ligar'}</Submit>
      </form>
    </div>
  )
}

const what = (c: CallRow) => (c.task_id ? 'Tarefa' : c.meeting.includes('chamada') ? 'Presença' : `Reunião ${c.meeting.slice(11)}`)
const n = (v: number | null) => (v === null ? '—' : v.toLocaleString('pt-PT'))

/** Registo de cada chamada à API. O custo é 0 porque só se usa o nível grátis: se a Google passar a cobrar, isto não o sabe. */
export async function GeminiCalls({ limit = 40, titles = {} }: { limit?: number; titles?: Record<string, string> }) {
  let calls: CallRow[]
  try {
    calls = await listCalls(limit)
  } catch {
    return <p className="bad-text">Não consegui ler o registo de chamadas do Gemini.</p>
  }
  if (!calls.length) return <p className="muted">Ainda não há chamadas.</p>
  return (
    <div className="table-wrap">
      <table className="table">
        <thead><tr><th>Hora</th><th>Para quê</th><th>Modelo</th><th>Tokens entrada</th><th>Tokens saída</th><th>Tempo</th><th>Custo</th><th>Resultado</th></tr></thead>
        <tbody>
          {calls.map((c) => (
            <tr key={c.id}>
              <td>{when(c.reserved_at)}</td>
              <td>{c.task_id ? <Link href={`/admin/office/gemini?t=${c.task_id}`}>{titles[c.task_id] ?? 'Tarefa'}</Link> : what(c)}</td>
              <td>{c.model ?? '—'}</td>
              <td className="n">{n(c.input_tokens)}</td>
              <td className="n">{n(c.output_tokens)}{c.thought_tokens ? <small>+ {n(c.thought_tokens)} raciocínio</small> : null}</td>
              <td className="n">{c.latency_ms === null ? '—' : `${(c.latency_ms / 1000).toFixed(1)} s`}</td>
              <td className="n">0 €</td>
              <td>{c.status === 'publicada' ? 'ok' : c.status === 'reservada' ? 'a correr' : <span className="bad-text">{c.error_code}</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted small">Custo 0 €: só se usa o nível grátis. O painel não vê a conta Google; a garantia é o projeto da chave não ter faturação. Tokens com «—» não foram devolvidos pela API ou são de antes deste registo.</p>
    </div>
  )
}
