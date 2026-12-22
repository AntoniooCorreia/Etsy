'use server'

import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { redirect } from 'next/navigation'
import { REVIEW_ACTIONS, addTask, rebuildFiles, reviewTask, runQueue, setMode, type ReviewAction } from '@/lib/gemini-producao'
import { verifiedAdmin } from '@/lib/session'

/** Tudo aqui exige a sessão do António e fica gravado como "antonio". O Muse, por token, usa /api/sala/gemini/… */
async function guard() {
  if (!(await verifiedAdmin())) redirect('/login')
}

const PAGE = '/admin/office/gemini'
function back(path: string, msg: string, kind: 'ok' | 'error' = 'ok'): never {
  revalidatePath('/admin/office', 'layout')
  redirect(`${path}${path.includes('?') ? '&' : '?'}${kind}=${encodeURIComponent(msg)}`)
}
const s = (f: FormData, k: string) => String(f.get(k) ?? '').trim()
const lines = (f: FormData, k: string) => s(f, k).split(/\r?\n/).map((l) => l.trim()).filter(Boolean)

/** Corre uma ação que fala com a base de dados e transforma um erro inesperado numa mensagem. */
async function attempt<T>(fn: () => Promise<T>, path: string): Promise<T> {
  try {
    return await fn()
  } catch {
    console.error('gemini: ação do Office falhou')
    back(path, 'Não consegui gravar. A migração do modo Gemini está aplicada?', 'error')
  }
}

export async function toggleProduction(f: FormData) {
  await guard()
  const ativo = s(f, 'ativo') === '1'
  const r = await attempt(() => setMode('antonio', { ativo }), PAGE)
  if (!r.ok) back(PAGE, r.error, 'error')
  if (ativo) after(() => runQueue())
  back(PAGE, ativo ? 'Gemini em produção. A fila começou a andar.' : 'Modo desligado. A tarefa que estiver a correr acaba, e mais nenhuma começa.')
}

export async function saveCaps(f: FormData) {
  await guard()
  const [teto_dia, teto_tarefas] = [Number(s(f, 'teto_dia')), Number(s(f, 'teto_tarefas'))]
  if (![teto_dia, teto_tarefas].every((n) => Number.isInteger(n) && n >= 0 && n <= 50)) back(PAGE, 'Os tetos são números inteiros de 0 a 50.', 'error')
  const r = await attempt(() => setMode('antonio', { teto_dia, teto_tarefas, nota: s(f, 'nota').slice(0, 300) }), PAGE)
  if (!r.ok) back(PAGE, r.error, 'error')
  back(PAGE, `Teto gravado: ${r.modo.daily_cap} chamadas por dia, até ${r.modo.task_cap} para tarefas.`)
}

export async function runNow() {
  await guard()
  after(() => runQueue())
  back(PAGE, 'A fila está a andar. A página atualiza-se sozinha.')
}

export async function queueTask(f: FormData) {
  await guard()
  const tipo = s(f, 'tipo')
  const contexto: unknown[] = lines(f, 'repo').map((repo) => ({ repo }))
  if (s(f, 'ctx_conteudo')) contexto.push({ nome: s(f, 'ctx_nome') || 'contexto.txt', conteudo: s(f, 'ctx_conteudo') })
  const [tipoBase, formato] = tipo.split('-')
  const r = await attempt(
    () =>
      addTask(
        {
          id_tarefa: s(f, 'id_tarefa'), tipo: tipoBase, titulo: s(f, 'titulo'), registo: s(f, 'registo'),
          brief: {
            objetivo: s(f, 'objetivo'), entregavel: s(f, 'entregavel'), formato: s(f, 'formato'), criterios: lines(f, 'criterios'), proibicoes: lines(f, 'proibicoes'),
            ...(s(f, 'notas') ? { notas: s(f, 'notas') } : {}),
          },
          contexto,
          ...(formato
            ? { produto: { formato, slug: s(f, 'slug'), preco_eur: Number(s(f, 'preco').replace(',', '.')), categoria_id: Number(s(f, 'categoria')), nicho: s(f, 'nicho'), idioma: s(f, 'idioma'), tema: s(f, 'tema') } }
            : {}),
        },
        'antonio',
      ),
    `${PAGE}?nova=1`,
  )
  if (!r.ok) back(`${PAGE}?nova=1`, r.error, 'error')
  if (!r.repetida) after(() => runQueue())
  back(`${PAGE}?t=${r.id}`, r.repetida ? 'Esta tarefa já existia: não entra duas vezes.' : 'Tarefa na fila.')
}

export async function decide(f: FormData) {
  await guard()
  const id = s(f, 'id')
  const acao = s(f, 'acao') as ReviewAction
  const path = `${PAGE}?t=${encodeURIComponent(id)}`
  if (!/^[0-9a-f-]{36}$/.test(id) || !REVIEW_ACTIONS.includes(acao)) back(PAGE, 'Pedido inválido.', 'error')
  const r = await attempt(() => reviewTask('antonio', { id, acao, registo: s(f, 'registo'), nota: s(f, 'nota') }), path)
  if (!r.ok) back(path, r.error, 'error')
  if (acao === 'refazer') after(() => runQueue())
  if (acao === 'ficheiros') after(() => rebuildFiles(id))
  const msg = {
    aprovar: r.listing_id ? 'Aprovado. O anúncio está na fila do painel, pronto a enviar como rascunho para o Etsy.' : 'Aprovado. Nada foi aplicado: usar o resultado é um passo à parte.',
    rejeitar: 'Rejeitado.', refazer: 'De volta à fila: gasta outra chamada.', ficheiros: 'A gerar os ficheiros outra vez, sem gastar chamadas.',
  }[acao]
  back(path, msg)
}
