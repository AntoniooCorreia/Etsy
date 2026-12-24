import { getTradingSnapshot } from '@/lib/trading-activity'
import { TradingScene } from './scene'
import './trading.css'

export const metadata = { title: 'Piso Trading' }
export const dynamic = 'force-dynamic'

export default async function TradingFloor() {
  const initial = await getTradingSnapshot()

  return (
    <div className="trading-floor">
      <header className="td-head">
        <div>
          <p className="td-kicker">AntonioLabHQ · Piso 2</p>
          <h1>Trading Floor</h1>
          <p>
            Atividade automática ligada ao Claude Auto trading — Tomás (backtesting), Rafael (procura trades NQ), Inês (risco) e Maurício (aprova e vê todos). Clica no elevador 3D ao lado do Maurício para descer ao piso Etsy.
          </p>
        </div>
      </header>

      <nav className="td-tabs" aria-label="Secções do trading">
        <a href="#supervisao">Maurício & Aprovações</a>
        <a href="#piso">Equipa & Salas</a>
        <a href="#painel">Painel Bottrading</a>
        <a href="#reunioes">Reuniões pós-teste</a>
      </nav>

      <TradingScene initial={initial} />

      <section id="painel" className="td-panel" aria-label="Painel Bottrading">
        <div className="td-panel-head">
          <div>
            <h2>Bottrading · Painel</h2>
            <p>O site de trading completo, dentro do piso — conta demo / paper trading, dados ao vivo.</p>
          </div>
          <a href="https://bottrading-pink.vercel.app/" target="_blank" rel="noreferrer">
            Abrir em ecrã inteiro ↗
          </a>
        </div>
        <div className="td-fields" aria-label="Campos do painel">
          {[
            'Visão geral',
            'Carteira',
            'Calendário',
            'Meses e semanas',
            'Trades',
            'Índices',
            'Revisão de trades',
            'Estudo',
            'Diário do agente',
            'Plano e ideias',
            'Estratégias',
            'Ranking prop firm',
            'Testes / Backtesting',
            'Ao vivo',
          ].map((f) => (
            <span key={f}>{f}</span>
          ))}
        </div>
        <iframe src="https://bottrading-pink.vercel.app/" title="Bottrading — painel de trading" loading="lazy" />
      </section>
    </div>
  )
}
