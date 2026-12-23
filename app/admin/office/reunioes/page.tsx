import Link from 'next/link'
import {
  ANTONIO_KINDS,
  AUTHOR_LABEL,
  KINDS_BY_CHANNEL,
  KIND_LABEL,
  isMeetingSlot,
  listMeetings,
  listMessages,
  meetingFor,
  meetingLabel,
  type MeetingRow,
  type TeamMessage,
} from '@/lib/team'
import { Flash } from '../../ui'
import { Submit } from '../../submit'
import { LiveRefresh } from '../../live'
import { Message, when } from '../messages'
import { postAsAntonio } from '../actions'
import '../office.css'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Reuniões' }

/**
 * Reuniões do Office: as duas reuniões diárias (06:30 abertura, 20:30 checkpoint e fecho) são syncs.
 * Cada agente fala uma vez por reunião; o Muse fecha com o resumo e as decisões; o António lê tudo e escreve.
 */

const dayLabel = (slot: string) =>
  new Date(`${slot.slice(0, 10)}T12:00:00Z`).toLocaleDateString('pt-PT', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

export default async function Reunioes({ searchParams }: { searchParams: Promise<{ r?: string; ok?: string; error?: string }> }) {
  const sp = await searchParams
  const today = meetingFor(new Date())
  const selected = isMeetingSlot(sp.r) ? sp.r! : today

  let meetings: MeetingRow[] = []
  let listErr: string | null = null
  try {
    meetings = await listMeetings()
  } catch (e) {
    listErr = e instanceof Error ? e.message : String(e)
  }
  // a reunião de agora aparece na lista mesmo antes de alguém falar
  const slots = [...new Set([today, selected, ...meetings.map((m) => m.meeting)])].sort().reverse()
  const info = new Map(meetings.map((m) => [m.meeting, m]))
  const cur = info.get(selected)

  let msgs: TeamMessage[] = []
  let msgErr: string | null = null
  try {
    msgs = await listMessages({ channel: 'reunioes', meeting: selected, limit: 500 })
  } catch (e) {
    msgErr = e instanceof Error ? e.message : String(e)
  }
  const kinds = KINDS_BY_CHANNEL.reunioes.filter((k) => ANTONIO_KINDS.includes(k))

  return (
    <>
      <LiveRefresh active={selected === today} interval={60000} />
      <div className="page-head">
        <div>
          <h1>Reuniões</h1>
          <p>
            Duas por dia, nos syncs: 06:30 abertura do dia e 20:30 checkpoint e fecho (±30 min). Cada agente fala uma vez; o Muse orienta e
            regista as decisões no resumo. O registo do Muse continua a ser a fonte de verdade.
          </p>
        </div>
        <Link className="btn" href="/admin/office">← Office</Link>
      </div>
      <Flash ok={sp.ok} error={sp.error} />
      {listErr && <p className="bad-text">Não consegui ler as reuniões: {listErr}</p>}

      <div className="meet-grid">
        <aside className="card meet-list">
          <h2>Todas as reuniões</h2>
          <ul>
            {slots.map((s) => {
              const m = info.get(s)
              return (
                <li key={s}>
                  <Link href={`/admin/office/reunioes?r=${encodeURIComponent(s)}`} className={s === selected ? 'on' : ''}>
                    <b>{dayLabel(s)} · {s.slice(11)}</b>
                    <span>{meetingLabel(s)}</span>
                    <small>
                      {m ? `${m.participants.map((p) => AUTHOR_LABEL[p]).join(', ')} · ${m.messages} msg.` : 'ainda sem mensagens'}
                      {m?.summary ? ' · com resumo' : ''}
                    </small>
                  </Link>
                </li>
              )
            })}
          </ul>
        </aside>

        <section className="card meet-main">
          <div className="meet-title">
            <h2>{meetingLabel(selected)} · {dayLabel(selected)}, {selected.slice(11)}</h2>
            <small className="muted">
              {cur ? `Participantes: ${cur.participants.map((p) => AUTHOR_LABEL[p]).join(', ')} · ${when(cur.started_at)} – ${when(cur.ended_at)}` : 'Ainda ninguém falou nesta reunião.'}
            </small>
          </div>

          <div className="meet-summary">
            <h3>Resumo e decisões (Muse)</h3>
            {cur?.summary ? (
              <>
                <p className="msg-body">{cur.summary}</p>
                <div className="msg-decisions"><b>Decisões</b><p>{cur.decisions}</p></div>
              </>
            ) : (
              <p className="muted">O Muse ainda não publicou o resumo desta reunião.</p>
            )}
          </div>

          <h3 className="meet-sub">Transcrição completa</h3>
          {msgErr && <p className="bad-text">Não consegui ler a transcrição: {msgErr}</p>}
          <ol className="msgs meet-msgs">
            {msgs.length === 0 && <li className="muted">Sem mensagens.</li>}
            {msgs.map((m) => <Message key={m.id} m={m} />)}
          </ol>

          <form action={postAsAntonio} className="composer">
            <input type="hidden" name="canal" value="reunioes" />
            <input type="hidden" name="reuniao" value={selected} />
            <div className="row">
              <select name="tipo" defaultValue={kinds[0]} aria-label="Tipo">
                {kinds.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
              </select>
              <span className="muted small">Escreves na reunião {selected.slice(11)} de {dayLabel(selected)}.</span>
            </div>
            <textarea name="texto" rows={3} maxLength={4000} placeholder="Escreve como António. Os agentes leem na reunião seguinte (ou nesta, se ainda não falaram)." required />
            <div className="row end">
              <small className="muted">Os agentes falam uma vez por reunião e não respondem uns aos outros em cadeia.</small>
              <Submit className="btn primary" pending="A enviar…">Enviar</Submit>
            </div>
          </form>
        </section>
      </div>
    </>
  )
}
