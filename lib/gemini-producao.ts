import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { FILES_BUCKET, db } from './db'
import { env } from './env'
import {
  GEMINI_MODEL, GeminiError, callsToday, cleanAnswer, errorText, geminiMode, requestGemini, type GeminiMode, type GeminiReply, type Metrics,
} from './gemini'
import {
  buildRequest, cleanText, hasContact, hasSecret, parseOutput, resolveContext, taskSchema, type ProductOutput, type TaskRow,
} from './gemini-spec'
import { storedRef, type Listing } from './listings'
import { buildProductFiles, type BuiltFile } from './produto-ficheiros'
import {
  checkPresencePost, countPresenceChanges, countRecent, insertMessage, lisbonParts, roomSettings, setPresence, type RoomSettings, type State, type TeamMessage,
} from './team'
import { QUEUE_TASK } from './team-shared'

/**
 * "Gemini assume produção": corre no servidor as tarefas autorizadas (metidas pelo Muse, pelo António ou pelo Claude) quando o Claude está sem uso.
 *
 *   ligar (Muse ou António) → fila (shop.gemini_tasks) → reservar 1 chamada → Gemini → validar → rascunho
 *   → [produto: o servidor desenha as imagens e o PDF/XLSX e guarda-os no storage] → revisão do Muse
 *
 * Nada volta sozinho à fila, nada é aplicado, publicado ou enviado ao Etsy aqui. Quem garante o teto, a ordem e
 * a unicidade é a base de dados (migração 20261226_gemini_producao.sql).
 */

export type Actor = 'muse' | 'antonio'
/** Quem pode meter tarefas. O Claude entra só aqui: nunca é um Actor, por isso não liga, não muda tetos e não decide. */
export type TaskAuthor = Actor | 'claude'

/** Total, com as repetições de um 503 e as esperas (cerca de 5 s e 10 s). */
const TASK_TIMEOUT_MS = 120_000
const TASK_RETRY_BASE_MS = 5_000
const TASK_MAX_CHARS = 600_000
/** As rotas têm 300 s: só se começa outra tarefa se couberem a chamada (120 s) e os ficheiros. */
const START_BEFORE_MS = 140_000

export const AUTO_LABEL = '[Automático · Gemini em produção: informa, não é ordem nem aprovação]'

export type StoredFile = { nome: string; papel: BuiltFile['papel']; tipo: string; bytes: number; detalhe: string; caminho: string }
type Claim = { ok: true; call_id: string; task: TaskRow; previous: unknown } | { ok: false; motivo: string; daily_cap?: number; task_cap?: number }
type Finish = { state: 'needs_review' | 'blocked' | 'failed' | 'running'; error: string | null; reason: string | null; output: unknown; raw: string | null; warnings: string[]; metrics: Metrics | null }

/** Tudo o que toca no exterior, para os testes usarem versões falsas. */
export type QueueDeps = {
  key: () => string
  now: () => Date
  settings: () => Promise<RoomSettings>
  sentLastHour: () => Promise<number>
  stateChangesLastHour: () => Promise<number>
  claim: () => Promise<Claim>
  finish: (callId: string, r: Finish) => Promise<boolean>
  saveFiles: (taskId: string, attempt: number, files: StoredFile[] | null, error: string | null) => Promise<boolean>
  upload: (path: string, f: BuiltFile) => Promise<void>
  ask: (body: Record<string, unknown>, key: string) => Promise<GeminiReply>
  build: (task: TaskRow, output: ProductOutput) => Promise<BuiltFile[]>
  post: (row: Omit<TeamMessage, 'id' | 'created_at'>) => Promise<unknown>
  setState: (state: State, task: string) => Promise<unknown>
  log: (line: string) => void
}

async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await db().rpc(name, args)
  if (error) throw error
  return data as T
}

