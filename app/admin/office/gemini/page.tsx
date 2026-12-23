import Link from 'next/link'
import { MAX_CONTEXT_FILE, RULES_VERSION, TASK_TYPE_LABEL, TEAM_RULES, type CodeOutput, type ProductOutput, type TextOutput } from '@/lib/gemini-spec'
import { getTask, listTasks, productionStatus, type OutputRow, type TaskSummary } from '@/lib/gemini-producao'
import { driveDownload, storedRef } from '@/lib/listings'
import { PALETTES } from '@/lib/produto-paginas'
import { TAXONOMY_NAME } from '@/lib/taxonomy'
import { LiveRefresh } from '../../live'
import { Submit } from '../../submit'
import { Flash } from '../../ui'
import { when } from '../messages'
import { decide, queueTask, runNow, saveCaps } from './actions'
import { KeepDraft } from './keep-draft'
import { GeminiCalls, ProductionSwitch, TASK_STATE, who } from './parts'
import '../office.css'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Gemini em produção' }
// a fila corre depois da resposta: chamada de até 120 s, mais os ficheiros
export const maxDuration = 300

const safe = async <T,>(p: Promise<T>): Promise<T | null> => p.catch(() => null)

export default async function GeminiPage({ searchParams }: { searchParams: Promise<{ t?: string; nova?: string; ok?: string; error?: string }> }) {
  const sp = await searchParams
  const id = sp.t && /^[0-9a-f-]{36}$/.test(sp.t) ? sp.t : null
  const [status, tasks, open] = await Promise.all([safe(productionStatus()), safe(listTasks()), id ? safe(getTask(id)) : null])
  const running = tasks?.some((t) => t.state === 'running' || (t.state === 'queued' && status?.estado === 'ativo'))

  return (
    <>
      <LiveRefresh active={!!running && !sp.nova} interval={30000} />
      <div className="crumbs"><Link href="/admin/office">Office</Link> / Gemini em produção</div>
      <div className="page-head">
        <div>
          <h1>Gemini em produção</h1>
          <p>Quando o Claude está sem uso, o servidor corre aqui tarefas autorizadas, metidas pelo Muse, por ti ou pelo Claude. Tudo o que sai é rascunho até o Muse decidir.</p>
        </div>
      </div>
      <Flash ok={sp.ok} error={sp.error} />

      <section className="panel"><div className="body gem-top">
        <ProductionSwitch s={status} />
        {status && (
          <form action={saveCaps} className="gem-caps">
            <label>Chamadas por dia<input name="teto_dia" type="number" min={0} max={50} defaultValue={status.daily_cap} key={`d${status.daily_cap}`} /></label>
            <label>Dessas, para tarefas<input name="teto_tarefas" type="number" min={0} max={50} defaultValue={status.task_cap} key={`t${status.task_cap}`} /></label>
            <label>Nota<input name="nota" maxLength={300} placeholder="porquê (opcional)" /></label>
            <Submit className="btn sm" pending="…">Guardar teto</Submit>
          </form>
        )}
        <p className="muted small">
          O teto do dia conta todas as chamadas, também as reuniões, a presença e as que falham. O das tarefas é uma parte dele, para sobrarem chamadas para as reuniões.
          Se a quota grátis da Google acabar antes, a fila para e o erro aparece aqui. Modelo: {status?.modelo ?? '—'}.
        </p>
      </div></section>

      {open ? <Detail {...open} /> : id ? <p className="bad-text">Tarefa não encontrada.</p> : null}

      <section className="panel">
        <header>
          <h2>Fila</h2>
          <div className="actions">
            {status?.active && <form action={runNow}><Submit className="btn sm" pending="…">Correr agora</Submit></form>}
            <Link className="btn sm" href={sp.nova ? '/admin/office/gemini' : '/admin/office/gemini?nova=1'}>{sp.nova ? 'Fechar' : 'Nova tarefa'}</Link>
          </div>
        </header>
        <div className="body">
          {sp.nova && <NewTask key={sp.error ?? 'nova'} restore={!!sp.error} />}
          {!tasks ? <p className="bad-text">Não consegui ler a fila.</p> : tasks.length === 0 ? <p className="muted">A fila está vazia.</p> : (
            <div className="table-wrap"><table className="table">
              <thead><tr><th>Tarefa</th><th>Tipo</th><th>Estado</th><th>Tentativas</th><th>Entrou</th></tr></thead>
              <tbody>{tasks.map((t) => (
                <tr key={t.id}>
                  <td className="t"><Link href={`/admin/office/gemini?t=${t.id}`}>{t.title}</Link><small>{t.key} · ok: {t.approval_ref}</small></td>
                  <td>{TASK_TYPE_LABEL[t.type]}</td>
                  <td><StateBadge s={t.state} />{t.reason && <small>{t.reason.slice(0, 160)}</small>}</td>
                  <td className="n">{t.attempts}/{t.max_attempts}</td>
                  <td>{when(t.created_at)}<small>{who(t.added_by)}</small></td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </div>
      </section>

      <section className="panel">
        <header><h2>Chamadas ao Gemini</h2></header>
        <div className="body"><GeminiCalls titles={Object.fromEntries((tasks ?? []).map((t) => [t.id, t.title]))} /></div>
      </section>
    </>
  )
}

const StateBadge = ({ s }: { s: TaskSummary['state'] }) => <span className={`badge ${TASK_STATE[s][1]}`}>{TASK_STATE[s][0]}</span>

function Detail({ task: t, outputs, calls }: NonNullable<Awaited<ReturnType<typeof getTask>>>) {
  const cur = outputs.find((o) => o.attempt === t.attempts)
  const canRedo = ['needs_review', 'blocked', 'failed'].includes(t.state) && t.attempts < t.max_attempts
  const canReject = ['queued', 'needs_review', 'blocked', 'failed'].includes(t.state)
  const canRebuild = t.type === 'produto' && ['needs_review', 'failed'].includes(t.state) && !!cur?.valid
  return (
    <section className="panel gem-task">
      <header><h2>{t.title}</h2><StateBadge s={t.state} /></header>
      <div className="body">
        <p className="muted small">
          {t.key} · {TASK_TYPE_LABEL[t.type]} · metida por {who(t.added_by)} {when(t.created_at)} · {t.added_by === 'claude' ? 'autorização' : 'ok do Muse'}: {t.approval_ref}
          {t.listing_id && <> · <Link href={`/admin/anuncios/${t.listing_id}`}>Abrir o anúncio na fila do painel →</Link></>}
        </p>
        {t.reason && <div className="error-box">{t.reason}</div>}

        {outputs.map((o) => {
          const call = calls.find((c) => c.id === o.call_id)
          return (
            <details key={o.attempt} open={o.attempt === t.attempts} className="gem-out">
              <summary>
                Resultado da tentativa {o.attempt} · {when(o.created_at)} · {call?.model ?? 'modelo desconhecido'}
                {o.decision ? ` · ${{ aprovar: 'aprovado', rejeitar: 'rejeitado', refazer: 'pedido refazer' }[o.decision] ?? o.decision} por ${who(o.decided_by)}` : ''}
              </summary>
              {o.decision_ref && <p className="muted small">Registo: {o.decision_ref}</p>}
              {o.decision_note && <p className="muted small">Nota: {o.decision_note}</p>}
              {o.warnings.length > 0 && <div className="alert info"><b>A confirmar</b><ul>{o.warnings.map((w) => <li key={w}>{w}</li>)}</ul></div>}
              {o.valid ? <Output type={t.type} o={o} /> : <><p className="muted small">A resposta não foi aceite. Texto recebido:</p><pre className="gem-pre">{o.raw ?? '(nada)'}</pre></>}
            </details>
          )
        })}

        {(t.state === 'needs_review' || canRedo || canReject) && (
          <div className="gem-decide">
            {t.state === 'needs_review' && (
              <form action={decide}>
                <input type="hidden" name="id" value={t.id} /><input type="hidden" name="acao" value="aprovar" />
                <input name="registo" required minLength={5} maxLength={300} placeholder="Onde está o ok do Muse no registo dele (data, hora)" />
                <Submit className="btn primary" pending="…">Aprovar com o ok do Muse</Submit>
              </form>
            )}
            {canRedo && (
              <form action={decide}>
                <input type="hidden" name="id" value={t.id} /><input type="hidden" name="acao" value="refazer" />
                <input name="nota" required={t.state !== 'failed'} maxLength={2000} placeholder={t.state === 'blocked' ? 'A informação que faltava' : 'O que é preciso mudar'} />
                <Submit className="btn" pending="…">{`Refazer (gasta 1 chamada, ${t.attempts}/${t.max_attempts} usadas)`}</Submit>
              </form>
            )}
            {canRebuild && (
              <form action={decide}>
                <input type="hidden" name="id" value={t.id} /><input type="hidden" name="acao" value="ficheiros" />
                <Submit className="btn" pending="…">Voltar a gerar só os ficheiros (0 chamadas)</Submit>
              </form>
            )}
            {canReject && (
              <form action={decide}>
                <input type="hidden" name="id" value={t.id} /><input type="hidden" name="acao" value="rejeitar" />
                <input name="nota" maxLength={1000} placeholder="Porquê (opcional)" />
                <Submit className="btn danger" pending="…">Rejeitar</Submit>
              </form>
            )}
          </div>
        )}

        <details className="gem-out">
          <summary>Brief enviado</summary>
          <dl className="gem-brief">
            <dt>Objetivo</dt><dd>{t.brief.objetivo}</dd>
            <dt>Entregável</dt><dd>{t.brief.entregavel}</dd>
            <dt>Formato</dt><dd>{t.brief.formato}</dd>
            <dt>Critérios</dt><dd>{t.brief.criterios.join('\n')}</dd>
            {t.brief.proibicoes.length > 0 && <><dt>Proibições</dt><dd>{t.brief.proibicoes.join('\n')}</dd></>}
            {t.brief.notas && <><dt>Notas</dt><dd>{t.brief.notas}</dd></>}
            {t.product && <><dt>Produto</dt><dd>{t.product.formato.toUpperCase()} · {t.product.slug} · {t.product.preco_eur} € · {TAXONOMY_NAME[t.product.categoria_id]} · {t.product.idioma} · {t.product.nicho}</dd></>}
          </dl>
        </details>
        <details className="gem-out">
          <summary>Contexto enviado ({t.context.length} ficheiros)</summary>
          {t.context.map((c) => <details key={c.nome}><summary>{c.nome} · {c.conteudo.length} caracteres</summary><pre className="gem-pre">{c.conteudo}</pre></details>)}
        </details>
        <details className="gem-out"><summary>Regras da equipa enviadas (versão {RULES_VERSION})</summary><pre className="gem-pre">{TEAM_RULES}</pre></details>
      </div>
    </section>
  )
}

function Output({ type, o }: { type: TaskSummary['type']; o: OutputRow }) {
  const assumed = (o.output?.pressupostos ?? []) as string[]
  const foot = assumed.length > 0 && <div className="field"><span>O que o Gemini assumiu</span><ul>{assumed.map((a) => <li key={a}>{a}</li>)}</ul></div>
  if (type === 'texto') return <><div className="desc-box">{(o.output as TextOutput).texto}</div>{foot}</>
  if (type === 'codigo') {
    const c = o.output as unknown as CodeOutput
    return (
      <>
        <p>{c.explicacao}</p>
        {c.ficheiros.map((f) => <details key={f.caminho} open><summary>{f.acao === 'criar' ? 'Criar' : 'Alterar'} {f.caminho}</summary><pre className="gem-pre">{f.conteudo}</pre></details>)}
        {c.testes.length > 0 && <div className="field"><span>Como testar</span><ul>{c.testes.map((x) => <li key={x}>{x}</li>)}</ul></div>}
        {foot}
      </>
    )
  }
  const p = o.output as unknown as ProductOutput
  const imgs = (o.files ?? []).filter((f) => f.papel === 'imagem')
  const url = (path: string) => driveDownload(storedRef(path))
  return (
    <>
      {o.files ? (
        <>
          {/* imagens privadas, servidas pelo próprio painel */}
          <div className="gem-imgs">{imgs.map((f) => <a key={f.caminho} href={url(f.caminho)} target="_blank" rel="noreferrer"><img src={url(f.caminho)} alt={f.nome} loading="lazy" /></a>)}</div>
          <div className="links">{o.files.filter((f) => f.papel === 'entrega').map((f) => <a key={f.caminho} href={url(f.caminho)} target="_blank" rel="noreferrer">{f.nome} · {f.detalhe} · {Math.ceil(f.bytes / 1024)} KB</a>)}</div>
          {'folha' in p && <p className="muted small">As imagens da folha de cálculo são desenhadas com os mesmos dados do ficheiro; não são capturas do Excel. Abre o .xlsx antes de aprovar.</p>}
        </>
      ) : <p className="muted">Ficheiros ainda não gerados.</p>}
      <div className="field"><span>Título ({p.anuncio.titulo.length}/140)</span>{p.anuncio.titulo}</div>
      <div className="field"><span>Tags ({p.anuncio.tags.length}/13)</span><div className="chips">{p.anuncio.tags.map((x) => <span key={x} className="chip">{x}</span>)}</div></div>
      <div className="field"><span>Descrição</span><div className="desc-box">{p.anuncio.descricao}</div></div>
      {foot}
    </>
  )
}

function NewTask({ restore }: { restore: boolean }) {
  const area = (name: string, label: string, ph: string, required = true, rows = 2) => (
    <label>{label}<textarea name={name} rows={rows} required={required} placeholder={ph} /></label>
  )
  return (
    <form action={queueTask} className="form gem-new">
      <KeepDraft restore={restore} />
      <p className="muted small">Só tarefas que o Muse já aprovou no registo dele. Sem dados de clientes, chaves nem ficheiros privados: o texto é enviado à Google.</p>
      <div className="form-row">
        <label>Tipo
          <select name="tipo" defaultValue="texto">
            <option value="texto">Texto</option><option value="codigo">Código</option><option value="produto-pdf">Produto: PDF imprimível</option><option value="produto-xlsx">Produto: folha de cálculo</option>
          </select>
        </label>
        <label>Id da tarefa<input name="id_tarefa" required pattern="[a-z0-9][a-z0-9._\-]{2,79}" placeholder="2026-12-22-kit-mudancas" /></label>
        <label>Ok do Muse no registo<input name="registo" required minLength={5} maxLength={300} placeholder="22 Dez 09:10, ordem do kit" /></label>
      </div>
      <label>Título<input name="titulo" required minLength={3} maxLength={140} /></label>
      {area('objetivo', 'Objetivo', 'Para quê e para quem')}
      {area('entregavel', 'Entregável', 'O que tem de sair')}
      {area('formato', 'Formato', 'Idioma, tamanho, estrutura', true, 1)}
      {area('criterios', 'Critérios de aceitação (um por linha)', 'Pelo menos um', true, 3)}
      {area('proibicoes', 'Proibições (uma por linha)', 'Além das regras da equipa, que vão sempre', false)}
      {area('notas', 'Factos e números que pode usar', 'O que não estiver aqui nem no contexto, o Gemini não pode afirmar', false, 3)}
      <fieldset>
        <legend>Só para produtos</legend>
        <div className="form-row">
          <label>Slug<input name="slug" placeholder="moving-house-checklist-kit" /></label>
          <label>Preço (€)<input name="preco" inputMode="decimal" placeholder="4,99" /></label>
          <label>Nicho<input name="nicho" /></label>
          <label>Categoria do Etsy<select name="categoria">{Object.entries(TAXONOMY_NAME).map(([k, v]) => <option key={k} value={k}>{v} ({k})</option>)}</select></label>
          <label>Idioma<select name="idioma"><option value="en">Inglês</option><option value="es">Espanhol</option><option value="pt">Português</option></select></label>
          <label>Cores<select name="tema">{Object.keys(PALETTES).map((k) => <option key={k} value={k}>{k}</option>)}</select></label>
        </div>
      </fieldset>
      <fieldset>
        <legend>Contexto (opcional)</legend>
        {area('repo', 'Ficheiros do repositório (um caminho por linha)', 'lib/format.ts', false)}
        <label>Nome do texto colado<input name="ctx_nome" maxLength={120} placeholder="notas.md" /></label>
        <label>Texto colado<textarea name="ctx_conteudo" rows={4} maxLength={MAX_CONTEXT_FILE} /></label>
      </fieldset>
      <Submit className="btn primary" pending="A gravar…">Meter na fila</Submit>
    </form>
  )
}
