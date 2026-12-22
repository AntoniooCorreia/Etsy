// Carregado antes do servidor no teste ponta a ponta: as APIs da Google e do Etsy são simuladas e qualquer outra saída para a Internet é recusada.
import fs from 'node:fs'
import path from 'node:path'

const OUT = process.env.E2E_OUT
const real = globalThis.fetch
const log = (line) => fs.appendFileSync(path.join(OUT, 'rede.jsonl'), `${JSON.stringify(line)}\n`)
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } })

globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
  if (url.protocol === 'data:' || ['127.0.0.1', 'localhost'].includes(url.hostname)) return real(input, init)
  if (url.hostname === 'generativelanguage.googleapis.com') {
    log({ api: 'gemini', corpo: JSON.parse(init.body) })
    const mode = fs.existsSync(path.join(OUT, 'gemini-falha')) ? 'falha' : JSON.parse(JSON.parse(init.body).input).produto?.formato
    if (mode === 'falha') return json({ error: { status: 'UNAVAILABLE', message: 'texto da Google que não pode ser guardado' } }, 503)
    await new Promise((r) => setTimeout(r, 1500))
    return new Response(fs.readFileSync(path.join(OUT, `resposta-${mode}.json`)), { headers: { 'content-type': 'application/json' } })
  }
  if (url.hostname === 'api.etsy.com') {
    const form = init.body instanceof FormData ? [...init.body.values()].filter((v) => v instanceof Blob).map((f) => `${f.name} ${f.type} ${f.size}`) : undefined
    const p = url.pathname.replace('/v3/application', '')
    log({ api: 'etsy', pedido: `${init.method ?? 'GET'} ${p}`, ...(form ? { ficheiros: form } : {}), ...(init.body instanceof URLSearchParams ? { campos: Object.fromEntries(init.body) } : {}) })
    return json((init.method ?? 'GET') === 'GET' ? { count: 0, results: [] } : { listing_id: 990001 })
  }
  log({ api: 'RECUSADA', url: url.href })
  throw new TypeError(`teste: saída recusada para ${url.hostname}`)
}
