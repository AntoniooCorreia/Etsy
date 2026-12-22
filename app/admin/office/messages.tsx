import { AUTHOR_LABEL, CHANNEL_LABEL, KIND_LABEL, type Agent, type TeamMessage } from '@/lib/team-shared'
import { Avatar } from './avatars'

/** Mensagem da sala: autor, tipo, hora (Lisboa), canal, reunião, citação da chamada, alteração e decisões. */

export const when = (iso: string) =>
  new Date(iso).toLocaleString('pt-PT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Lisbon' })

export function Message({ m, parent, showChannel = false }: { m: TeamMessage; parent?: TeamMessage; showChannel?: boolean }) {
  const isAgent = m.author !== 'antonio'
  return (
    <li className={`msg by-${m.author}`}>
      <div className="msg-av">{isAgent ? <Avatar agent={m.author as Agent} size={36} /> : <span className="msg-ae">A</span>}</div>
      <div className="msg-main">
        <div className="msg-head">
          <b>{AUTHOR_LABEL[m.author]}</b>
          <span className={`kind k-${m.kind}`}>{KIND_LABEL[m.kind]}</span>
          {showChannel && <span className="chan">#{CHANNEL_LABEL[m.channel]}</span>}
          <small>
            {when(m.created_at)}
            {m.meeting ? ` · reunião ${m.meeting.slice(11)}` : m.trigger === 'sync' && m.sync_slot ? ` · sync ${m.sync_slot.slice(11)}` : ''}
            {m.trigger === 'chamado' ? ' · respondeu a uma chamada' : m.trigger === 'automatico' ? ' · automática' : ''}
          </small>
        </div>
        {m.trigger === 'chamado' && parent && (
          <div className="msg-quote">↳ {AUTHOR_LABEL[parent.author]}: {parent.body.slice(0, 140)}{parent.body.length > 140 ? '…' : ''}</div>
        )}
        <p className="msg-body">{m.body}</p>
        {m.kind === 'alteracao' && m.details && (
          <dl className="msg-change">
            <dt>Antes</dt><dd>{String(m.details.antes ?? '')}</dd>
            <dt>Depois</dt><dd>{String(m.details.depois ?? '')}</dd>
            <dt>Porquê</dt><dd>{String(m.details.porque ?? '')}</dd>
          </dl>
        )}
        {m.kind === 'resumo' && m.details && (
          <div className="msg-decisions"><b>Decisões</b><p>{String(m.details.decisoes ?? '')}</p></div>
        )}
        {m.ref_type && <span className="msg-ref">{m.ref_type}: {m.ref_id}</span>}
      </div>
    </li>
  )
}