const realDeps: QueueDeps = {
  key: env.geminiKey,
  now: () => new Date(),
  settings: () => roomSettings(),
  sentLastHour: () => countRecent('gemini'),
  stateChangesLastHour: () => countPresenceChanges('gemini'),
  claim: () => rpc('gemini_task_claim'),
  finish: (id, r) =>
    rpc('gemini_task_finish', {
      p_call: id, p_state: r.state, p_error: r.error, p_reason: r.reason, p_output: r.output ?? null, p_raw: r.raw, p_warnings: r.warnings, p_metrics: r.metrics,
    }),
  saveFiles: (id, attempt, files, error) => rpc('gemini_task_files', { p_task: id, p_attempt: attempt, p_files: files, p_error: error }),
  upload: async (path, f) => {
    const { error } = await db().storage.from(FILES_BUCKET).upload(path, f.bytes, { contentType: f.tipo, upsert: true })
    if (error) throw error
  },
  ask: (body, key) => requestGemini(body, key, { timeoutMs: TASK_TIMEOUT_MS, maxChars: TASK_MAX_CHARS, retryBaseMs: TASK_RETRY_BASE_MS }),
  build: buildProductFiles,
  post: insertMessage,
  setState: (estado, tarefa) => setPresence('gemini', { estado, tarefa }, { keepExternal: true }),
  log: (line) => console.error(line),
}

/* ---------------- Sala e estado: informam, nunca travam a fila ---------------- */

const roomOpen = (s: RoomSettings) => !s.readError && !s.paused && s.agents.gemini

async function announce(deps: QueueDeps, clientId: string, text: string, task?: TaskRow) {
  try {
    const [s, sent] = await Promise.all([deps.settings(), deps.sentLastHour()])
    if (!roomOpen(s) || sent >= s.maxPerHour) return
    await deps.post({
      channel: 'geral', author: 'gemini', kind: 'reporte', trigger: 'automatico',
      body: `${AUTO_LABEL}\n${cleanAnswer(text)}`,
      mentions: [], ref_type: task ? 'tarefa' : null, ref_id: task?.key ?? null, details: null, sync_slot: null, meeting: null, reply_to: null, depth: 0, client_id: clientId,
    })
  } catch (e) {
    // 23505 = esta transição já foi anunciada
    if ((e as { code?: string })?.code !== '23505') deps.log(`gemini: não consegui publicar na Sala (${clientId})`)
  }
}

async function presence(deps: QueueDeps, state: State, text: string) {
  try {
    const [settings, changesLastHour] = await Promise.all([deps.settings(), deps.stateChangesLastHour()])
    if (checkPresencePost({ agent: 'gemini', settings, changesLastHour }).ok) await deps.setState(state, text.slice(0, 200))
  } catch {
    deps.log('gemini: não consegui atualizar o estado')
  }
}

/* ---------------- a fila ---------------- */

export type QueueResult = { feitas: number; parou: string }

/**
 * Corre a fila até acabar, ao teto, a uma falha ou ao tempo disponível. Nunca lança.
 * Uma falha para tudo: se a API está em baixo ou sem quota, não se queima o resto do teto a insistir.
 */
export async function runQueue(deps: QueueDeps = realDeps): Promise<QueueResult> {
  const started = deps.now().getTime()
  let feitas = 0
  try {
    for (;;) {
      if (feitas && deps.now().getTime() - started > START_BEFORE_MS) return { feitas, parou: 'tempo' }
      const key = deps.key()
      if (!key) return { feitas, parou: 'sem_chave' }
      // a pausa da Sala e o botão do Gemini também param a produção; se não se conseguirem ler, conta como pausa
      if (!roomOpen(await deps.settings())) return { feitas, parou: 'sala_fechada' }
      const claim = await deps.claim()
      if (!claim.ok) {
        if (claim.motivo === 'teto') {
          await announce(
            deps, `fila-teto-${lisbonParts(deps.now()).date}-${claim.daily_cap}-${claim.task_cap}`,
            `Teto de chamadas de hoje atingido (${claim.task_cap} para tarefas, ${claim.daily_cap} no total). O que está na fila espera por amanhã ou por uma mudança do teto.`,
          )
        }
        return { feitas, parou: claim.motivo }
      }
      const ok = await runTask(claim.task, claim.call_id, claim.previous, key, deps)
      if (!ok) return { feitas, parou: 'falha' }
      feitas++
    }
  } catch {
    deps.log('gemini: a fila parou por um erro interno')
    return { feitas, parou: 'erro_interno' }
  }
}

