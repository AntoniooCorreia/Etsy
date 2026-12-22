'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { markGemini, markSchema } from '@/lib/antigravity'
import { verifiedAdmin } from '@/lib/session'

const back = (msg: string, kind: 'ok' | 'error' = 'ok'): never => redirect(`/admin/office?${kind}=${encodeURIComponent(msg)}`)

/** O António marca (ou termina) o trabalho do Gemini via Antigravity, com a sessão do painel. */
export async function markAntigravity(f: FormData) {
  if (!(await verifiedAdmin())) redirect('/login')
  const estado = String(f.get('estado') ?? '')
  const parsed = markSchema.safeParse({
    agente: 'gemini',
    origem: 'antigravity',
    estado,
    ...(estado === 'parado' ? {} : { tarefa: String(f.get('tarefa') ?? '') }),
  })
  if (!parsed.success) return back('Escreve a tarefa do Gemini (até 200 caracteres).', 'error')
  let error: string | null = null
  try {
    const r = await markGemini('antonio', parsed.data)
    if (!r.ok) error = r.error
  } catch {
    error = 'Não consegui gravar o estado do Gemini.'
  }
  if (error) back(error, 'error')
  revalidatePath('/admin/office')
  back(estado === 'parado' ? 'Trabalho do Gemini via Antigravity terminado.' : 'Gemini marcado a trabalhar.')
}
