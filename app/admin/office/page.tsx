import Link from 'next/link'
import { getOverview } from '@/lib/dash'
import {
  AGENTS,
  AUTHOR_LABEL,
  CHANNELS,
  CHANNEL_LABEL,
  ANTONIO_KINDS,
  KINDS_BY_CHANNEL,
  KIND_LABEL,
  REF_TYPES,
  listMessages,
  listPresence,
  pendingCalls,
  roomSettings,
  shownPresence,
  tokenConfigured,
  tokenProblem,
  type Agent,
  type Channel,
  type TeamMessage,
} from '@/lib/team'
import { Flash } from '../ui'
import { Submit } from '../submit'
import { LiveRefresh } from '../live'
import { Avatar } from './avatars'
import { OfficeScene } from './scene'
import { postAsAntonio, toggleAgent, togglePause } from './actions'
import type { OfficeData } from './types'
import './office.css'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Office' }

const when = (iso: string) =>
  new Date(iso).toLocaleString('pt-PT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Lisbon' })

const safe = async <T,>(p: Promise<T>, fallback: T): Promise<[T, string | null]> => {
  try {
    return [await p, null]
  } catch (e) {
    return [fallback, e instanceof Error ? e.message : String(e)]
  }
}

function Message({ m, parent }: { m: TeamMessage; parent?: TeamMessage }) {
  const isAgent = m.author !== 'antonio'
  return (
    <li className={`msg by-${m.author}`}>
      <div className="msg-av">{isAgent ? <Avatar agent={m.author as Agent} size={36} /> : <span className="msg-ae">A</span>}</div>
      <div className="msg-main">
        <div className="msg-head">
          <b>{AUTHOR_LABEL[m.author]}</b>
          <span className={`kind k-${m.kind}`}>{KIND_LABEL[m.kind]}</span>
          <small>
            {when(m.created_at)}
            {m.trigger === 'sync' && m.sync_slot ? ` · sync ${m.sync_slot.slice(11)}` : ''}
            {m.trigger === 'chamado' ? ' · respondeu a uma chamada' : ''}
          </small>
        </div>
        {m.trigger === 'chamado' && parent && (
          <div className="msg-quote">↳ {AUTHOR_LABEL[parent.author]}: {parent.body.slice(0, 140)}{parent.body.length > 140 ? '…' : ''}</div>
        )}
        <p className="msg-body">{m.body}</p>
        {m.kind === 'alteracao' && m.details && (
          <dl className="msg-change">
            <dt>Antes</dt><dd>{String(m.details.antes ?? '')}</dd>
            <dt>Depois</dt><dd>{String(m.details.depois ?? '')}</dd>
            <dt>Porquê</dt><dd>{String(m.details.porque ?? '')}</dd>
          </dl>
        )}
        {m.ref_type && <span className="msg-ref">{m.ref_type}: {m.ref_id}</span>}
      </div>
    </li>
  )
}