/** Uma tarefa já reclamada: uma chamada, validação, ficheiros. Devolve false se a chamada ou os ficheiros falharam. */
async function runTask(task: TaskRow, callId: string, previous: unknown, key: string, deps: QueueDeps): Promise<boolean> {
  const id = `fila-${task.id}-${task.attempts}`
  const label = `«${task.title}» (${task.key})`
  await presence(deps, 'a_trabalhar', `${QUEUE_TASK}${task.title}`)
  await announce(deps, `${id}-inicio`, `Comecei a tarefa ${label}, tentativa ${task.attempts} de ${task.max_attempts}.`, task)

  let r: Finish
  try {
    const reply = await deps.ask(buildRequest(task, previous), key)
    const p = parseOutput(task, reply.text)
    const raw = cleanText(reply.text).slice(0, 200_000)
    r =
      p.kind === 'ok'
        ? { state: task.type === 'produto' ? 'running' : 'needs_review', error: null, reason: null, output: { ...(p.output as object), pressupostos: p.pressupostos }, raw: null, warnings: p.warnings, metrics: reply.metrics }
        : p.kind === 'blocked'
          ? { state: 'blocked', error: null, reason: p.reason, output: null, raw, warnings: [], metrics: reply.metrics }
          : { state: 'failed', error: 'saida_invalida', reason: p.reason, output: null, raw, warnings: [], metrics: reply.metrics }
  } catch (e) {
    const g = e instanceof GeminiError ? e : new GeminiError('resposta_invalida')
    deps.log(`gemini: ${g.record} na tarefa ${task.key}`)
    r = { state: 'failed', error: g.record, reason: errorText(g), output: null, raw: g.partial ? cleanText(g.partial).slice(0, 200_000) : null, warnings: [], metrics: g.metrics ?? null }
  }
  const saved = await deps.finish(callId, r)
  if (!saved) {
    deps.log(`gemini: a tarefa ${task.key} já tinha sido fechada; o resultado não foi guardado`)
    return false
  }
  if (r.state === 'running') return makeFiles(task, r.output as ProductOutput, deps)

  if (r.state === 'needs_review') await announce(deps, `${id}-fim`, `${label} está pronta para a revisão do Muse no Office.`, task)
  else if (r.state === 'blocked') await announce(deps, `${id}-fim`, `${label} está bloqueada: ${short(r.reason)}`, task)
  else await announce(deps, `${id}-fim`, `${label} falhou: ${short(r.reason)} Não repito sozinho: o Muse decide se se refaz.`, task)
  await presence(deps, 'parado', r.state === 'needs_review' ? `À espera da revisão do Muse: ${task.title}` : r.state === 'blocked' ? `Bloqueado: ${task.title}` : `Falhou: ${task.title}`)
  return r.state !== 'failed'
}

const short = (s: string | null) => {
  const t = (s ?? 'sem motivo').replace(/\s+/g, ' ').trim()
  return t.length > 400 ? `${t.slice(0, 400)}…` : /[.!?…]$/.test(t) ? t : `${t}.`
}

