'use client'

import {
  PERIOD_LABEL,
  formatAgeSeconds,
  formatCountdownSeconds,
  usageSplit,
  type UsageCell,
  type UsageProvider,
} from '@/lib/usage-shared'
import { Submit } from '../../submit'
import { recordUsage } from './actions'

export const whenY = (iso: string) =>
  new Date(iso).toLocaleString('pt-PT', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Lisbon',
  })
export const by = (w: 'muse' | 'antonio') => (w === 'muse' ? 'Muse' : 'António')

/** Um período de um fornecedor: usado e restante separados, idade/contagem ao segundo e formulário manual. */
export function ManualCell({
  provider,
  cell: c,
  nowMs,
  nowInput,
}: {
  provider: UsageProvider
  cell: UsageCell
  nowMs: number
  nowInput: string
}) {
  const r = c.state === 'manual' ? c.record : null
  const noPeriod = c.period === 'sem_periodo'
  const split = usageSplit(c)
  const countdown = r?.resets_at ? formatCountdownSeconds(r.resets_at, nowMs) : null

  return (
    <article className={`usage-cell ${c.state === 'manual' && c.stale ? 'is-stale' : ''}`}>
      <header>
        <h4>{PERIOD_LABEL[c.period]}</h4>
        {c.state === 'manual' ? (
          <span className="usage-tags">
            <span className="usage-tag manual">Manual</span>
            {c.stale && <span className="usage-tag stale">Desatualizado</span>}
          </span>
        ) : (
          <span className="usage-tag none">Sem registo</span>
        )}
      </header>

      <div className="usage-split">
        <div className={`usage-side ${split.used.empty ? 'is-empty' : ''}`}>
          <span className="usage-side-label">Usado</span>
          <strong className="usage-side-val usage-tabular">{split.used.text}</strong>
          <small className="usage-side-note">
            {split.used.derived ? (split.used.note ?? 'derivado') : split.used.empty ? 'sem número registado' : 'registado'}
          </small>
        </div>
        <div className={`usage-side ${split.remaining.empty ? 'is-empty' : ''}`}>
          <span className="usage-side-label">Restante</span>
          <strong className="usage-side-val usage-tabular">{split.remaining.text}</strong>
          <small className="usage-side-note">
            {split.remaining.derived ? (split.remaining.note ?? 'derivado') : split.remaining.empty ? 'sem número registado' : 'registado'}
          </small>
        </div>
      </div>

      {c.state === 'manual' && r ? (
        <>
          {c.used !== null && (
            <div className="usage-bar" aria-hidden>
              <i style={{ width: `${c.used}%` }} />
            </div>
          )}
          {split.rawNote && <p className="usage-derived">{split.rawNote}</p>}
          {c.stale && <p className="usage-stale">Desatualizado: {c.stale}.</p>}
          <dl>
            <div>
              <dt>Visto</dt>
              <dd>
                {whenY(r.observed_at)} · <strong className="usage-live-age usage-tabular">visto {formatAgeSeconds(r.observed_at, nowMs)}</strong>
              </dd>
            </div>
            <div>
              <dt>Renova</dt>
              <dd>
                {r.resets_at && countdown ? (
                  <>
                    {whenY(r.resets_at)} ·{' '}
                    <strong className={`usage-live-countdown usage-tabular ${countdown.expired ? 'is-expired' : ''}`}>
                      {countdown.text}
                    </strong>
                  </>
                ) : (
                  'não indicado'
                )}
              </dd>
            </div>
            <div>
              <dt>Fonte</dt>
              <dd>{r.source}</dd>
            </div>
            <div>
              <dt>Registo</dt>
              <dd>
                {by(r.recorded_by)}, {whenY(r.created_at)}
              </dd>
            </div>
            {r.note && (
              <div>
                <dt>Nota</dt>
                <dd>{r.note}</dd>
              </div>
            )}
          </dl>
        </>
      ) : (
        <p className="usage-empty">Ainda não há registo.</p>
      )}

      <details className="usage-edit">
        <summary>{r ? 'Novo registo' : 'Registar'}</summary>
        <form action={recordUsage}>
          <input type="hidden" name="fornecedor" value={provider} />
          <input type="hidden" name="periodo" value={c.period} />
          <label>
            O número é
            <select name="medida" defaultValue={r?.measure ?? 'usado'}>
              <option value="usado">percentagem usada</option>
              <option value="restante">percentagem restante</option>
              {noPeriod && <option value="indefinido">não foi dito</option>}
            </select>
          </label>
          <label>
            Percentagem
            <input name="percentagem" type="number" inputMode="decimal" min={0} max={100} step="0.01" required />
          </label>
          <label>
            Visto em (Lisboa)
            <input name="visto_em" type="datetime-local" max={nowInput} required />
          </label>
          <label>
            Renova em (se souberes)
            <input name="renova_em" type="datetime-local" />
          </label>
          <label>
            Fonte
            <input name="fonte" minLength={2} maxLength={200} defaultValue={r?.source ?? ''} placeholder="onde viste o número" required />
          </label>
          <label>
            Nota (opcional)
            <input name="nota" maxLength={300} />
          </label>
          <Submit className="btn primary" pending="A guardar…">
            Guardar registo
          </Submit>
        </form>
        {r && (
          <form action={recordUsage}>
            <input type="hidden" name="fornecedor" value={provider} />
            <input type="hidden" name="periodo" value={c.period} />
            <input type="hidden" name="medida" value="anulado" />
            <input type="hidden" name="visto_em" value={nowInput} />
            <input type="hidden" name="fonte" value="Anulado no painel" />
            <Submit className="btn danger" pending="A anular…">
              Anular e deixar sem registo
            </Submit>
          </form>
        )}
      </details>
    </article>
  )
}
