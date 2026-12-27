import Link from 'next/link'
import { LiveRefresh } from '../live'
import { Flash } from '../ui'
import { Submit } from '../submit'
import { etsyStatus } from '@/lib/etsy'
import { savedListings } from '@/lib/prune-guard'
import { LEVELS, shopBaseline, type Level } from '@/lib/prune-score'
import { getPruneSettings, getPrunerState, listInventory, simulateLevels, type InventoryRow } from '@/lib/pruner'
import { cutAllNow, protect, renew, runNow, saveSettings } from './actions'

export const maxDuration = 300

const TABS = [
  { key: 'cut', label: 'A cortar' },
  { key: 'watch', label: 'A vigiar' },
  { key: 'keep', label: 'A manter' },
  { key: 'protected', label: 'Protegidos' },
  { key: 'new', label: 'Novos' },
  { key: 'off', label: 'Renovação desligada' },
] as const
type TabKey = (typeof TABS)[number]['key']

const DAY = 86_400_000
const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('pt-PT', { day: '2-digit', month: 'short', year: '2-digit' }) : '—')
const ago = (iso: string | null) => {
  if (!iso) return '—'
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  return m < 60 ? `há ${m} min` : m < 1440 ? `há ${Math.round(m / 60)} h` : `há ${Math.round(m / 1440)} dias`
}
const MODE_LABEL = { off: 'Desligado', report: 'Só relatório', auto: 'Automático' } as const

function ScoreBar({ v }: { v: number | null }) {
  const n = v ?? 0
  const color = n < 50 ? 'var(--p-red)' : n < 70 ? 'var(--p-amber)' : 'var(--p-green)'
  return (
    <div className="scorebar" title={`${n}/100`}>
      <i style={{ width: `${n}%`, background: color }} />
      <b>{v ?? '—'}</b>
    </div>
  )
}

function Row({ r }: { r: InventoryRow }) {
  const age = r.created_at ? Math.floor((Date.now() - new Date(r.created_at).getTime()) / DAY) : null
  return (
    <tr>
      <td className="t">
        <Link href={`/admin/etsy/${r.listing_id}`}>{r.title}</Link>
        {r.url && <small><a href={r.url} target="_blank" rel="noreferrer">ver no Etsy ↗</a></small>}
        <small>{r.reason}</small>
        {r.action_error && <small className="err">Erro no Etsy: {r.action_error}</small>}
      </td>
      <td className="n">{age != null ? `${age} d` : '—'}</td>
      <td className="n">{r.views.toLocaleString('pt-PT')}{r.views_30d != null && <small>{r.views_30d} em 30 d</small>}</td>
      <td className="n">{r.favorers}</td>
      <td className="n">{r.sales}{r.sales ? <small>últ. {fmtDate(r.last_sale_at)}</small> : null}</td>
      <td className="n">${Number(r.expected_revenue ?? 0).toFixed(2)}</td>
      <td><ScoreBar v={r.score} /></td>
      <td className="n">
        {r.auto_renew ? <span className="badge active">Liga</span> : <span className="badge failed">Desligada</span>}
        <small>{r.auto_renew ? 'renova a' : 'sai a'} {fmtDate(r.ending_at)}</small>
      </td>
      <td>
        <div className="actions tight">
          {r.protected ? (
            <form action={protect}><input type="hidden" name="id" value={r.listing_id} /><input type="hidden" name="on" value="0" /><button className="btn sm">Desproteger</button></form>
          ) : (
            <form action={protect}><input type="hidden" name="id" value={r.listing_id} /><input type="hidden" name="on" value="1" /><button className="btn sm">Proteger</button></form>
          )}
          {r.auto_renew ? (
            <form action={renew}><input type="hidden" name="id" value={r.listing_id} /><input type="hidden" name="on" value="0" /><button className="btn sm danger">Cortar já</button></form>
          ) : (
            <form action={renew}><input type="hidden" name="id" value={r.listing_id} /><input type="hidden" name="on" value="1" /><button className="btn sm">Repor</button></form>
          )}
        </div>
      </td>
    </tr>
  )
}