/** Gera e guarda os ficheiros de um produto. Não chama o Gemini: pode repetir-se sem gastar o teto. */
async function makeFiles(task: TaskRow, output: ProductOutput, deps: QueueDeps): Promise<boolean> {
  const label = `«${task.title}» (${task.key})`
  const id = `fila-${task.id}-${task.attempts}`
  let error: string | null = null
  let files: StoredFile[] | null = null
  try {
    const built = await deps.build(task, output)
    files = []
    for (const f of built) {
      const caminho = `gemini/${task.id}/${task.attempts}/${f.nome}`
      await deps.upload(caminho, f)
      files.push({ nome: f.nome, papel: f.papel, tipo: f.tipo, bytes: f.bytes.length, detalhe: f.detalhe, caminho })
    }
  } catch (e) {
    files = null
    error = `Os textos estão guardados, mas os ficheiros não ficaram prontos: ${e instanceof Error ? e.message : 'erro desconhecido'}`
    deps.log(`gemini: ficheiros da tarefa ${task.key} falharam`)
  }
  if (!(await deps.saveFiles(task.id, task.attempts, files, error))) return false
  if (error) await announce(deps, `${id}-ficheiros`, `${label} falhou nos ficheiros. ${short(error)}`, task)
  else {
    const n = (papel: BuiltFile['papel']) => files!.filter((f) => f.papel === papel)
    await announce(deps, `${id}-fim`, `${label} está pronta para a revisão do Muse no Office: anúncio, ${n('imagem').length} imagens e ${n('entrega').map((f) => `${f.nome} (${f.detalhe})`).join(', ')}. Nada foi enviado para o Etsy.`, task)
  }
  await presence(deps, 'parado', error ? `Falhou: ${task.title}` : `À espera da revisão do Muse: ${task.title}`)
  return !error
}

/* ---------------- ler ---------------- */

export type OutputRow = {
  task_id: string; attempt: number; call_id: string; valid: boolean; output: Record<string, unknown> | null; raw: string | null; warnings: string[]; files: StoredFile[] | null
  decision: string | null; decided_by: Actor | null; decided_at: string | null; decision_ref: string | null; decision_note: string | null; created_at: string
}
export type CallRow = {
  id: string; day: string; meeting: string; status: 'reservada' | 'publicada' | 'erro'; error_code: string | null; task_id: string | null; model: string | null
  input_tokens: number | null; output_tokens: number | null; thought_tokens: number | null; latency_ms: number | null; reserved_at: string
}

const TASK_LIST_COLS = 'id,key,type,title,state,reason,attempts,max_attempts,added_by,approval_ref,created_at,queued_at,claimed_at,finished_at,reviewed_at,listing_id'
export type TaskSummary = Omit<TaskRow, 'brief' | 'context' | 'product' | 'redo_note'>

export async function listTasks(limit = 60): Promise<TaskSummary[]> {
  const { data, error } = await db().from('gemini_tasks').select(TASK_LIST_COLS).order('created_at', { ascending: false }).limit(limit)
  if (error) throw error
  return (data ?? []) as unknown as TaskSummary[]
}

export async function getTask(id: string): Promise<{ task: TaskRow; outputs: OutputRow[]; calls: CallRow[] } | null> {
  const { data, error } = await db().from('gemini_tasks').select('*').eq('id', id).maybeSingle()
  if (error) throw error
  if (!data) return null
  const [o, c] = await Promise.all([
    db().from('gemini_outputs').select('*').eq('task_id', id).order('attempt', { ascending: false }),
    db().from('gemini_calls').select('*').eq('task_id', id).order('reserved_at', { ascending: false }),
  ])
  if (o.error || c.error) throw o.error ?? c.error
  return { task: data as TaskRow, outputs: (o.data ?? []) as OutputRow[], calls: (c.data ?? []) as CallRow[] }
}

export async function listCalls(limit = 40): Promise<CallRow[]> {
  const { data, error } = await db().from('gemini_calls').select('*').order('reserved_at', { ascending: false }).limit(limit)
  if (error) throw error
  return (data ?? []) as CallRow[]
}

export type ProductionStatus = GeminiMode & { estado: 'desligado' | 'ativo' | 'teto_atingido' | 'erro'; motivo: string | null; hoje: number; hoje_tarefas: number; modelo: string }

/** Estado visível do modo. Função pura, testada. */
export function productionState(i: { mode: GeminiMode; key: boolean; open: boolean; used: number; usedTasks: number; lastTaskCall: Pick<CallRow, 'status' | 'error_code'> | null }): Pick<ProductionStatus, 'estado' | 'motivo'> {
  if (!i.mode.active) return { estado: 'desligado', motivo: null }
  if (!i.key) return { estado: 'erro', motivo: 'falta a GEMINI_API_KEY no servidor' }
  if (!i.open) return { estado: 'erro', motivo: 'a Sala está em pausa ou o Gemini está desligado na Sala' }
  if (i.used >= i.mode.daily_cap || i.usedTasks >= i.mode.task_cap) return { estado: 'teto_atingido', motivo: null }
  if (i.lastTaskCall?.status === 'erro') return { estado: 'erro', motivo: `a última chamada falhou (${i.lastTaskCall.error_code})` }
  return { estado: 'ativo', motivo: null }
}

