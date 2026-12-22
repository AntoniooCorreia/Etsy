import { handleMark } from '@/lib/antigravity'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * O Muse marca o Gemini quando o põe a trabalhar via Antigravity (regras em lib/antigravity.ts).
 * {"agente":"gemini","origem":"antigravity","estado":"a_trabalhar"|"a_rever"|"parado","tarefa":"…"}
 * Repetir o mesmo pedido renova; "parado" (sem tarefa) termina.
 */
export const POST = (req: Request) => handleMark(req)
