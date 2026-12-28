'use client'

import {
  PERIOD_LABEL,
  formatAgeSeconds,
  formatCountdownSeconds,
  measureText,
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
  const r = c.state === 'manual' ? c.record : (c.lastRecord ?? null)
  const isPast = c.state === 'aguardar' && !!c.lastRecord
  const tooOld = c.state === 'aguardar' && c.why === 'antiga'
  const split = usageSplit(c)
  const countdown = r?.resets_at ? formatCountdownSeconds(r.resets_at, nowMs) : null
  const emptyNote = tooOld ? 'valor atual desconhecido' : isPast ? 'janela já renovou' : 'a aguardar nova leitura'

  return (
    <article className="usage-cell">
      <header>
        <h4>{PERIOD_LABEL[c.period]}</h4>
        {c.state === 'manual' ? (
          <span className="usage-tags">
            <span className="usage-tag manual">Registo</span>
          </span>
        ) : (
          <span className="usage-tag none">A aguardar leitura</span>
        )}
      </header>

      <div className="usage-split">
        <div className={`usage-side ${split.used.empty ? 'is-empty' : ''}`}>
          <span className="usage-side-label">Usado</span>
          <strong className="usage-side-val usage-tabular">{split.used.text}</strong>
          <small className="usage-side-note">
            {split.used.derived ? (split.used.note ?? 'derivado') : split.used.empty ? emptyNote : 'registado'}
          </small>
        </div>
        <div className={`usage-side ${split.remaining.empty ? 'is-empty' : ''}`}>
          <span className="usage-side-label">Restante</span>
          <strong className="usage-side-val usage-tabular">{split.remaining.text}</strong>
          <small className="usage-side-note">
            {split.remaining.derived ? (split.remaining.note ?? 'derivado') : split.remaining.empty ? emptyNote : 'registado'}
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
          <dl>
            <div>
              <dt>Última leitura</dt>
              <dd>
                {whenY(r.observed_at)} · <strong className="usage-live-age usage-tabular">última leitura {formatAgeSeconds(r.observed_at, nowMs)}</strong>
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
      ) : isPast && r ? (
        <>
          <p className="usage-stale">
            {tooOld ? 'Leitura antiga: o valor atual é desconhecido.' : `A janela já renovou${countdown ? ` (${countdown.text})` : ''}.`} Última leitura anterior: <b>{measureText(r)}</b>, última leitura{' '}
            <span className="usage-tabular">{formatAgeSeconds(r.observed_at, nowMs)}</span>.
          </p>
          <dl>
            <div>
              <dt>Última leitura</dt>
              <dd>
                {whenY(r.observed_at)} · <strong className="usage-live-age usage-tabular">última leitura {formatAgeSeconds(r.observed_at, nowMs)}</strong>
              </dd>
            </div>
            {r.resets_at && countdown && (
              <div>
                <dt>{countdown.expired ? 'Renovou' : 'Renova'}</dt>
                <dd>
                  {whenY(r.resets_at)} · <strong className={`usage-live-countdown usage-tabular ${countdown.expired ? 'is-expired' : ''}`}>{countdown.text}</strong>
                </dd>
              </div>
            )}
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
          </dl>
        </>
      ) : (
        <p className="usage-empty">A aguardar primeira leitura.</p>
      )}

      <details className="usage-edit">
        <summary>{r ? 'Novo registo' : 'Registar'}</summary>
        <form action={recordUsage}>
          <input type="hidden" name="fornecedor" value={provider} />
          <input type="hidden" name="periodo" value={c.period} />
          <label>
            O número é
            <select name="medida" defaultValue={r?.measure === 'restante' ? 'restante' : 'usado'}>
              <option value="usado">percentagem usada</option>
              <option value="restante">percentagem restante</option>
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
              Anular e deixar a aguardar leitura
            </Submit>
          </form>
        )}
      </details>
    </article>
  )
}
