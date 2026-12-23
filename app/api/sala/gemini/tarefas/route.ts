import { NextResponse, after } from 'next/server'
import { mayAddTaskByToken } from '@/lib/gemini'
import { addTask, listTasks, runQueue } from '@/lib/gemini-producao'
import { agentFromRequest, touchPresence } from '@/lib/team'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

/** Lista de tarefas. Muse e Claude (para o Claude saber o que foi feito enquanto esteve sem uso). */
export async function GET(req: Request) {
  const agent = agentFromRequest(req)
  if (!agent) return NextResponse.json({ error: 'Token em falta ou inválido.' }, { status: 401 })
  if (agent === 'gemini') return NextResponse.json({ error: 'O Gemini não lê a fila por token.' }, { status: 403 })
  try {
    const [tarefas] = await Promise.all([listTasks(), touchPresence(agent)])
    return NextResponse.json({ tarefas })
  } catch {
    console.error('gemini tarefas GET')
    return NextResponse.json({ error: 'Não consegui ler a fila.' }, { status: 500 })
  }
}

/** Mete na fila uma tarefa autorizada, com o token do Muse ou do Claude. O resultado espera sempre pelo Muse. Repetir o mesmo pedido devolve a mesma tarefa. */
export async function POST(req: Request) {
  const agent = agentFromRequest(req)
  if (!agent) return NextResponse.json({ error: 'Token em falta ou inválido.' }, { status: 401 })
  if (!mayAddTaskByToken(agent)) return NextResponse.json({ error: 'Só o Muse, o António ou o Claude metem tarefas.' }, { status: 403 })
  const json = await req.json().catch(() => null)
  if (!json) return NextResponse.json({ error: 'Corpo JSON inválido.' }, { status: 400 })
  try {
    const [r] = await Promise.all([addTask(json, agent), touchPresence(agent)])
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
    if (!r.repetida) after(() => runQueue())
    return NextResponse.json({ id: r.id, id_tarefa: r.key, estado: r.state, repetida: r.repetida }, { status: r.repetida ? 200 : 201 })
  } catch {
    console.error('gemini tarefas POST')
    return NextResponse.json({ error: 'Não consegui gravar a tarefa.' }, { status: 500 })
  }
}
