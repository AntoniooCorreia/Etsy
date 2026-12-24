/**
 * Testes da atividade automática do Piso 2 (Trading Floor) ligada ao Claude Auto trading (Bottrading).
 * npm run test:trading
 */
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { NextRequest } from 'next/server'
import { buildTradingSnapshot, type BotRawData, type TradingOverrideStore } from '../lib/trading-activity-shared'
import { tradingPlaceFor, tradingRouteBetween } from '../app/admin/trading/3d/trading-layout'

const dom = new JSDOM('<!doctype html><body><div id="app"></div></body>', { url: 'http://localhost/admin/trading' })
const { window } = dom
Object.assign(globalThis, {
  window,
  self: window,
  document: window.document,
  localStorage: window.localStorage,
  HTMLElement: window.HTMLElement,
  IS_REACT_ACT_ENVIRONMENT: true,
})

let n = 0
let chain: Promise<void> = Promise.resolve()
const t = (name: string, fn: () => void | Promise<void>) => {
  chain = chain.then(async () => {
    await fn()
    n++
    console.log('ok', name)
  })
}

const NOW = new Date('2026-12-24T11:15:00Z')

const sampleRaw = (over: Partial<BotRawData> = {}): BotRawData => ({
  ok: true,
  partial: false,
  error: null,
  runs: [
    {
      id: 'nq-mix-alvo5__dev',
      variant: 'nq-mix-alvo5',
      period: 'dev',
      verdict: 'PASSA (NQ +0.143R por trade, t 3.63, 1580 trades)',
      created_at: '2026-12-24T10:30:00Z',
      pooled: { n: 1580, t: 3.63, meanR: 0.143 },
    },
    {
      id: 'nq-scalp-bad__dev',
      variant: 'nq-scalp-bad',
      period: 'dev',
      verdict: 'REPROVADA (NQ +0.046R, t 1.52)',
      created_at: '2026-12-23T18:00:00Z',
      pooled: { n: 974, t: 1.52, meanR: 0.046 },
    },
  ],
  agentLog: [
    {
      id: 1254,
      at: '2026-12-24T05:40:32Z',
      kind: 'demo',
      message: '#D5 NQ: fechou #431/#438 IBS 16:00 +0.80R (+795 USD)',
      details: ['Motivo: IBS > 0.7 as 16:00'],
    },
  ],
  accounts: [
    { id: 6, name: 'NAS100 (#715)', venue: 'cfd', balance: 1000, start_balance: 1000, last_run: '2026-12-24T11:11:01Z' },
    { id: 7, name: 'NAS100 Lucid (#790)', venue: 'cfd', balance: 980.51, start_balance: 1000, last_run: '2026-12-24T11:11:01Z' },
  ],
  positions: [],
  journal: [],
  pauses: [],
  nqLive: {
    updated_at: '2026-12-24T05:40:24Z',
    value: {
      px: 28153.5,
      estrategias: [{ estrategia: '#431 noite', agora: 'sem sinal' }],
    },
  },
  nasLive: {
    updated_at: '2026-12-24T11:11:18Z',
    value: {
      px: 27941.5,
      saldo: 1033.9,
      estrategias: [{ estrategia: 'rutura Globex (TP 5R)', agora: 'sem sinal' }],
    },
  },
  nasLive731: {
    updated_at: '2026-12-24T11:11:21Z',
    value: {
      px: 27941.5,
      saldo: 980.51,
      estrategias: [{ estrategia: 'rutura da manha (metade no DOL)', agora: 'sem sinal' }],
    },
  },
  nasPx: {
    updated_at: '2026-12-24T11:14:00Z',
    value: { at: '2026-12-24T11:14:00Z', px: 27943.0, bid: 27942.1, offer: 27943.9, estado: 'TRADEABLE' },
  },
  nasPx731: null,
  nasHost: { updated_at: '2026-12-24T11:10:02Z', value: { log: 'US100 27929.00 | 0 aberta(s)' } },
  ranking: {
    updated_at: '2026-12-24T08:00:00Z',
    value: { top: [{ pos: 1, num: '#715', score: 68.2, win: 46.5, t: 5.26, n: 3403, passa: true, nota: '#511 com TP 5R' }] },
  },
  ...over,
})

