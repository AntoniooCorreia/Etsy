/**
 * Canal em tempo real do Office (server-sent events): lê os estados de 15 em 15 s (proteção da quota Supabase) e só envia o que mudou.
 * Eventos: "estado" (dados completos), "hora" (leitura sem mudanças) e "falha" (não se conseguiu ler).
 * Não sabe de onde vêm os dados, para se poder testar sem base de dados.
 */

export const TICK_MS = 15_000
/** Os trabalhos (histórico, chamadas e fila) mudam menos: leem-se quando um estado muda e, no mínimo, a esta cadência. */
export const FULL_MS = 60_000
/** Cada ligação fecha aqui e o browser volta a ligar: confirma a sessão de novo e fica abaixo do maxDuration da rota. */
export const LIFE_MS = 240_000
const MAX_FAILURES = 5

export function teamStream<S, T extends { now: string }>(o: {
  /** leitura curta; "key" muda quando algum estado muda */
  quick: (now: Date) => Promise<{ key: string; states: S }>
  full: (now: Date, states: S) => Promise<T>
  signal: AbortSignal
}): ReadableStream<Uint8Array> {
  const enc = new TextEncoder()
  let stopped = false
  let wake = () => {}
  const stop = () => { stopped = true; wake() }
  const sleep = (ms: number) => new Promise<void>((resolve) => {
    if (stopped) return resolve()
    const timer = setTimeout(resolve, ms)
    wake = () => { clearTimeout(timer); resolve() }
  })

  return new ReadableStream<Uint8Array>({
    start(ctrl) {
      o.signal.addEventListener('abort', stop)
      if (o.signal.aborted) stop()
      const write = (text: string) => { if (!stopped) ctrl.enqueue(enc.encode(text)) }
      const send = (event: string, data: unknown) => write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
      const run = async () => {
        const began = Date.now()
        let key: string | null = null
        let sent: string | null = null
        let fullAt = 0
        let failures = 0
        write('retry: 15000\n\n')
        while (!stopped && Date.now() - began < LIFE_MS) {
          const t0 = Date.now()
          const now = new Date(t0)
          try {
            const q = await o.quick(now)
            if (q.key !== key || t0 - fullAt >= FULL_MS) {
              const data = await o.full(now, q.states)
              key = q.key
              fullAt = t0
              const print = JSON.stringify({ ...data, now: null })
              if (print !== sent) send('estado', data)
              else send('hora', { now: data.now })
              sent = print
            } else send('hora', { now: now.toISOString() })
            failures = 0
          } catch (e) {
            console.error('office em tempo real: leitura falhou', e)
            send('falha', { now: now.toISOString() })
            if (++failures >= MAX_FAILURES) {
              write('retry: 15000\n\n')
              break
            }
          }
          await sleep(Math.max(0, TICK_MS - (Date.now() - t0)))
        }
        o.signal.removeEventListener('abort', stop)
        if (!stopped) ctrl.close()
      }
      void run()
    },
    cancel: stop,
  })
}
