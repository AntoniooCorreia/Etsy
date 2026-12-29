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
  // um modelo em 503 (3 tentativas) e o outro a responder, com o mesmo pedido
  let x = await run((b) => (b.model === GEMINI_MODEL ? err(503, 'service_unavailable', `busy ${KEY} projects/123456789012`) : ok()))
  const of = (m: string) => x.bodies.filter((b) => b.model === m)
  assert.deepEqual([of(GEMINI_MODEL).length, of('gemini-3.6-flash').length], [3, 1])
  assert.deepEqual({ ...of(GEMINI_MODEL)[0], model: '' }, { ...of('gemini-3.6-flash')[0], model: '' })
  assert(x.bodies.every((b) => b.store === false && b.generation_config.max_output_tokens === 32_768))
  x.r.testes.sort((a, b) => b.tentativas - a.tentativas)
  assert.deepEqual(x.r.testes[0].tentativas, 3)
  assert.deepEqual(new Set(x.finished), new Set(['diag_503_service_unavailable', null]))
  assert.equal(x.r.testes[0].erro!.message, 'busy [chave] projects/…9012')
  assert.equal(x.r.chave, '••••WXYZ')
  for (const k of x.reserved) assert.match(k, /^\d{4}-\d{2}-\d{2} chamada [0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/)
  // chave, quota ou faturação: uma tentativa por modelo
  for (const c of [400, 401, 402, 403, 429]) assert.equal((await run(() => err(c, 'x'))).bodies.length, 2)
  // só sobra uma chamada no teto: corre um modelo
  assert.equal((await run(ok, 1)).bodies.length, 1)
  // sem teto não há chamada
  x = await run(ok, 0)
  assert.equal(x.bodies.length, 0)
  assert.equal(x.r.notas.length, 2)
  assert(!mask('AIzaSyA1234567890abcdef', '').includes('1234567890'))
  console.log('ok diagnóstico do Gemini')
}
main()