t('mapeia Tomás (backtesting), Rafael (procura trades NQ), Inês (risco) e Maurício (aprova/vê todos)', () => {
  const snap = buildTradingSnapshot(sampleRaw(), null, NOW)
  assert.equal(snap.source, 'live')

  // Tomás: backtesting
  assert.equal(snap.traders.tomas.state, 'a_trabalhar')
  assert.equal(snap.traders.tomas.location, 'gabinete')
  assert.match(snap.traders.tomas.headline, /PASSA/)
  assert.equal(snap.overview.totalRuns, 2)
  assert.equal(snap.overview.passedRuns, 1)

  // Rafael: procura trades NQ
  assert.equal(snap.traders.rafael.state, 'a_trabalhar')
  assert.equal(snap.traders.rafael.location, 'gabinete')
  assert.match(snap.traders.rafael.headline, /A procurar trades NQ/)
  assert.equal(snap.market.price, 27943)

  // Inês: risco
  assert.equal(snap.traders.ines.state, 'a_trabalhar')
  assert.match(snap.traders.ines.headline, /risco/i)
  assert.equal(snap.overview.riskLevel, 'atencao') // Lucid -1.95%

  // Maurício: vê todos e tem fila de aprovações pendentes
  assert.equal(snap.traders.mauricio.state, 'a_rever')
  assert.match(snap.traders.mauricio.headline, /Vê todos \(3\/3\)/)
  assert.equal(snap.traders.mauricio.items.length, 3)
  assert.ok(snap.overview.pendingApprovals >= 2)
})

t('posição cripto legada K1 não desvia o Rafael da procura de trades NQ', () => {
  const raw = sampleRaw({
    positions: [
      { id: 16, account: 1, coin: 'eth', strategy: 'k-sma200-4h', status: 'open', entry_time: '2026-12-24T08:00:00Z', entry_price: 1552, stop: 1443, risk_eur: 991, pnl_eur: null, r: null, side: 1 },
    ],
  })
  const snap = buildTradingSnapshot(raw, null, NOW)
  assert.match(snap.traders.rafael.headline, /A procurar trades NQ/)
  assert.doesNotMatch(snap.traders.rafael.headline, /ETH/i)
  assert.match(snap.traders.ines.metrics[3].value, /991 €/)
})

t('sinal ativo NQ e pausa de risco atualizam Rafael, Inês e Maurício automaticamente', () => {
  const raw = sampleRaw({
    nasLive: {
      updated_at: '2026-12-24T11:14:00Z',
      value: {
        px: 27955,
        saldo: 1033.9,
        estrategias: [{ estrategia: 'rutura Globex (TP 5R)', agora: 'LONG gatilho 27955' }],
      },
    },
    pauses: [{ account: 7, reason: 'Drawdown diário atingido', at: '2026-12-24T11:12:00Z' }],
  })
  const snap = buildTradingSnapshot(raw, null, NOW)
  assert.match(snap.traders.rafael.headline, /Sinal NQ · rutura Globex/)
  assert.equal(snap.overview.riskLevel, 'bloqueado')
  assert.equal(snap.traders.ines.state, 'a_rever')
  assert.match(snap.traders.ines.headline, /BLOQUEADO/)
  assert.ok(snap.approvals.some((a) => a.owner === 'rafael' && a.kind === 'trade'))
})

t('override direto do Claude Auto trading vence enquanto válido e expira após TTL', () => {
  const store: TradingOverrideStore = {
    traders: {
      tomas: {
        state: 'a_trabalhar',
        task: 'Lote 100 testes X500 · 70/100',
        detail: 'A correr walk-forward 2024-2026',
        by: 'claude',
        updatedAt: '2026-12-24T11:10:00Z',
        expiresAt: '2026-12-24T11:45:00Z',
      },
      rafael: {
        state: 'descanso',
        task: 'Expirado',
        by: 'claude',
        updatedAt: '2026-12-24T09:00:00Z',
        expiresAt: '2026-12-24T10:00:00Z',
      },
    },
  }
  const snap = buildTradingSnapshot(sampleRaw(), store, NOW)
  assert.equal(snap.traders.tomas.source, 'claude_autotrading')
  assert.equal(snap.traders.tomas.headline, 'Lote 100 testes X500 · 70/100')
  // o override expirado do Rafael é ignorado e volta ao Bottrading ao vivo
  assert.equal(snap.traders.rafael.source, 'bottrading')
  assert.match(snap.traders.rafael.headline, /A procurar trades NQ/)
})

t('decisões do Maurício (aprovar/cortar) e reunião pós-teste atualizam fila e sala 3D de todos', () => {
  const first = buildTradingSnapshot(sampleRaw(), null, NOW)
  const approvals: TradingOverrideStore['approvals'] = {}
  for (const a of first.approvals) {
    approvals[a.id] = { decision: 'aprovado', note: 'Avança para paper congelado', by: 'mauricio', at: '2026-12-24T11:14:00Z' }
  }
  const cleared = buildTradingSnapshot(sampleRaw(), { approvals }, NOW)
  assert.equal(cleared.overview.pendingApprovals, 0)
  assert.equal(cleared.traders.mauricio.state, 'a_trabalhar')
  assert.match(cleared.traders.mauricio.headline, /fila limpa/)

  const meeting = buildTradingSnapshot(sampleRaw(), { approvals, meetingActiveUntil: '2026-12-24T11:35:00Z' }, NOW)
  for (const id of ['mauricio', 'rafael', 'ines', 'tomas'] as const) {
    assert.equal(meeting.traders[id].state, 'em_reuniao')
    assert.equal(meeting.traders[id].location, 'reunioes')
  }
})

