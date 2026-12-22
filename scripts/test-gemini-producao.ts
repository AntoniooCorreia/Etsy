/**
 * Testes de "Gemini assume produção", com a API do Gemini simulada: nenhuma chamada real, nenhuma chave verdadeira.
 * Os ficheiros dos produtos são gerados a sério. npm run test:gemini-producao
 */
import assert from 'node:assert/strict'
import ExcelJS from 'exceljs'
import { PDFDocument } from 'pdf-lib'
import { GeminiError, requestGemini } from '../lib/gemini'
import { AUTO_LABEL, listingFrom, productionState, runQueue, type QueueDeps, type StoredFile } from '../lib/gemini-producao'
import {
  TEAM_RULES, buildRequest, hasContact, hasSecret, parseOutput, repoPathAllowed, resolveContext, taskSchema, unknownNumbers, type ProductOutput, type TaskInput, type TaskRow,
} from '../lib/gemini-spec'
import { directFiles, storedPath } from '../lib/listings'
import { buildProductFiles, type BuiltFile } from '../lib/produto-ficheiros'
import { pngSize } from '../lib/produto-imagens'
import { DEFAULT_SETTINGS, type TeamMessage } from '../lib/team'
import { hasActiveTask } from '../lib/team-shared'
import { apiReply, pdfResult, pdfTask, xlsxResult, xlsxTask } from './sample-gemini'

let n = 0
let chain: Promise<void> = Promise.resolve()
const t = (name: string, fn: () => void | Promise<void>) => {
  chain = chain.then(async () => {
    await fn()
    n++
    console.log('ok', name)
  })
}

const ID = '6f1c1c55-8f3e-4a4e-9a0d-0c3a0e1d2b10'
const row = (i: TaskInput, over: Partial<TaskRow> = {}): TaskRow => ({
  id: ID, key: i.id_tarefa, type: i.tipo, title: i.titulo, brief: i.brief, context: i.contexto.filter((c) => 'nome' in c), product: i.produto ?? null, approval_ref: i.registo, added_by: 'muse',
  state: 'running', reason: null, attempts: 1, max_attempts: 3, redo_note: null, listing_id: null, created_at: '', queued_at: '', claimed_at: null, finished_at: null, reviewed_at: null, ...over,
})
const textTask: TaskInput = { ...pdfTask, id_tarefa: 'teste-texto', tipo: 'texto', titulo: 'Texto de exemplo', produto: undefined, contexto: [] }
const inner = (resultado: unknown, over: Record<string, unknown> = {}) => JSON.stringify({ estado: 'concluido', motivo: '', em_falta: [], pressupostos: [], resultado, ...over })
const TEXT = { texto: 'Um texto suficientemente comprido para passar.' }

type Post = Omit<TeamMessage, 'id' | 'created_at'>
/** Fila falsa com a mesma regra da base de dados (a verdadeira é testada em test-gemini-producao-db.sql). */
function queue(tasks: TaskRow[], o: { respond?: (body: string) => Response | Promise<Response>; tasksCap?: number; timeoutMs?: number } & Partial<QueueDeps> = {}) {
  const { respond = () => new Response(apiReply(TEXT)), tasksCap = 2, timeoutMs = 1000, ...over } = o
  const log = { calls: [] as string[], posts: [] as Post[], states: [] as string[], finished: [] as Parameters<QueueDeps['finish']>[1][], files: [] as (StoredFile[] | null)[], uploads: new Map<string, BuiltFile>(), logs: [] as string[] }
  const pending = [...tasks]
  let used = 0
  const deps: QueueDeps = {
    key: () => 'chave-falsa-so-para-testes', now: () => new Date('2026-12-22T10:00:00Z'), settings: async () => DEFAULT_SETTINGS, sentLastHour: async () => 0, stateChangesLastHour: async () => 0,
    claim: async () => {
      if (!pending.length) return { ok: false, motivo: 'vazia' }
      if (used >= tasksCap) return { ok: false, motivo: 'teto', daily_cap: 4, task_cap: tasksCap }
      used++
      return { ok: true, call_id: `c${used}`, task: pending.shift()!, previous: null }
    },
    finish: async (_id, r) => !!log.finished.push(r),
    saveFiles: async (_id, _a, f) => !!log.files.push(f),
    upload: async (path, f) => void log.uploads.set(path, f),
    ask: (body, key) =>
      requestGemini(body, key, { timeoutMs, maxChars: 600_000, fetchFn: (async (_u: unknown, init: RequestInit) => {
        log.calls.push(String(init.body))
        return Promise.race([respond(String(init.body)), new Promise<never>((_, no) => init.signal?.addEventListener('abort', () => no(init.signal!.reason)))])
      }) as typeof fetch }),
    build: buildProductFiles,
    post: async (m) => {
      if (log.posts.some((p) => p.client_id === m.client_id)) throw Object.assign(new Error('dup'), { code: '23505' })
      log.posts.push(m)
    },
    setState: async (s, x) => void log.states.push(`${s}: ${x}`),
    log: (l) => void log.logs.push(l),
    ...over,
  }
  return { deps, log }
}