export async function productionStatus(): Promise<ProductionStatus> {
  const today = lisbonParts(new Date()).date
  const [mode, settings, used, tasks] = await Promise.all([
    geminiMode(), roomSettings(), callsToday(),
    db().from('gemini_calls').select('status,error_code').eq('day', today).not('task_id', 'is', null).order('reserved_at', { ascending: false }),
  ])
  if (tasks.error) throw tasks.error
  const rows = (tasks.data ?? []) as Pick<CallRow, 'status' | 'error_code'>[]
  return {
    ...mode, hoje: used, hoje_tarefas: rows.length, modelo: GEMINI_MODEL,
    ...productionState({ mode, key: !!env.geminiKey(), open: roomOpen(settings), used, usedTasks: rows.length, lastTaskCall: rows[0] ?? null }),
  }
}

/* ---------------- mudar: só o Muse (token) ou o António (sessão). Quem chama já confirmou quem é ---------------- */

export type Result<T = object> = ({ ok: true } & T) | { ok: false; status: number; error: string }
const no = (status: number, error: string) => ({ ok: false as const, status, error })

const WHY: Record<string, [number, string]> = {
  id_usado: [409, 'Já existe uma tarefa com este id e um conteúdo diferente. Usa outro id_tarefa.'],
  slug_usado: [409, 'Já existe um anúncio ou uma tarefa com este slug.'],
  nao_existe: [404, 'Tarefa não encontrada.'],
  estado: [409, 'A tarefa não está num estado que permita essa ação.'],
  sem_registo: [400, 'Aprovar precisa da referência ao ok no registo do Muse.'],
  sem_ficheiros: [409, 'Este produto ainda não tem os ficheiros prontos.'],
  tentativas: [409, 'A tarefa já usou todas as tentativas. Mete uma tarefa nova com o brief corrigido.'],
  a_correr: [409, 'Há uma tarefa a correr. Espera que acabe.'],
}
const why = (motivo: string) => no(...(WHY[motivo] ?? [409, `Recusado (${motivo}).`]))

export async function setMode(actor: Actor, p: { ativo?: boolean; teto_dia?: number; teto_tarefas?: number; nota?: string }): Promise<Result<{ modo: GeminiMode }>> {
  const cur = await geminiMode()
  const daily = p.teto_dia ?? cur.daily_cap
  const tasks = p.teto_tarefas ?? cur.task_cap
  if (tasks > daily) return no(400, `O teto de tarefas (${tasks}) não pode passar o teto do dia (${daily}).`)
  const modo = await rpc<GeminiMode>('gemini_mode_set', { p_actor: actor, p_active: p.ativo ?? null, p_daily: p.teto_dia ?? null, p_tasks: p.teto_tarefas ?? null, p_note: p.nota || null })
  return { ok: true, modo }
}

const readRepo = (path: string) => readFile(join(/* turbopackIgnore: true */ process.cwd(), path), 'utf8')

/** Mete na fila uma tarefa autorizada (Muse, António ou Claude com a autorização deles). O resultado é sempre revisto pelo Muse. Entra também com o modo desligado, mas só corre com ele ligado. */
export async function addTask(json: unknown, actor: TaskAuthor): Promise<Result<{ id: string; key: string; state: string; repetida: boolean }>> {
  const parsed = taskSchema.safeParse(json)
  if (!parsed.success) return no(400, `Tarefa inválida: ${parsed.error.issues.slice(0, 8).map((i) => `${i.path.join('.') || 'raiz'}: ${i.message}`).join('; ')}`)
  const t = parsed.data
  let context
  try {
    context = await resolveContext(t, readRepo)
  } catch (e) {
    return no(400, (e as Error).message)
  }
  const r = await rpc<{ ok: true; id: string; key: string; state: string; repetida: boolean } | { ok: false; motivo: string }>('gemini_task_add', {
    p_task: { key: t.id_tarefa, type: t.tipo, title: t.titulo, brief: t.brief, context, product: t.produto ?? null, approval_ref: t.registo }, p_actor: actor,
  })
  return r.ok ? r : why(r.motivo)
}

