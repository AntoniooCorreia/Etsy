import { Elevator } from '../elevator'
import { TradingScene } from './scene'
import './trading.css'

export const metadata = { title: 'Piso Trading' }

const TEAM = [
  {
    name: 'Maurício',
    role: 'Coordenador do piso de trading',
    focus: 'Coordena os testes, decide o que avança para prop firm e preside às reuniões pós-teste.',
    color: '#fbbf24',
    tag: 'Escritório principal · 6 ecrãs',
    boss: true,
  },
  {
    name: 'Rafael',
    role: 'Trader de teste · NQ/ES',
    focus: 'Estratégias intraday e sessões de Nova Iorque em futuros NQ e ES.',
    color: '#22d3ee',
    tag: 'Gabinete · 4 ecrãs',
  },
  {
    name: 'Inês',
    role: 'Trader de teste · Risco & Prop Firms',
    focus: 'Regras de drawdown, consistência e limites por conta de prop firm.',
    color: '#f472b6',
    tag: 'Gabinete · 3 ecrãs',
  },
  {
    name: 'Tomás',
    role: 'Trader de teste · Backtesting',
    focus: 'Backtests, dados históricos e validação estatística das estratégias.',
    color: '#a3e635',
    tag: 'Gabinete · 3 ecrãs',
  },
]

const SPACES = [
  {
    id: 'descanso',
    name: 'Sala de descanso com jogos',
    sub: 'Sofá · Consola & TV · Ping-pong · Pufes',
    desc: 'Zona de pausa entre sessões de teste com consola, mesa de ping-pong e iluminação néon contida.',
    color: '#38bdf8',
  },
  {
    id: 'cozinha',
    name: 'Cozinha',
    sub: 'Bancada · Espresso · Frigorífico · Ilha',
    desc: 'Café de especialidade sempre quente, bancada equipada e mesa alta com pendentes em latão.',
    color: '#f59e0b',
  },
  {
    id: 'reunioes',
    name: 'Sala de reuniões pós-teste',
    sub: 'Mesa 6 lugares · Ecrã de resultados · Quadro branco',
    desc: 'Depois de cada teste: análise de resultados, correção de erros e próxima iteração da estratégia.',
    color: '#67e8f9',
  },
]

export default function TradingFloor() {
  return (
    <div className="trading-floor">
      <header className="td-head">
        <div>
          <p className="td-kicker">AntonioLabHQ · Piso 2</p>
          <h1>Trading Floor</h1>
          <p>Bot de trading e fórmula de estratégia para prop firms — clica no elevador 3D ao lado do Maurício para descer ao piso Etsy.</p>
        </div>
        <Elevator current="trading" />
      </header>

      <nav className="td-tabs" aria-label="Secções do trading">
        <a href="#piso">Equipa & Salas</a>
        <a href="#painel">Painel Bottrading</a>
        <a href="#estrategias">Estratégias</a>
        <a href="#backtests">Backtests</a>
        <a href="#prop-firms">Prop Firms</a>
        <a href="#reunioes">Reuniões</a>
      </nav>

      <TradingScene />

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

      <section id="piso" className="td-directory" aria-label="Equipa e salas do piso de trading">
        <div className="td-dir-grid">
          {TEAM.map((m) => (
            <article key={m.name} className={`td-room${m.boss ? ' td-boss' : ''}`} style={{ ['--accent' as string]: m.color }}>
              <div className="td-room-top">
                <i className="td-dot" aria-hidden />
                <span className="td-tag">{m.tag}</span>
              </div>
              <h2>{m.name}</h2>
              <p className="td-role">{m.role}</p>
              <p>{m.focus}</p>
            </article>
          ))}
        </div>
        <div className="td-spaces-grid">
          {SPACES.map((s) => (
            <article key={s.id} id={s.id === 'reunioes' ? 'reunioes' : undefined} className="td-room td-space" style={{ ['--accent' as string]: s.color }}>
              <div className="td-room-top">
                <i className="td-dot" aria-hidden />
                <span className="td-sub">{s.sub}</span>
              </div>
              <h2>{s.name}</h2>
              <p>{s.desc}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="td-cards">
        <article id="estrategias">
          <h2>Estratégias</h2>
          <p>Fórmulas em teste para NQ/ES e crypto, com critérios de entrada, saída e risco registados.</p>
        </article>
        <article id="backtests">
          <h2>Backtests</h2>
          <p>Sessões noturnas de pesquisa e testes; só avança o que sobreviver aos dados.</p>
        </article>
        <article id="prop-firms">
          <h2>Prop Firms</h2>
          <p>Objetivo: estratégia que respeite drawdown e consistência das prop firms. Execução real só com autorização do António.</p>
        </article>
      </section>
    </div>
  )
}