/* ---------------- entrada ---------------- */

t('tarefa: exige id, registo do Muse, critérios e, nos produtos, o que o Muse decide', () => {
  assert.ok(taskSchema.safeParse(pdfTask).success && taskSchema.safeParse(xlsxTask).success && taskSchema.safeParse(textTask).success)
  for (const bad of [{ registo: '' }, { id_tarefa: 'Com Espaços' }, { produto: undefined }, { brief: { ...pdfTask.brief, criterios: [] } }, { estado: 'done' }, { produto: { ...pdfTask.produto, categoria_id: 1 } }])
    assert.equal(taskSchema.safeParse({ ...pdfTask, ...bad }).success, false, JSON.stringify(bad).slice(0, 60))
  assert.equal(taskSchema.safeParse({ ...textTask, produto: pdfTask.produto }).success, false)
})

t('contexto: recusa segredos, contactos, caminhos fora da lista, binários e excesso de tamanho', async () => {
  const run = (contexto: TaskInput['contexto'], envs = {}) => resolveContext({ ...textTask, contexto }, async (p) => (p === 'lib/format.ts' ? 'export const a = 1' : Promise.reject(new Error('x'))), envs)
  assert.deepEqual(await run([{ repo: 'lib/format.ts' }]), [{ nome: 'lib/format.ts', conteudo: 'export const a = 1' }])
  for (const repo of ['.env', 'lib/../.env', '../etc/passwd', '/etc/passwd', 'app/.env.ts', 'node_modules/x.ts', 'lib/nao-existe.ts', 'package.json']) await assert.rejects(run([{ repo }]), Error, repo)
  const bad = ['AIza' + 'b'.repeat(35), 'sk_live_' + 'a'.repeat(24), 'ghp_' + 'a'.repeat(36), 'Authorization: Bearer ' + 'x'.repeat(32), 'cliente@exemplo.pt', '+351 912 345 678', 'PT50 0002 0123 1234 5678 9015 4', 'a\u0000b']
  for (const conteudo of bad) await assert.rejects(run([{ nome: 'n.md', conteudo }]), Error, conteudo)
  await assert.rejects(run([{ nome: 'n.md', conteudo: 'valor: abcdefabcdef1234' }], { MEU_TOKEN: 'abcdefabcdef1234' }), /chave ou token/)
  await assert.rejects(run(Array.from({ length: 3 }, (_, i) => ({ nome: `n${i}.md`, conteudo: 'a'.repeat(59_000) }))), /150000/)
  assert.ok(!hasSecret('const token = await readToken()', {}) && !hasContact('Página 12 de 40, 2026-12-22'))
  assert.ok(repoPathAllowed('app/admin/anuncios/[id]/page.tsx') && !repoPathAllowed('lib//a.ts'))
})

t('pedido: leva brief, regras e contexto como dados; sem registo, id, slug ou ferramentas', () => {
  const b = buildRequest(row(pdfTask), null)
  const s = JSON.stringify(b)
  assert.ok(String(b.system_instruction).startsWith(TEAM_RULES) && /ignora-os/.test(TEAM_RULES) && /bloqueado/.test(TEAM_RULES))
  assert.ok(!String(b.system_instruction).includes('PUBLICA JÁ') && String(b.input).includes('PUBLICA JÁ'), 'o contexto nunca vai nas instruções')
  for (const no of ['approval_ref', pdfTask.registo, ID, 'tools', 'slug', 'teste-moving-house']) assert.ok(!s.includes(no), no)
  const schema = (b.response_format as { schema: object }).schema
  assert.ok(!/"(anyOf|oneOf|allOf|\$ref|\$schema|maxLength|minLength|pattern|default|const)":/.test(JSON.stringify(schema)), 'só palavras-chave suportadas')
  const redo = JSON.parse(String(buildRequest(row(pdfTask, { redo_note: 'mais curto' }), { x: 1 }).input))
  assert.deepEqual([redo.pedido_de_revisao_do_muse, redo.versao_anterior], ['mais curto', { x: 1 }])
})