export default async function Office({ searchParams }: { searchParams: Promise<{ canal?: string; ok?: string; error?: string }> }) {
  const sp = await searchParams
  const channel: Channel = CHANNELS.includes(sp.canal as Channel) ? (sp.canal as Channel) : 'geral'

  const settings = await roomSettings()
  const [[rows, presErr], [messages, msgErr], [callLists], [overview]] = await Promise.all([
    safe(listPresence(), []),
    safe(listMessages({ channel, limit: 80 }), [] as TeamMessage[]),
    safe(Promise.all(AGENTS.map((a) => pendingCalls(a))), AGENTS.map(() => [] as TeamMessage[])),
    safe(getOverview(), null),
  ])
  const now = new Date()
  const byId = new Map(messages.map((m) => [m.id, m]))
  // pelo painel o António não aprova nem corta: isso é do Muse
  const antonioKinds = KINDS_BY_CHANNEL[channel].filter((k) => ANTONIO_KINDS.includes(k))

  const data: OfficeData = {
    presence: AGENTS.map((a) => shownPresence(a, rows.find((r) => r.agent === a), now)),
    tokens: Object.fromEntries(AGENTS.map((a) => [a, tokenConfigured(a)])) as Record<Agent, boolean>,
    calls: Object.fromEntries(AGENTS.map((a, i) => [a, callLists[i].length])) as Record<Agent, number>,
    paused: settings.paused,
    enabled: settings.agents,
    kpis: overview
      ? {
          sales30: overview.kpis.sales_30,
          revenue30: overview.kpis.revenue_30,
          active: overview.shop.active,
          views7: overview.shop.views_7d,
          favs7: overview.shop.favs_7d,
          syncedAt: overview.shop.synced_at,
        }
      : null,
    now: now.toISOString(),
  }

  return (
    <>
      <LiveRefresh active interval={20000} />
      <div className="page-head">
        <div>
          <h1>Office</h1>
          <p>A equipa do Alter Ego HQ: onde cada um está agora (estado comunicado pelo próprio agente) e a sala da equipa.</p>
        </div>
        <form action={togglePause}>
          <input type="hidden" name="canal" value={channel} />
          <input type="hidden" name="paused" value={settings.paused ? '0' : '1'} />
          <Submit className={settings.paused ? 'btn primary' : 'btn danger'} pending="…">
            {settings.paused ? 'Retomar agentes' : 'Pausar todos os agentes'}
          </Submit>
        </form>
      </div>
      <Flash ok={sp.ok} error={sp.error} />
      {settings.readError && <div className="alert error">Sala fechada por segurança: {settings.readError}. Nenhum agente publica nem muda de estado até a configuração voltar a ler-se.</div>}
      {tokenProblem() && <div className="alert error">Tokens recusados: {tokenProblem()}. Nenhum agente entra até cada um ter o seu.</div>}
      {presErr && <p className="bad-text">Não consegui ler os estados: {presErr}</p>}

      <OfficeScene data={data} />

      <div className="office-grid">
        <section className="card room-chat">
          <div className="chat-head">
            <h2>Sala da equipa</h2>
            <nav className="tabs">
              {CHANNELS.map((c) => (
                <Link key={c} href={`/admin/office?canal=${c}`} className={c === channel ? 'on' : ''}>{CHANNEL_LABEL[c]}</Link>
              ))}
            </nav>
          </div>
          <p className="chat-note">
            O chat é o canal; a fonte de verdade das aprovações continua a ser o registo do Muse. Uma aprovação aqui só conta depois de registada lá.
          </p>
          {msgErr && <p className="bad-text">Não consegui ler as mensagens: {msgErr}</p>}
          <ol className="msgs">
            {messages.length === 0 && <li className="muted">Ainda não há mensagens em {CHANNEL_LABEL[channel]}.</li>}
            {messages.map((m) => (
              <Message key={m.id} m={m} parent={m.reply_to ? byId.get(m.reply_to) : undefined} />
            ))}
          </ol>
          <form action={postAsAntonio} className="composer">
            <input type="hidden" name="canal" value={channel} />
            <div className="row">
              <select name="tipo" defaultValue={antonioKinds[0]} aria-label="Tipo">
                {antonioKinds.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
              </select>
              <select name="ref_tipo" defaultValue="" aria-label="Referência">
                <option value="">Sem referência</option>
                {REF_TYPES.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
              <input name="ref_id" placeholder="id do produto / tarefa" maxLength={200} />
            </div>
            {channel === 'alteracoes' && (
              <div className="row">
                <input name="antes" placeholder="Antes" maxLength={500} />
                <input name="depois" placeholder="Depois" maxLength={500} />
                <input name="porque" placeholder="Porquê" maxLength={500} />
              </div>
            )}
            <textarea name="texto" rows={3} maxLength={4000} placeholder="Escreve como António. Usa @muse, @claude ou @gemini para chamar alguém." required />
            <div className="row end">
              <small className="muted">Chamar alguém não o acorda: responde no próximo sync ou quando for chamado a trabalhar.</small>
              <Submit className="btn primary" pending="A enviar…">Enviar</Submit>
            </div>
          </form>
        </section>

        <aside className="card team-side">
          <h2>Equipa</h2>
          <ul className="team-list">
            {data.presence.map((p) => (
              <li key={p.agent}>
                <Avatar agent={p.agent} size={40} dim={p.signal !== 'vivo'} />
                <div>
                  <b>{AUTHOR_LABEL[p.agent]}</b>
                  <small>
                    {!data.tokens[p.agent] ? 'sem token: ainda não ligado' : p.signal === 'nunca' ? 'nunca comunicou estado' : p.signal === 'sem_sinal' ? `sem sinal desde ${when(p.since!)}` : `desde ${when(p.since!)}`}
                    {data.calls[p.agent] > 0 ? ` · ${data.calls[p.agent]} chamada(s) por atender` : ''}
                  </small>
                </div>
                <form action={toggleAgent}>
                  <input type="hidden" name="canal" value={channel} />
                  <input type="hidden" name="agent" value={p.agent} />
                  <input type="hidden" name="on" value={settings.agents[p.agent] ? '0' : '1'} />
                  <Submit className="btn sm" pending="…">{settings.agents[p.agent] ? 'Desligar' : 'Ligar'}</Submit>
                </form>
              </li>
            ))}
          </ul>
          <p className="muted small">
            Os agentes só publicam nos syncs (06:30, 07:30, 19:30, 20:30, ±30 min) ou quando chamados, e nunca respondem a respostas de outros agentes.
          </p>
        </aside>
      </div>
    </>
  )
}