export const REVIEW_ACTIONS = ['aprovar', 'rejeitar', 'refazer', 'ficheiros'] as const
export type ReviewAction = (typeof REVIEW_ACTIONS)[number]

/** O anúncio tal como vai para a fila do painel. Preço, slug e categoria são postos pela base de dados a partir da ordem do Muse. */
export function listingFrom(task: TaskRow, output: ProductOutput, files: StoredFile[]) {
  const delivery = files.filter((f) => f.papel === 'entrega')
  return {
    short_name: output.anuncio.nome_curto,
    title: output.anuncio.titulo,
    description: output.anuncio.descricao,
    tags: output.anuncio.tags,
    format: task.product!.formato === 'pdf' ? `Printable PDF (${delivery.map((f) => f.detalhe.replace('páginas', 'pages')).join(' + ')})` : 'Excel .xlsx (Excel, Google Sheets)',
    images: files.filter((f) => f.papel === 'imagem').map((f) => storedRef(f.caminho)),
    deliverables: delivery.map((f) => ({ label: f.nome, sub: f.detalhe, button: 'Download', drive_id: storedRef(f.caminho) })) satisfies Listing['deliverables'],
  }
}

/** A decisão sobre uma tarefa. "aprovar" um produto cria o anúncio na fila do painel; não envia nada ao Etsy. */
export async function reviewTask(actor: Actor, p: { id: string; acao: ReviewAction; registo?: string; nota?: string }): Promise<Result<{ state: string; listing_id: string | null }>> {
  const found = await getTask(p.id)
  if (!found) return why('nao_existe')
  const { task, outputs } = found
  const last = outputs.find((o) => o.attempt === task.attempts)
  const nota = p.nota?.trim() || null
  if (nota && nota.length > 2000) return no(400, 'A nota passa de 2000 caracteres.')
  if (nota && (hasSecret(nota) || hasContact(nota))) return no(400, 'A nota parece ter uma chave ou um contacto pessoal.')
  if (p.acao === 'refazer' && !nota && task.state !== 'failed') return no(400, 'Para refazer, escreve o que é preciso mudar ou a informação que faltava.')
  const listing = p.acao === 'aprovar' && task.type === 'produto' && last?.files ? listingFrom(task, last.output as unknown as ProductOutput, last.files) : null
  const r = await rpc<{ ok: true; state: string; listing_id: string | null } | { ok: false; motivo: string }>('gemini_task_review', {
    p_task: p.id, p_action: p.acao, p_actor: actor, p_ref: p.registo?.trim() || null, p_note: nota, p_listing: listing,
  })
  return r.ok ? { ...r, listing_id: r.listing_id ?? null } : why(r.motivo)
}

/** Volta a gerar só os ficheiros, a partir dos textos já guardados (depois de reviewTask "ficheiros"). */
export async function rebuildFiles(id: string, deps: QueueDeps = realDeps) {
  const found = await getTask(id)
  const out = found?.outputs.find((o) => o.attempt === found.task.attempts)
  if (found?.task.state === 'running' && out?.valid) await makeFiles(found.task, out.output as unknown as ProductOutput, deps)
}

/** Links temporários (1 hora) para os ficheiros de uma tentativa, para quem revê pela API. */
export async function signedFiles(files: StoredFile[] | null) {
  if (!files?.length) return []
  const { data, error } = await db().storage.from(FILES_BUCKET).createSignedUrls(files.map((f) => f.caminho), 3600)
  if (error) throw error
  return files.map((f, i) => ({ ...f, url: data?.[i]?.signedUrl ?? null }))
}
