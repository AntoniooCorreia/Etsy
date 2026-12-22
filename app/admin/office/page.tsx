import { randomUUID } from 'node:crypto'
import { Patrick_Hand } from 'next/font/google'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getOverview } from '@/lib/dash'
import { getLive } from '@/lib/kpis-live'
import { geminiConfigured } from '@/lib/gemini'
import { listTasks, productionStatus } from '@/lib/gemini-producao'
import { apiUsage, currentUsage } from '@/lib/usage'
import { usageBoard } from '@/lib/usage-shared'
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
  listPresenceEvents,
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
import { AntigravityForm } from './antigravity'
import { Avatar } from './avatars'
import { Message, when } from './messages'
import { KpiLive } from './kpi-live'
import { OfficeScene } from './scene'
import { callGemini, postAsAntonio, toggleAgent, togglePause } from './actions'
import { ProductionSwitch, TASK_STATE } from './gemini/parts'
import { JOBS_DAYS, buildJobs } from './jobs'
import { UsageCard } from './usage/board'
import type { OfficeData } from './types'
import './office.css'
import './kpi-board.css'

const chalk = Patrick_Hand({ weight: '400', subsets: ['latin', 'latin-ext'], display: 'swap' })

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Office' }
// "Chamar Gemini" espera pela resposta (15 s) e ligar a produção põe a fila a andar depois da resposta
export const maxDuration = 300

const safe = async <T,>(p: Promise<T>, fallback: T): Promise<[T, string | null]> => {
  try {
    return [await p, null]
  } catch (e) {
    return [fallback, e instanceof Error ? e.message : String(e)]
  }
}

const PAGE = 80

