import Link from 'next/link'
import './elevator.css'

/** Elevador AntonioLabHQ: é aqui que se muda de piso (1 Etsy ⇄ 2 Trading). */
export function Elevator({ current }: { current: 'etsy' | 'trading' }) {
  const up = current === 'etsy'
  return (
    <aside className={`elevator ${current}`} aria-label="Elevador entre pisos">
      <div className="el-sign">ELEVADOR</div>
      <div className="el-display" aria-hidden>
        <span className={up ? '' : 'on'}>2</span>
        <i>{up ? '▲' : '▼'}</i>
        <span className={up ? 'on' : ''}>1</span>
      </div>
      <div className="el-doors" aria-hidden><span /><span /></div>
      <p className="el-here">{up ? 'Estás no piso 1 · Etsy' : 'Estás no piso 2 · Trading'}</p>
      <Link className="el-btn" href={up ? '/admin/trading' : '/admin/office'}>
        <b aria-hidden>{up ? '▲' : '▼'}</b>
        {up ? 'Subir ao Trading' : 'Descer ao Etsy'}
      </Link>
      <div className="el-floors" aria-hidden>
        <span className={up ? '' : 'on'}>2 · Trading</span>
        <span className={up ? 'on' : ''}>1 · Etsy</span>
      </div>
    </aside>
  )
}
