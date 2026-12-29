/** Testes do diagnóstico do Gemini, com a API simulada: nenhuma chamada real. npm run test:gemini-diagnostico */
import assert from 'node:assert/strict'
import { GEMINI_MODEL } from '../lib/gemini'
import { diagnose, mask } from '../lib/gemini-diagnostico'

const KEY = 'chave-falsa-so-para-testes-WXYZ'
const err = (http: number, code: string, message = 'x') => new Response(JSON.stringify({ error: { code, message } }), { status: http })
const ok = () => new Response(JSON.stringify({ status: 'completed', usage: { total_input_tokens: 5, total_output_tokens: 1 } }))
const list = () => new Response(JSON.stringify({ models: [GEMINI_MODEL, 'gemini-3.6-flash'].map((m) => ({ name: `models/${m}` })) }))

async function run(gen: (body: Record<string, any>) => Response, cap = 9, listing = list) {
  const bodies: Record<string, any>[] = []
  const finished: (string | null)[] = []
  const reserved: string[] = []
  const r = await diagnose({
    key: () => KEY,
    now: () => new Date('2026-12-29T11:00:00Z'),
    fetchFn: (async (_u: string, i: RequestInit) => {
      if (i.method === 'GET') return listing()
      const b = JSON.parse(String(i.body))
      bodies.push(b)
      return gen(b)
    }) as typeof fetch,
    sleep: async () => {},
    reserve: async (k) => {
      if (reserved.length >= cap) return { ok: false, motivo: 'teto' }
      reserved.push(k)
      return { ok: true, id: k }
    },
    finish: async (_id, e) => void finished.push(e),
  })
  assert(r.ok)
  assert(!JSON.stringify(r).includes(KEY))
  return { r, bodies, finished, reserved }
}

async function main() {
  // 503 com a configuração das tarefas: 3 tentativas, depois compara com o pedido mínimo
  const heavy = (b: Record<string, any>) => b.generation_config.max_output_tokens > 1000
  let x = await run((b) => (heavy(b) ? err(503, 'service_unavailable', `busy ${KEY} projects/123456789012`) : ok()))
  assert.deepEqual(x.bodies.map(heavy), [true, true, true, false])
  assert(x.bodies.every((b) => b.model === GEMINI_MODEL && b.store === false))
  assert.deepEqual(x.r.testes.map((t) => t.tentativas), [1, 3, 1])
  assert.deepEqual(x.finished, ['diag_503_service_unavailable', null])
  assert.equal(x.r.testes[1].erro!.message, 'busy [chave] projects/…9012')
  assert.equal(x.r.chave, '••••WXYZ')
  for (const k of x.reserved) assert.match(k, /^\d{4}-\d{2}-\d{2} chamada [0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/)
  // responde: um só pedido
  x = await run(ok)
  assert.equal(x.bodies.length, 1)
  assert.equal(x.bodies[0].generation_config.max_output_tokens, 32_768)
  // chave, quota ou faturação: não gasta a segunda chamada
  for (const s of [400, 401, 402, 403, 429]) assert.equal((await run(() => err(s, 'x'))).bodies.length, 1)
  // sem teto não há chamada
  x = await run(ok, 0)
  assert.equal(x.bodies.length, 0)
  assert.equal(x.r.notas.length, 1)
  assert(!mask('AIzaSyA1234567890abcdef', '').includes('1234567890'))
  console.log('ok diagnóstico do Gemini')
}
main()
