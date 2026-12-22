'use client'

import Link from 'next/link'
import { useEffect, useRef } from 'react'
import { AUTHOR_LABEL, type Agent } from '@/lib/team-shared'
import { SECTIONS, panelId, type AgentJobs, type Job } from './jobs'

function JobList({ jobs }: { jobs: Job[] }) {
  return (
    <ul className="jobs">
      {jobs.map((j) => (
        <li key={j.id} className={`job j-${j.section}`}>
          <details>
            <summary>
              <span className="job-title">{j.title}</span>
              <span className="job-summary">{j.summary}</span>
            </summary>
            <div className="job-detail">
              {j.text && <p className="job-text">{j.text}</p>}
              <dl>
                {j.rows.map((r) => (
                  <div key={r.label}><dt>{r.label}</dt><dd>{r.value}</dd></div>
                ))}
              </dl>
              {j.href && <Link href={j.href}>Abrir a tarefa →</Link>}
            </div>
          </details>
        </li>
      ))}
    </ul>
  )
}

/** Trabalhos de uma pessoa em três secções; "Já feito" começa minimizado. Cada bullet abre o seu detalhe (<details>: teclado e leitor de ecrã incluídos). */
export function JobsPanel({ agent, bubble, jobs, onClose }: { agent: Agent; bubble: string; jobs: AgentJobs; onClose: () => void }) {
  const box = useRef<HTMLElement>(null)
  useEffect(() => {
    box.current?.focus({ preventScroll: true })
    box.current?.scrollIntoView?.({ block: 'nearest' })
  }, [agent])
  return (
    <section
      ref={box}
      id={panelId}
      tabIndex={-1}
      className={`jobs-panel of-${agent}`}
      aria-labelledby="office-trabalhos-titulo"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose()
      }}
    >
      <header>
        <div>
          <h2 id="office-trabalhos-titulo">Trabalhos: {AUTHOR_LABEL[agent]}</h2>
          <small>{bubble}</small>
        </div>
        <button type="button" className="jobs-close" onClick={onClose} aria-label="Fechar trabalhos">×</button>
      </header>
      {jobs.failed.length > 0 && <p className="bad-text" role="alert">Lista incompleta: não consegui ler {jobs.failed.join(', ')}.</p>}
      {SECTIONS.map((s) => {
        const items = jobs.items.filter((j) => j.section === s.id)
        const body = items.length ? <JobList jobs={items} /> : <p className="muted jobs-empty">{jobs.failed.length ? 'Nada na parte que consegui ler.' : s.empty}</p>
        // a chave inclui a pessoa: ao trocar de pessoa, "Já feito" volta a abrir minimizado
        return s.id === 'feito' ? (
          <details key={`${agent}:${s.id}`} className="jobs-section">
            <summary><h3>{s.label}</h3> <span className="jobs-count">{items.length}</span></summary>
            {body}
          </details>
        ) : (
          <div key={`${agent}:${s.id}`} className="jobs-section">
            <div className="jobs-head"><h3>{s.label}</h3> <span className="jobs-count">{items.length}</span></div>
            {body}
          </div>
        )
      })}
    </section>
  )
}