export default async function Office({ searchParams }: { searchParams: Promise<{ canal?: string; tarefa?: string; antes?: string; ok?: string; error?: string }> }) {
  const sp = await searchParams
  // as reuniões têm página própria (lista, resumo e transcrição)
  if (sp.canal === 'reunioes') redirect('/admin/office/reunioes')
  // "todos" = todos os canais juntos, por ordem, cada mensagem com o seu canal
  const all = sp.canal === 'todos'
  const channel: Channel = CHANNELS.includes(sp.canal as Channel) ? (sp.canal as Channel) : 'geral'
  const before = sp.antes && !Number.isNaN(Date.parse(sp.antes)) ? new Date(sp.antes).toISOString() : undefined
  const viewKey = all ? 'todos' : channel

  const settings = await roomSettings()
  const now = new Date()
  const jobsSince = new Date(now.getTime() - JOBS_DAYS * 864e5)
  const [[rows, presErr], [messages, msgErr], [callLists, callsErr], [overview], [gemini], events, [tasks, tasksErr], [kpis, kpisErr], [usage], [api]] = await Promise.all([
    safe(listPresence(), []),
    safe(listMessages({ channel: all ? undefined : channel, before, limit: PAGE + 1 }), [] as TeamMessage[]),
    safe(Promise.all(AGENTS.map((a) => pendingCalls(a))), AGENTS.map(() => [] as TeamMessage[])),
    safe(getOverview(), null),
    safe(productionStatus(), null),
    Promise.all(AGENTS.map((a) => safe(listPresenceEvents(a, jobsSince), []))),
    safe(listTasks(), []),
    safe(getLive().then((r) => r.live), null),
    safe(currentUsage(), null),
    safe(apiUsage(now), null),
  ])
  // pediu-se uma a mais só para saber se há mensagens mais antigas
  const hasOlder = messages.length > PAGE
  if (hasOlder) messages.shift()
  const olderHref = hasOlder ? `/admin/office?canal=${viewKey}&antes=${encodeURIComponent(messages[0].created_at)}` : null
  const byId = new Map(messages.map((m) => [m.id, m]))
  // pelo painel o António não aprova nem corta: isso é do Muse
  const antonioKinds = KINDS_BY_CHANNEL[channel].filter((k) => ANTONIO_KINDS.includes(k))

  const presence = AGENTS.map((a) => shownPresence(a, rows.find((r) => r.agent === a), now))
  // fila do Gemini: tudo o que está em aberto e o que terminou nos últimos dias
  const queue = tasks
    .map((t) => ({ ...t, label: TASK_STATE[t.state][0] }))
    .filter((t) => (t.state !== 'done' && t.state !== 'rejected') || Date.parse(t.finished_at ?? t.created_at) > jobsSince.getTime())

  const data: OfficeData = {
    presence,
    jobs: Object.fromEntries(
      AGENTS.map((a, i) => [a, {
        items: buildJobs({ shown: presence[i], presence: rows.find((r) => r.agent === a), events: events[i][0], calls: callLists[i], queue: a === 'gemini' ? queue : [], now }),
        failed: [presErr && 'o estado atual', events[i][1] && 'o histórico', callsErr && 'as chamadas', a === 'gemini' && tasksErr && 'a fila do Gemini'].filter((x) => typeof x === 'string'),
      }]),
    ) as OfficeData['jobs'],
    // o Gemini fala pela ponte do servidor (GEMINI_API_KEY); não precisa de token próprio
    tokens: Object.fromEntries(AGENTS.map((a) => [a, tokenConfigured(a) || (a === 'gemini' && geminiConfigured())])) as Record<Agent, boolean>,
    calls: Object.fromEntries(AGENTS.map((a, i) => [a, callLists[i].length])) as Record<Agent, number>,
    paused: settings.paused,
    enabled: settings.agents,
    kpis: overview
      ? {
          // os mesmos números do quadro de giz; shop.sales só se o quadro não carregar
          sales30: kpis?.board.last30.orders ?? overview.kpis.sales_30,
          revenue30: kpis?.board.last30.revenue ?? overview.kpis.revenue_30,
          active: overview.shop.active,
          views7: kpis?.traffic?.week?.views ?? overview.shop.views_7d,
          favs7: kpis?.traffic?.week?.favorers ?? overview.shop.favs_7d,
          syncedAt: kpis?.sources.find((s) => s.key === 'listings')?.readAt ?? overview.shop.synced_at,
        }
      : null,
    usage: usage && usageBoard(usage, api, now),
    now: now.toISOString(),
  }

  return (
    <>
      {/* a ler mensagens antigas não se atualiza sozinho, para não saltar a página */}
      <LiveRefresh active={!before} interval={20000} />
      <div className="page-head">
        <div>
          <h1>Office</h1>
          <p>A equipa do AntonioLabHQ: onde cada um está agora (estado comunicado pelo próprio agente) e a sala da equipa.</p>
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

      {kpis ? <KpiLive initial={kpis} fontClass={chalk.className} /> : <p className="bad-text">Não consegui ler os KPIs da loja: {kpisErr}</p>}
      <UsageCard board={data.usage} />

      <div className="office-grid">
        <section className="card room-chat">
          <div className="chat-head">
            <h2>Sala da equipa</h2>
            <nav className="tabs">
              <Link href="/admin/office?canal=todos" className={all ? 'on' : ''}>Todos</Link>
              {CHANNELS.filter((c) => c !== 'reunioes').map((c) => (
                <Link key={c} href={`/admin/office?canal=${c}`} className={!all && c === channel ? 'on' : ''}>{CHANNEL_LABEL[c]}</Link>
              ))}
              <Link href="/admin/office/reunioes">Reuniões</Link>
            </nav>
          </div>
          <p className="chat-note">
            O chat é o canal; a fonte de verdade das aprovações continua a ser o registo do Muse. Uma aprovação aqui só conta depois de registada lá.
          </p>
          {msgErr && <p className="bad-text">Não consegui ler as mensagens: {msgErr}</p>}
          <ol className="msgs">
            {olderHref && <li className="older"><Link href={olderHref}>Ver mensagens mais antigas</Link></li>}
            {messages.length === 0 && <li className="muted">Ainda não há mensagens{all ? '' : ` em ${CHANNEL_LABEL[channel]}`}.</li>}
            {messages.map((m) => (
              <Message key={m.id} m={m} parent={m.reply_to ? byId.get(m.reply_to) : undefined} showChannel={all} />
            ))}
            {before && <li className="older"><Link href={`/admin/office?canal=${viewKey}`}>Voltar às mais recentes</Link></li>}
          </ol>
          {all ? (
            <p className="muted small composer-note">Para escrever, escolhe um canal.</p>
          ) : (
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
          )}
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
          {geminiConfigured() && (
            <form action={callGemini}>
              <input type="hidden" name="pedido" value={randomUUID()} />
              <Submit className="btn sm" pending="A chamar…" disabled={settings.paused || !settings.agents.gemini || !gemini || gemini.hoje >= gemini.daily_cap}>
                Chamar Gemini
              </Submit>{' '}
              <small className="muted">
                {!gemini ? 'Não consegui ler o contador.' : `Chamadas hoje: ${gemini.hoje} de ${gemini.daily_cap} (reuniões e tarefas usam o mesmo teto).`}
              </small>
            </form>
          )}
          <AntigravityForm gemini={rows.find((r) => r.agent === 'gemini')} suggested={typeof sp.tarefa === 'string' ? sp.tarefa : undefined} now={now} />
          <ProductionSwitch s={gemini} compact />
          <p className="muted small">
            Os agentes só publicam nos syncs (06:30, 07:30, 19:30, 20:30, ±30 min) ou quando chamados, e nunca respondem a respostas de outros agentes.
          </p>
        </aside>
      </div>
    </>
  )
}
