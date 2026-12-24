import {
  ALURA_METHOD_LABEL,
  ALURA_PLAN_LABEL,
  aluraCredits,
  creditsText,
  dayText,
  renewalText,
  type AluraField,
  type AluraUsage,
} from '@/lib/alura-shared'
import { formatAgeSeconds, pctText, round2 } from '@/lib/usage-shared'
import { whenY } from './parts'

type Props = { alura: AluraUsage | null | undefined; error?: boolean; nowMs: number }

const tagClass = (a: AluraUsage) => `usage-tag ${a.reading.method === 'automatico' ? 'auto' : 'manual'}`
const failed = 'Não consegui ler a usage do Alura.'

/** Painel do Alura na sala Usage: plano, créditos, workspace e renovação, cada um com a hora em que foi visto. */
export function AluraPanel({ alura: a, error, nowMs }: Props) {
  const c = a && aluraCredits(a.reading, nowMs)
  // só se diz a hora de um campo quando ele vem de uma leitura mais antiga do que a dos créditos
  const older = (f: AluraField) => (f.observed_at === a?.reading.observed_at ? '' : ` · visto ${whenY(f.observed_at)} em ${f.source}`)
  return (
    <section className="panel usage-provider" id="alura">
      <header>
        <h2>Alura</h2>
      </header>
      <div className="body">
        <p className="muted">Créditos da API do Alura usados na pesquisa de mercado. Consultar a usage não gasta créditos.</p>
        {!a || !c ? (
          <p className={error ? 'bad-text' : 'usage-empty'}>{error ? failed : 'A aguardar primeira leitura.'}</p>
        ) : (
          <article className="usage-cell">
            <header>
              <h4>Plano {ALURA_PLAN_LABEL[a.reading.plan]}</h4>
              <span className={tagClass(a)}>{ALURA_METHOD_LABEL[a.reading.method]}</span>
            </header>
            <div className="usage-split">
              <div className={`usage-side ${c.state === 'ok' ? '' : 'is-empty'}`}>
                <span className="usage-side-label">Usado</span>
                <strong className="usage-side-val usage-tabular">{c.state === 'ok' ? `${creditsText(c.used)} de ${creditsText(c.allowance)}` : 'a aguardar leitura'}</strong>
                <small className="usage-side-note">{c.state === 'ok' ? `créditos (${pctText(round2(c.usedPct))})` : 'os créditos já repuseram'}</small>
              </div>
              <div className={`usage-side ${c.state === 'ok' ? '' : 'is-empty'}`}>
                <span className="usage-side-label">Restante</span>
                <strong className="usage-side-val usage-tabular">{c.state === 'ok' ? creditsText(c.remaining) : 'a aguardar leitura'}</strong>
                <small className="usage-side-note">{c.state === 'ok' ? `créditos (${pctText(round2(100 - c.usedPct))})` : 'os créditos já repuseram'}</small>
              </div>
            </div>
            {c.state === 'ok' && (
              <div className="usage-bar" aria-hidden>
                <i style={{ width: `${c.usedPct}%` }} />
              </div>
            )}
            <dl className="usage-alura-dl">
              <div>
                <dt>Workspace</dt>
                <dd>{a.workspace ? `${a.workspace.value}${older(a.workspace)}` : 'não indicado'}</dd>
              </div>
              <div>
                <dt>Plano renova</dt>
                <dd>{a.renewal ? `${renewalText(a.renewal.value, nowMs)}${older(a.renewal)}` : 'não indicado'}</dd>
              </div>
              <div>
                <dt>Créditos repõem</dt>
                <dd>{dayText(c.resetAt)}, 00:00 UTC (regra do Alura: mês civil)</dd>
              </div>
              <div>
                <dt>{a.reading.method === 'verificado' ? 'Verificado' : 'Lido'}</dt>
                <dd>
                  {whenY(a.reading.observed_at)} · <strong className="usage-live-age usage-tabular">{formatAgeSeconds(a.reading.observed_at, nowMs)}</strong>
                </dd>
              </div>
              <div>
                <dt>Fonte</dt>
                <dd>{a.reading.source}</dd>
              </div>
            </dl>
          </article>
        )}
      </div>
    </section>
  )
}

/** Linha do Alura no cartão do Office, ao lado dos outros. */
export function AluraRow({ alura: a, error, nowMs }: Props) {
  const c = a && aluraCredits(a.reading, nowMs)
  return (
    <span className="usage-card-row">
      <span className="usage-card-who">
        <b>Alura{a ? ` · ${ALURA_PLAN_LABEL[a.reading.plan]}` : ''}</b>
        {a && <span className={tagClass(a)}>{ALURA_METHOD_LABEL[a.reading.method]}</span>}
      </span>
      {!a || !c ? (
        <span className="usage-card-cell none">{error ? failed : 'a aguardar leitura'}</span>
      ) : (
        <>
          <span className={`usage-card-cell ${c.state === 'ok' ? '' : 'none'}`}>
            <span className="usage-card-period">
              <small>Créditos</small>
            </span>
            <span className="usage-card-pair">
              <span>
                <small>Usado:</small> <b className="usage-tabular">{c.state === 'ok' ? `${creditsText(c.used)} de ${creditsText(c.allowance)}` : 'a aguardar leitura'}</b>
              </span>
              <span>
                <small>Restante:</small> <b className="usage-tabular">{c.state === 'ok' ? creditsText(c.remaining) : 'a aguardar leitura'}</b>
              </span>
            </span>
            <span className="usage-card-meta usage-tabular">
              {a.reading.method === 'verificado' ? 'verificado' : 'lido'} {whenY(a.reading.observed_at)}
            </span>
          </span>
          <span className="usage-card-cell">
            <span className="usage-card-period">
              <small>Workspace</small>
            </span>
            <b>{a.workspace?.value ?? 'não indicado'}</b>
          </span>
          <span className="usage-card-cell">
            <span className="usage-card-period">
              <small>Plano renova</small>
            </span>
            <b className="usage-tabular">{a.renewal ? renewalText(a.renewal.value, nowMs) : 'não indicado'}</b>
            <span className="usage-card-meta usage-tabular">créditos repõem {dayText(c.resetAt)}</span>
          </span>
        </>
      )}
    </span>
  )
}
