'use client'

import Link from 'next/link'
import { useEffect, useRef } from 'react'
import { AUTHOR_LABEL, type Agent } from '@/lib/team-shared'
import { JOBS_DAYS, panelId, type AgentJobs } from './jobs'

/** Trabalhos de uma pessoa em bullets; cada bullet abre o seu detalhe (<details>: teclado e leitor de ecrã incluídos). */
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
      {jobs.items.length === 0 ? (
        jobs.failed.length === 0 && <p className="muted jobs-empty">Sem trabalhos registados nos últimos {JOBS_DAYS} dias.</p>
      ) : (
        <ul className="jobs">
          {jobs.items.map((j) => (
            <li key={j.id} className={`job j-${j.kind}`}>
              <details>
                <summary>
                  <span className="job-title">{j.title}</span>
                  <span className="job-status">{j.kind === 'agora' ? `Agora · ${j.status}` : j.status}</span>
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
      )}
    </section>
  )
}