export default async function Cleanup({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; tab?: string; live?: string; todos?: string }> }) {
  const { ok, error, tab: tabParam, live, todos } = await searchParams
  const [etsy, settings, state, all] = await Promise.all([etsyStatus(), getPruneSettings(), getPrunerState(), listInventory()])
  const rows = all.filter((r) => r.state === 'active')
  const tab = (TABS.some((t) => t.key === tabParam) ? tabParam : 'cut') as TabKey
  const inTab = (r: InventoryRow, k: TabKey) => (k === 'off' ? !r.auto_renew : r.decision === k)
  const shown = rows.filter((r) => inTab(r, tab)).slice(0, todos ? 2000 : 100)
  const count = (k: TabKey) => rows.filter((r) => inTab(r, k)).length

  const now = Date.now()
  const base = shopBaseline(rows.filter((r) => r.created_at && now - new Date(r.created_at).getTime() > 30 * DAY))
  const sim = rows.length ? simulateLevels(rows, settings, base.cr) : null
  const offCount = count('off')
  const cutCount = count('cut')
  const cutPending = rows.filter((r) => r.decision === 'cut' && r.auto_renew).length
  const savedCount = savedListings(rows).length
  const saving = savedCount * settings.renewFee * 3
  const guard = (state.last_result?.actions ?? {}) as { held?: number; guardError?: string | null }
  const running = live === '1' && (!state.last_run || now - new Date(state.last_run).getTime() > 60_000)

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Limpeza da loja</h1>
          <p>
            Corta os anúncios que não pagam a renovação. Cortar = desligar a renovação automática: o anúncio fica até ao fim do período que já pagaste e sai sozinho. Nada é apagado.
          </p>
        </div>
        <div className="actions">
          <form action={runNow}>
            <Submit className="btn" disabled={!etsy.connected} pending="A pedir análise…">Analisar agora</Submit>
          </form>
          <form action={cutAllNow}>
            <Submit className="btn primary" disabled={!etsy.connected || !state.sales_ok || !cutPending} pending="A cortar…">
              {cutPending ? `Cortar todos agora (${cutPending})` : 'Nada para cortar'}
            </Submit>
          </form>
        </div>
      </div>

      <Flash ok={ok} error={error} />
      <LiveRefresh active={running} />

      {!etsy.connected && <div className="alert error">Liga a loja Etsy nas <Link href="/admin/definicoes">Definições</Link>.</div>}
      {etsy.connected && state.last_run && state.sales_ok === false && (
        <div className="alert info">
          <b>Falta o acesso às vendas.</b> Sem saber o que cada anúncio vendeu, o gestor não corta nada. Vai a{' '}
          <Link href="/admin/definicoes">Definições</Link>, carrega em <b>Desligar</b> e depois em <b>Ligar loja Etsy</b> (o Etsy vai pedir também &quot;ver transações&quot;).
          {' '}O botão “Cortar todos agora” fica ativo assim que as vendas forem lidas.
          {state.sales_error && <small style={{ display: 'block', marginTop: 4, opacity: 0.8 }}>{state.sales_error.slice(0, 160)}</small>}
        </div>
      )}

      {guard.guardError && (
        <div className="alert error">
          <b>Última passagem sem cortes.</b> Não consegui ler as encomendas pendentes no Etsy, e sem isso não corto nada.
          <small style={{ display: 'block', marginTop: 4, opacity: 0.8 }}>{guard.guardError.slice(0, 160)}</small>
        </div>
      )}
      {!!guard.held && <div className="alert info">{guard.held === 1 ? '1 anúncio ficou' : `${guard.held} anúncios ficaram`} por cortar na última passagem: encomenda pendente.</div>}

      <div className="kpis">
        <div className="kpi"><span>Anúncios ativos</span><b>{rows.length.toLocaleString('pt-PT')}</b><small>analisados {ago(state.last_inventory_sync ?? null)} · todos os dias às 06:00</small></div>
        <Link className="kpi" href="?tab=cut"><span>A cortar</span><b>{cutCount}</b><small>{settings.mode === 'auto' ? 'cortados na análise diária (06:00)' : 'à espera de decisão'}</small></Link>
        <Link className="kpi" href="?tab=off"><span>Já cortados</span><b>{offCount}</b><small>saem no fim do período</small></Link>
        <div className="kpi"><span>Poupança / ano</span><b>${saving.toFixed(0)}</b><small>{savedCount} anúncios × 3 renovações × $0.20</small></div>
      </div>

      <div className="grid-2 cleanup">
        <section className="panel">
          <header>
            <h2>Anúncios</h2>
            <span className="muted">{MODE_LABEL[settings.mode]} · nível {LEVELS[settings.level].label.toLowerCase()}</span>
          </header>
          <div className="body" style={{ paddingBottom: 0 }}>
            <div className="tabs">
              {TABS.map((t) => (
                <Link key={t.key} href={`?tab=${t.key}`} className={tab === t.key ? 'on' : ''}>{t.label} {count(t.key)}</Link>
              ))}
            </div>
          </div>
          {shown.length ? (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr><th>Anúncio</th><th>Idade</th><th>Views</th><th>Fav.</th><th>Vendas</th><th>Receita esp.</th><th>Pontuação</th><th>Renovação</th><th /></tr>
                </thead>
                <tbody>{shown.map((r) => <Row key={r.listing_id} r={r} />)}</tbody>
              </table>
              {count(tab) > shown.length && <p className="muted" style={{ padding: '10px 18px' }}>A mostrar os primeiros {shown.length} de {count(tab)}. <Link href={`?tab=${tab}&todos=1`}>Mostrar todos</Link></p>}
            </div>
          ) : (
            <div className="empty-state">{rows.length ? 'Nada nesta lista.' : 'Ainda não há análise. Carrega em “Analisar agora”.'}</div>
          )}
        </section>

        <div>
          <section className="panel">
            <header><h2>Regras</h2></header>
            <form action={saveSettings} className="body form">
              <div className="levels">
                {(Object.keys(LEVELS) as Level[]).map((k) => (
                  <label key={k} className={`level ${settings.level === k ? 'on' : ''}`}>
                    <input type="radio" name="level" value={k} defaultChecked={settings.level === k} />
                    <b>{LEVELS[k].label}</b>
                    <span>{LEVELS[k].hint}</span>
                    {sim && <em>{sim[k]} a cortar</em>}
                  </label>
                ))}
              </div>
              <label>
                Modo
                <select name="mode" defaultValue={settings.mode}>
                  <option value="auto">Automático: todos os dias às 06:00 desliga a renovação</option>
                  <option value="report">Só relatório: eu decido</option>
                  <option value="off">Desligado</option>
                </select>
              </label>
              <div className="form-row">
                <label>Idade mínima (dias)<input name="minAgeDays" type="number" defaultValue={settings.minAgeDays} /></label>
                <label>Protege com favoritos ≥<input name="protectFavorites" type="number" defaultValue={settings.protectFavorites} /></label>
                <label>Máx. alterações/dia<input name="dailyCap" type="number" defaultValue={settings.dailyCap} /></label>
              </div>
              <Submit className="btn primary" pending="A recalcular…">Guardar e recalcular</Submit>
            </form>
          </section>

          <section className="panel">
            <header><h2>Como decide</h2></header>
            <div className="body formula">
              <ol>
                <li><b>Views por dia</b>: últimos 30 dias (quando já há histórico) ou a média de toda a vida.</li>
                <li>
                  <b>Hipótese de venda por view</b>, puxada para a média da tua loja ({(base.cr * 100).toFixed(2)}%) até haver views suficientes:
                  <code>p = (vendas + 0,15 × favoritos + 300 × média) ÷ (views + 300)</code>
                </li>
                <li><b>Vendas esperadas em 4 meses</b> = views/dia × 120 × p</li>
                <li><b>Receita esperada</b> = vendas esperadas × (preço − 9,5% − $0,45 de taxas por venda)</li>
                <li><b>Pontuação</b> = receita ÷ (receita + mínimo do nível) × 100. Abaixo de 50 corta; 50–70 vigia.</li>
              </ol>
              <p className="muted">
                {settings.level === 'interesse'
                  ? `Regra ativa: só fica quem vendeu nos últimos 12 meses. Nunca corta anúncios com menos de ${settings.minAgeDays} dias nem os que protegeres. A fórmula acima serve só para ordenar.`
                  : `Nunca corta: anúncios com menos de ${settings.minAgeDays} dias, com venda nos últimos 12 meses, com ${settings.protectFavorites}+ favoritos, ou protegidos por ti.`}{' '}
                Se um anúncio cortado volta a vender, a renovação é religada sozinha.
              </p>
              <p className="muted">
                Nunca corta um anúncio com encomenda pendente, em nenhum nível. As mensagens de clientes não são lidas, porque a API do Etsy não as dá: se houver uma conversa em aberto, carrega em “Proteger” nesse anúncio.
              </p>
            </div>
          </section>
        </div>
      </div>
    </>
  )
}
