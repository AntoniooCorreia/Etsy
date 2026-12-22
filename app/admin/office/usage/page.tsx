import Link from 'next/link'
import { apiUsage, currentUsage, usageHistory } from '@/lib/usage'
import {
  PERIOD_LABEL, PROVIDER_LABEL, STALE_HOURS, cellsFor, measureText, pctText, toLisbonInput,
  type ApiUsage, type UsageProvider, type UsageRecord,
} from '@/lib/usage-shared'
import { LiveRefresh } from '../../live'
import { Flash } from '../../ui'
import { ManualCell, by, whenY } from './parts'
import './usage.css'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Usage' }

const safe = async <T,>(p: Promise<T>): Promise<T | null> =>
  p.catch((e) => {
    console.error('usage: leitura falhou', e)
    return null
  })

export default async function UsagePage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const sp = await searchParams
  const [records, history, api] = await Promise.all([safe(currentUsage()), safe(usageHistory()), safe(apiUsage())])
  const now = new Date()

  return (
    <>
      <LiveRefresh active interval={60000} />
      <div className="crumbs"><Link href="/admin/office">Office</Link> / Usage</div>
      <div className="page-head">
        <div>
          <h1>Usage</h1>
          <p>Quanto cada um já usou e quanto resta, por semana, dia e janela de 5 horas. Horas de Lisboa.</p>
        </div>
      </div>
      <Flash ok={sp.ok} error={sp.error} />

      {!records && <div className="alert error">Não consegui ler os registos manuais. Isto não quer dizer que não existam.</div>}

      <Provider title="Muse" about="Não há ligação automática. O número entra à mão." provider="muse" records={records} now={now} />
      <Provider
        title="Claude"
        about="Subscrição do Claude.ai. A app não tem acesso a estes limites, por isso o número é copiado do painel de uso."
        provider="claude" records={records} now={now}
      />
      <Provider
        title="Gemini / Antigravity"
        about="Subscrição do Google usada no Antigravity. O número vem do comando «agy usage», que só corre no computador onde a conta tem sessão."
        provider="antigravity_gemini" records={records} now={now}
      >
        <h3>{PROVIDER_LABEL.antigravity_outros}</h3>
        {records && <Cells provider="antigravity_outros" records={records} now={now} />}
        <h3>API do Gemini usada por esta app</h3>
        <p className="muted">Contador da própria app (reuniões, presença e tarefas, com as falhadas). É outra quota: não entra na do Antigravity.</p>
        {api ? <ApiCells api={api} /> : <p className="bad-text">Não consegui ler o contador de chamadas.</p>}
      </Provider>

      <section className="panel">
        <header><h2>Últimos registos manuais</h2></header>
        <div className="body">
          {!history ? <p className="bad-text">Não consegui ler o histórico.</p> : history.length === 0 ? <p className="muted">Ainda não há registos.</p> : (
            <ul className="usage-history">
              {history.map((r) => (
                <li key={r.id}>
                  <b>{PROVIDER_LABEL[r.provider]} · {PERIOD_LABEL[r.period]}: {r.pct === null ? 'anulado' : measureText({ measure: r.measure, pct: Number(r.pct) })}</b>
                  <small>Visto {whenY(r.observed_at)} · fonte: {r.source} · registado por {by(r.recorded_by)} {whenY(r.created_at)}{r.note ? ` · ${r.note}` : ''}</small>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <p className="muted usage-rules">
        Um registo manual fica «desatualizado» quando a janela renova ou quando passam {STALE_HOURS['5h']} h (janela de 5 horas), {STALE_HOURS.diario} h (diário), {STALE_HOURS.semanal} h (semanal) ou {STALE_HOURS.sem_periodo} h (sem período) desde que foi visto.
      </p>
    </>
  )
}

function Provider({ title, about, provider, records, now, children }: { title: string; about: string; provider: UsageProvider; records: UsageRecord[] | null; now: Date; children?: React.ReactNode }) {
  return (
    <section className="panel usage-provider">
      <header><h2>{title}</h2></header>
      <div className="body">
        <p className="muted">{about}</p>
        {records && <Cells provider={provider} records={records} now={now} />}
        {children}
      </div>
    </section>
  )
}

function Cells({ provider, records, now }: { provider: UsageProvider; records: UsageRecord[]; now: Date }) {
  return (
    <div className="usage-cells">
      {cellsFor(records, provider, now).map((c) => <ManualCell key={c.period} provider={provider} cell={c} nowInput={toLisbonInput(now)} />)}
    </div>
  )
}

const calls = (n: number) => (n === 1 ? 'chamada' : 'chamadas')

function ApiCells({ api }: { api: ApiUsage }) {
  const src = <dl><div><dt>Fonte</dt><dd>contador da app (shop.gemini_calls)</dd></div><div><dt>Lido</dt><dd>{whenY(api.readAt)}</dd></div></dl>
  const used = api.dayCap > 0 ? Math.min(100, (api.day / api.dayCap) * 100) : null
  const auto = <span className="usage-tag auto">Automático</span>
  return (
    <div className="usage-cells">
      <article className="usage-cell">
        <header><h4>Últimas 5 horas</h4>{auto}</header>
        <p className="usage-big">{api.last5h} <small>{calls(api.last5h)}</small></p>
        <p className="usage-derived">A app não tem teto para 5 horas.</p>
        {src}
      </article>
      <article className="usage-cell">
        <header><h4>Diário</h4>{auto}</header>
        <p className="usage-big">{api.day} <small>de {api.dayCap} chamadas</small></p>
        {used !== null && <div className="usage-bar" aria-hidden><i style={{ width: `${used}%` }} /></div>}
        <p className="usage-derived">Restam {Math.max(0, api.dayCap - api.day)} <em>derivado: teto − usadas{used !== null ? ` (${pctText(Math.round(used))} usado)` : ''}</em></p>
        <dl><div><dt>Renova</dt><dd>à meia-noite de Lisboa (teto da app, não da Google)</dd></div></dl>
        {src}
      </article>
      <article className="usage-cell">
        <header><h4>Últimos 7 dias</h4>{auto}</header>
        <p className="usage-big">{api.last7d} <small>{calls(api.last7d)}</small></p>
        <p className="usage-derived">A app não tem teto semanal.</p>
        {src}
      </article>
    </div>
  )
}
