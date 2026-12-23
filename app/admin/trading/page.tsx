import { Elevator } from '../elevator'
import { TradingScene } from './scene'
import './trading.css'

export const metadata = { title: 'Piso Trading' }

const TRADERS = [
  { name: 'Rafael', role: 'Trader de teste · NQ/ES', focus: 'Estratégias intraday e sessões de Nova Iorque', color: '#22d3ee', screens: 4 },
  { name: 'Inês', role: 'Trader de teste · Risco & Prop Firms', focus: 'Regras de drawdown, consistência e limites por conta', color: '#f472b6', screens: 3 },
  { name: 'Tomás', role: 'Trader de teste · Backtesting', focus: 'Backtests, dados históricos e validação estatística', color: '#a3e635', screens: 3 },
]

function Desk({ color, screens, big }: { color: string; screens: number; big?: boolean }) {
  return (
    <div className={`td-desk${big ? ' big' : ''}`} aria-hidden>
      <div className="td-screens">
        {Array.from({ length: screens }).map((_, i) => (
          <span key={i} className="td-screen" style={{ borderColor: color }}>
            <i style={{ background: `linear-gradient(135deg, transparent 30%, ${color} 31%, transparent 34%), linear-gradient(45deg, transparent 55%, ${color}88 56%, transparent 60%)` }} />
          </span>
        ))}
      </div>
      <div className="td-table" />
      <div className="td-chair" style={{ background: color }} />
    </div>
  )
}

export default function TradingFloor() {
  return (
    <div className="trading-floor">
      <header className="td-head">
        <div>
          <p className="td-kicker">AntonioLabHQ · Piso 2</p>
          <h1>Trading Floor</h1>
          <p>Bot de trading e fórmula de estratégia para prop firms — testes, backtests e reuniões de revisão.</p>
        </div>
        <Elevator current="trading" />
      </header>

      <nav className="td-tabs" aria-label="Secções do trading">
        <a href="#piso">Piso</a><a href="#painel">Painel Bottrading</a><a href="#estrategias">Estratégias</a><a href="#backtests">Backtests</a>
        <a href="#prop-firms">Prop Firms</a><a href="#reunioes">Reuniões</a>
      </nav>

      <TradingScene />

      <section id="painel" className="td-panel" aria-label="Painel Bottrading">
        <div className="td-panel-head">
          <div>
            <h2>Bottrading · Painel</h2>
            <p>O site de trading completo, dentro do piso — conta demo / paper trading, dados ao vivo.</p>
          </div>
          <a href="https://bottrading-pink.vercel.app/" target="_blank" rel="noreferrer">Abrir em ecrã inteiro ↗</a>
        </div>
        <div className="td-fields" aria-label="Campos do painel">
          {['Visão geral','Carteira','Calendário','Meses e semanas','Trades','Índices','Revisão de trades','Estudo','Diário do agente','Plano e ideias','Estratégias','Ranking prop firm','Testes / Backtesting','Ao vivo'].map((f) => <span key={f}>{f}</span>)}
        </div>
        <iframe src="https://bottrading-pink.vercel.app/" title="Bottrading — painel de trading" loading="lazy" />
      </section>

      <section id="piso" className="td-plan" aria-label="Planta do piso de trading">
        <article className="td-room td-boss">
          <Desk color="#fbbf24" screens={6} big />
          <h2>Maurício</h2>
          <p className="td-role">Coordenador do piso de trading</p>
          <p>Coordena os testes, decide o que avança para prop firm e preside às reuniões pós-teste.</p>
          <span className="td-tag">Escritório do coordenador</span>
        </article>

        {TRADERS.map((t) => (
          <article key={t.name} className="td-room">
            <Desk color={t.color} screens={t.screens} />
            <h2>{t.name}</h2>
            <p className="td-role">{t.role}</p>
            <p>{t.focus}</p>
          </article>
        ))}

        <article className="td-room td-lounge">
          <div className="td-icons" aria-hidden>🎮 🛋️ 🏓</div>
          <h2>Sala de descanso</h2>
          <p>Consola, sofá e ping-pong para desligar entre sessões de teste.</p>
        </article>

        <article className="td-room td-kitchen">
          <div className="td-icons" aria-hidden>☕ 🍳 🧊</div>
          <h2>Cozinha</h2>
          <p>Café sempre quente, bancada e frigorífico da equipa.</p>
        </article>

        <article id="reunioes" className="td-room td-meeting">
          <div className="td-meet-table" aria-hidden><span /><span /><span /><span /></div>
          <h2>Sala de reuniões</h2>
          <p>Depois de cada teste: resultados, erros e próxima iteração da estratégia.</p>
        </article>
      </section>

      <section className="td-cards">
        <article id="estrategias"><h2>Estratégias</h2><p>Fórmulas em teste para NQ/ES e crypto, com critérios de entrada, saída e risco registados.</p></article>
        <article id="backtests"><h2>Backtests</h2><p>Sessões noturnas de pesquisa e testes; só avança o que sobreviver aos dados.</p></article>
        <article id="prop-firms"><h2>Prop Firms</h2><p>Objetivo: estratégia que respeite drawdown e consistência das prop firms. Execução real só com autorização do António.</p></article>
      </section>
    </div>
  )
}