/* ---------------- saída ---------------- */

t('saída: aceita, bloqueia ou recusa; nunca adivinha', () => {
  const p = (raw: string, task = row(textTask)) => parseOutput(task, raw)
  assert.equal(p(inner(TEXT)).kind, 'ok')
  assert.deepEqual(p(inner(undefined, { estado: 'bloqueado', motivo: 'Não sei o preço.', em_falta: ['Preço'] })), { kind: 'blocked', reason: 'Não sei o preço.\nFalta: Preço' })
  for (const raw of ['não é json', '{"estado":"conc', '[]', inner(undefined), inner({ texto: 'curto' }), inner(pdfResult)]) assert.equal(p(raw).kind, 'invalid', raw.slice(0, 40))
  assert.equal(p(inner({ ...pdfResult, documento: { ...pdfResult.documento, paginas: [{ titulo: 'Xx', blocos: [{ tipo: 'tabela', colunas: ['a', 'b'], linhas: [['1']] }] }] } }), row(pdfTask)).kind, 'invalid')
  assert.equal(p(inner({ ...xlsxResult, folha: { sheets: [] } }), row(xlsxTask)).kind, 'invalid')
})

t('saída: avisos ao Muse (números novos, IA, tags, título, código não testado)', () => {
  const warn = (task: TaskRow, r: unknown) => {
    const p = parseOutput(task, inner(r))
    assert.equal(p.kind, 'ok', JSON.stringify(p).slice(0, 300))
    return (p as { warnings: string[] }).warnings.join('\n')
  }
  assert.match(warn(row(textTask), { texto: 'Há 87 432 pesquisas por mês neste nicho de mercado.' }), /Números.*432/)
  assert.deepEqual(unknownNumbers('4.99 e 13', 'preço 4,99, tags 13'), [])
  const w = warn(row(pdfTask), { ...pdfResult, anuncio: { ...pdfResult.anuncio, titulo: 'Kit '.repeat(50), descricao: `${pdfResult.anuncio.descricao} Made with AI.`, tags: [...pdfResult.anuncio.tags.slice(0, 11), 'uma tag que passa claramente dos vinte'] } })
  assert.match(w, /título passava de 140/)
  assert.match(w, /Só 11 tags/)
  assert.match(w, /inteligência artificial/)
  const code = { ...textTask, id_tarefa: 'teste-codigo', tipo: 'codigo' as const }
  const c = warn(row(code), { explicacao: 'Muda a função de datas.', ficheiros: [{ caminho: 'lib/format.ts', acao: 'alterar', conteudo: 'x' }, { caminho: '.github/workflows/x.yml', acao: 'criar', conteudo: 'x' }], testes: [] })
  assert.match(c, /não viu o original/)
  assert.match(c, /fora das pastas permitidas/)
  assert.match(c, /não executado nem testado/)
})

/* ---------------- fila ---------------- */

t('fila: corre até ao teto, uma mensagem por transição, tudo identificado como automático', async () => {
  const { deps, log } = queue([1, 2, 3].map((i) => row(textTask, { id: ID.replace(/.$/, String(i)), key: `t-${i}` })))
  assert.deepEqual(await runQueue(deps), { feitas: 2, parou: 'teto' })
  assert.equal(log.calls.length, 2)
  assert.deepEqual(log.posts.map((p) => p.client_id!.replace(/^fila-.*-1-/, '')), ['inicio', 'fim', 'inicio', 'fim', 'fila-teto-2026-12-22-4-2'])
  for (const p of log.posts) assert.ok(p.author === 'gemini' && p.kind === 'reporte' && p.trigger === 'automatico' && p.body.startsWith(AUTO_LABEL) && p.mentions.length === 0)
  assert.deepEqual(await runQueue(deps), { feitas: 0, parou: 'teto' })
  assert.equal(log.posts.length, 5, 'o aviso do teto não se repete')
  assert.equal(log.finished[0].metrics?.input_tokens, 2100)
  assert.ok(log.states.at(-1)!.startsWith('parado: '))
})