t('degradação segura quando Bottrading está indisponível', () => {
  const raw = sampleRaw({ ok: false, error: 'Timeout', runs: [], accounts: [], nasPx: null, nasLive: null, nasLive731: null, nqLive: null, ranking: null })
  const snap = buildTradingSnapshot(raw, null, NOW)
  assert.equal(snap.source, 'indisponivel')
  assert.ok(snap.warnings.length >= 1)
  assert.equal(snap.traders.rafael.state, 'descanso')
  assert.equal(snap.traders.rafael.location, 'descanso')
})

t('rotas 3D passam pelo corredor sem pontos inválidos para todos os 4 traders', () => {
  for (const id of ['mauricio', 'rafael', 'ines', 'tomas'] as const) {
    const desk = tradingPlaceFor(id, 'gabinete')
    const meet = tradingPlaceFor(id, 'reunioes')
    const route = tradingRouteBetween(desk.seat, desk, meet)
    assert.ok(route.length >= 5)
    assert.ok(route.some((p) => p.z === 0), `rota de ${id} deve passar pelo corredor z=0`)
  }
})

t('segurança: /api/admin/trading/atividade exige sessão admin e /api/sala/trading exige Bearer + Muse para aprovar', async () => {
  Object.assign(process.env, {
    NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:9',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'chave-de-teste',
    ADMIN_EMAIL: 'admin@example.com',
    TEAM_TOKEN_CLAUDE: 'c'.repeat(40),
    TEAM_TOKEN_MUSE: 'm'.repeat(40),
  })
  const { proxy } = await import('../proxy')
  const blocked = await proxy(new NextRequest('http://localhost/api/admin/trading/atividade'))
  assert.equal(blocked.status, 401)

  const salaRoute = await import('../app/api/sala/trading/route')
  const noTok = await salaRoute.GET(new Request('http://localhost/api/sala/trading'))
  assert.equal(noTok.status, 401)

  const claudeDecide = await salaRoute.POST(
    new Request('http://localhost/api/sala/trading', {
      method: 'POST',
      headers: { Authorization: `Bearer ${'c'.repeat(40)}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ decisao: { itemId: 'cand-1', estado: 'aprovado' } }),
    }),
  )
  assert.equal(claudeDecide.status, 403)
})

t('interface renderiza Maurício a ver todos + aprovações e permite trocar para Tomás, Rafael e Inês', async () => {
  const { act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { TradingScene } = await import('../app/admin/trading/scene')
  const snap = buildTradingSnapshot(sampleRaw(), null, NOW)
  const root = createRoot(window.document.querySelector('#app')!)

  await act(async () => {
    root.render(<TradingScene initial={snap} />)
  })

  const text = () => window.document.body.textContent ?? ''
  assert.match(text(), /Maurício vê todos em tempo real/)
  assert.match(text(), /Fila de aprovações do Maurício/)
  assert.match(text(), /Aprovar/)
  assert.match(text(), /A procurar trades NQ/)

  const tabs = [...window.document.querySelectorAll('[role="tab"]')] as unknown as HTMLButtonElement[]
  assert.equal(tabs.length, 4)

  // clicar em Tomás (4.º tab)
  await act(async () => {
    tabs[3].click()
  })
  assert.match(text(), /Atividade detalhada · Tomás/)
  assert.match(text(), /nq-mix-alvo5/)

  // clicar em Rafael (2.º tab)
  await act(async () => {
    tabs[1].click()
  })
  assert.match(text(), /Atividade detalhada · Rafael/)

  // clicar em Inês (3.º tab)
  await act(async () => {
    tabs[2].click()
  })
  assert.match(text(), /Atividade detalhada · Inês/)

  await act(async () => root.unmount())
})

const hold = setTimeout(() => {
  console.error('FALHOU: timeout nos testes')
  process.exit(1)
}, 30_000)

chain
  .then(() => {
    clearTimeout(hold)
    console.log(`${n} testes trading ok`)
    process.exit(0)
  })
  .catch((err) => {
    clearTimeout(hold)
    console.error(err)
    process.exit(1)
  })
