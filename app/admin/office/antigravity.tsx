import { AUTHOR_LABEL, externalActive, type Presence } from '@/lib/team-shared'
import { Submit } from '../submit'
import { markAntigravity } from './antigravity-action'
import { when } from './messages'

/** Marcar o Gemini quando trabalha via Antigravity. "suggested" vem do endereço (?tarefa=…) e só preenche o campo. */
export function AntigravityForm({ gemini, suggested, now }: { gemini: Presence | undefined; suggested?: string; now: Date }) {
  const active = gemini && externalActive(gemini, now) ? gemini : null
  return (
    <div>
      <form action={markAntigravity} className="row">
        <input type="hidden" name="estado" value="a_trabalhar" />
        <input
          key={active?.task ?? ''}
          name="tarefa"
          defaultValue={suggested?.slice(0, 200) ?? active?.task ?? ''}
          placeholder="Tarefa do Gemini via Antigravity"
          aria-label="Tarefa do Gemini via Antigravity"
          maxLength={200}
          required
        />
        <Submit className="btn sm" pending="A marcar…">Marcar Gemini a trabalhar</Submit>
      </form>
      {active && (
        <form action={markAntigravity}>
          <input type="hidden" name="estado" value="parado" />
          <small className="muted">
            Antigravity, marcado por {AUTHOR_LABEL[active.set_by!]}; sem renovação expira {when(active.expires_at!)}.
          </small>{' '}
          <Submit className="btn sm" pending="A terminar…">Terminar</Submit>
        </form>
      )}
    </div>
  )
}