t('fila: qualquer falha = 1 chamada, sem repetição, para a fila e fica com motivo da lista fixa', async () => {
  const cases: [string, (b: string) => Response | Promise<Response>, string][] = [
    ['429', () => new Response('{"error":{"status":"RESOURCE_EXHAUSTED","message":"segredo-da-google"}}', { status: 429 }), 'limite_429'],
    ['503', () => new Response('{"error":{"status":"UNAVAILABLE"}}', { status: 503 }), '503'],
    ['timeout', () => new Promise((r) => setTimeout(r, 200, new Response('tarde'))), 'timeout'],
    ['rede', () => Promise.reject(new TypeError('fetch failed')), 'rede'],
    ['cortada', () => new Response(apiReply(TEXT, {}, 'incomplete')), 'resposta_cortada'],
    ['inválida', () => new Response(apiReply({ outra: 'coisa' })), 'saida_invalida'],
  ]
  for (const [name, respond, code] of cases) {
    const { deps, log } = queue([row(textTask), row(textTask, { key: 'segunda' })], { respond, timeoutMs: 30 })
    assert.deepEqual(await runQueue(deps), { feitas: 0, parou: 'falha' }, name)
    assert.equal(log.calls.length, 1, name)
    assert.ok(log.finished[0].state === 'failed' && log.finished[0].error?.includes(code), `${name}: ${log.finished[0].error}`)
    assert.equal(log.finished[0].output, null)
    assert.equal(log.posts.length, 2)
    assert.ok(!JSON.stringify([log.posts, log.finished, log.logs]).match(/segredo-da-google|chave-falsa/), name)
  }
})

t('fila: bloqueio pede informação e deixa seguir a próxima', async () => {
  let i = 0
  const { deps, log } = queue([row(textTask), row(textTask, { id: ID.replace(/.$/, '1') })], { respond: () => new Response(i++ ? apiReply(TEXT) : apiReply(undefined, { estado: 'bloqueado', motivo: 'Falta o preço.' })) })
  assert.deepEqual(await runQueue(deps), { feitas: 2, parou: 'vazia' })
  assert.deepEqual(log.finished.map((f) => f.state), ['blocked', 'needs_review'])
  assert.match(log.posts[1].body, /bloqueada: Falta o preço\./)
})

t('fila: sem chave, em pausa ou com o Gemini desligado na Sala não chama; a Sala em baixo não estraga o trabalho', async () => {
  const closed: Partial<QueueDeps>[] = [{ key: () => '' }, { settings: async () => ({ ...DEFAULT_SETTINGS, paused: true }) }, { settings: async () => ({ ...DEFAULT_SETTINGS, readError: 'x' }) }, { settings: async () => ({ ...DEFAULT_SETTINGS, agents: { ...DEFAULT_SETTINGS.agents, gemini: false } }) }]
  for (const over of closed) {
    const { deps, log } = queue([row(textTask)], over)
    await runQueue(deps)
    assert.equal(log.calls.length + log.finished.length + log.posts.length, 0)
  }
  const { deps, log } = queue([row(textTask)], { post: () => Promise.reject(new Error('sala')), setState: () => Promise.reject(new Error('sala')) })
  assert.equal((await runQueue(deps)).feitas, 1)
  assert.equal(log.finished[0].state, 'needs_review')
})

t('fila: não começa outra tarefa se o tempo da função não chegar', async () => {
  let clock = Date.parse('2026-12-22T10:00:00Z')
  const { deps, log } = queue([row(textTask), row(textTask)], { now: () => new Date((clock += 150_000)) })
  assert.equal((await runQueue(deps)).parou, 'tempo')
  assert.equal(log.calls.length, 1)
})

t('Office: o estado automático expira se o servidor cair a meio', async () => {
  const { deps, log } = queue([row(textTask)])
  await runQueue(deps)
  const task = log.states[0].replace('a_trabalhar: ', '')
  assert.ok(!hasActiveTask({ state: 'a_trabalhar', task }) && hasActiveTask({ state: 'a_trabalhar', task: 'Outra tarefa' }))
})

t('estado visível: desligado, ativo, teto atingido, erro', () => {
  const mode = { active: true, daily_cap: 4, task_cap: 2, actor: 'muse' as const, at: '', note: null }
  const s = (o: Partial<Parameters<typeof productionState>[0]>) => productionState({ mode, key: true, open: true, used: 1, usedTasks: 1, lastTaskCall: { status: 'publicada', error_code: null }, ...o }).estado
  assert.equal(s({ mode: { ...mode, active: false } }), 'desligado')
  assert.equal(s({}), 'ativo')
  assert.equal(s({ usedTasks: 2 }), 'teto_atingido')
  assert.equal(s({ used: 4 }), 'teto_atingido')
  assert.equal(s({ key: false }), 'erro')
  assert.equal(s({ open: false }), 'erro')
  assert.equal(s({ lastTaskCall: { status: 'erro', error_code: 'limite_429' } }), 'erro')
})

/* ---------------- produto ---------------- */

const files = (f: BuiltFile[], papel: BuiltFile['papel']) => f.filter((x) => x.papel === papel)

t('produto PDF: conteúdo → imagens 2000×1500 → PDF Letter e A4 que abrem com as páginas certas → rascunho', async () => {
  const { deps, log } = queue([row(pdfTask)], { respond: () => new Response(apiReply(pdfResult)) })
  assert.deepEqual(await runQueue(deps), { feitas: 1, parou: 'vazia' })
  assert.equal(log.calls.length, 1)
  const built = [...log.uploads.values()]
  assert.equal(files(built, 'imagem').length, 6)
  for (const f of files(built, 'imagem')) assert.deepEqual(pngSize(f.bytes), { w: 2000, h: 1500 })
  const sizes = []
  for (const f of files(built, 'entrega')) {
    const pdf = await PDFDocument.load(f.bytes)
    assert.equal(pdf.getPageCount(), 8)
    assert.equal(pdf.getAuthor() ?? '', '', 'sem metadados de autor')
    sizes.push(Math.round(pdf.getPage(0).getWidth()))
  }
  assert.deepEqual(sizes, [612, 595])
  assert.ok([...log.uploads.keys()].every((k) => k.startsWith(`gemini/${ID}/1/`)))
  const l = listingFrom(row(pdfTask), log.finished[0].output as ProductOutput, log.files[0]!)
  assert.ok(l.images.length === 6 && l.images.every((x) => storedPath(x)) && l.title.length <= 140 && l.tags.length === 13)
  assert.equal(directFiles(l).length, 2, 'os dois PDFs vão diretos para o Etsy')
  assert.ok(!('price' in l) && !('status' in l) && !('slug' in l), 'preço, estado e slug não vêm do Gemini')
  assert.match(log.posts.at(-1)!.body, /pronta para a revisão do Muse.*Nada foi enviado para o Etsy/s)
})

t('produto XLSX: livro que abre, com as folhas pedidas, fórmulas e sem notas de IA', async () => {
  const p = parseOutput(row(xlsxTask), inner(xlsxResult))
  assert.equal(p.kind, 'ok', JSON.stringify(p).slice(0, 300))
  const built = await buildProductFiles(row(xlsxTask), (p as { output: ProductOutput }).output)
  assert.equal(files(built, 'entrega').length, 1)
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(files(built, 'entrega')[0].bytes as unknown as ArrayBuffer)
  const names = wb.worksheets.map((w) => w.name)
  for (const s of xlsxResult.folha.sheets) assert.ok(names.includes(s.name), s.name)
  let formulas = 0
  let body = ''
  wb.eachSheet((w) => w.eachRow((r) => r.eachCell((c) => { if (c.formula) formulas++; body += `${c.text}\n` })))
  assert.ok(formulas > 20)
  assert.ok(!/\bAI\b|artificial/i.test(body))
  assert.ok(files(built, 'imagem').length >= 5)
})

t('produto: se os ficheiros falham, os textos ficam guardados e não se gasta outra chamada', async () => {
  const { deps, log } = queue([row(pdfTask), row(textTask)], { respond: () => new Response(apiReply(pdfResult)), upload: () => Promise.reject(new Error('sem storage')) })
  assert.equal((await runQueue(deps)).parou, 'falha')
  assert.ok(log.finished[0].state === 'running' && log.finished[0].output && log.files[0] === null && log.calls.length === 1)
  assert.match(log.posts.at(-1)!.body, /falhou nos ficheiros.*sem storage/s)
})

t('GeminiError não leva a chave nem o texto da Google', () => assert.ok(!JSON.stringify(new GeminiError('rede')).includes('chave')))

chain.then(
  () => console.log(`${n} testes ok (teto, claim atómico, permissões e aprovação reais: scripts/test-gemini-producao-db.sql)`),
  (e) => {
    console.error(e)
    process.exit(1)
  },
)
