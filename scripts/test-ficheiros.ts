/** Troca do PDF de links pelos ficheiros do produto num rascunho. npm run test:ficheiros. Etsy, Supabase e Drive simulados. */
import assert from 'node:assert/strict'

Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: 'http://supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'x', ETSY_API_KEY: 'x', NEXT_PUBLIC_SITE_URL: 'http://site.test' })

type F = { listing_file_id: number; filename: string; size_bytes: number }
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } })
let files: F[] = []
let state = 'draft'
let log: string[] = []
let failUpload = 0
let fewest = 9
let short = false
let nextId = 100

globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
  const url = new URL(input instanceof Request ? input.url : String(input))
  const method = init.method ?? 'GET'
  if (url.host === 'supabase.test') {
    if (method === 'GET' && url.searchParams.get('key') === 'eq.etsy_tokens') return json([{ value: { access_token: '1.t', refresh_token: 'r', expires_at: Date.now() + 1e6, user_id: '1', shop_id: 7 } }])
    return method === 'GET' ? json([]) : new Response(null, { status: 204 })
  }
  if (url.host === 'drive.google.com') return new Response('x'.repeat(Number(url.searchParams.get('id')) - (short ? 1 : 0)), { headers: { 'content-type': 'application/zip' } })
  if (url.host !== 'api.etsy.com') throw new Error(`Rede não simulada: ${url}`)
  if (method === 'GET' && url.pathname.endsWith('/application/listings/123')) return json({ state })
  const base = '/v3/application/shops/7/listings/123/files'
  if (url.pathname === base && method === 'GET') return json({ count: files.length, results: files })
  if (url.pathname === base && method === 'POST') {
    if (files.length >= 5) return json({ error: 'too many files' }, 400)
    if (failUpload && --failUpload === 0) return json({ error: 'x' }, 500)
    const f = (init.body as FormData).get('file') as File
    files.push({ listing_file_id: nextId++, filename: f.name, size_bytes: f.size })
    log.push(`+${f.name}`)
    return json({}, 201)
  }
  if (url.pathname.startsWith(`${base}/`) && method === 'DELETE') {
    const f = files.find((x) => x.listing_file_id === Number(url.pathname.split('/').pop()))!
    files = files.filter((x) => x !== f)
    fewest = Math.min(fewest, files.length)
    log.push(`-${f.filename}`)
    return new Response(null, { status: 204 })
  }
  throw new Error(`Pedido inesperado ao Etsy: ${method} ${url.pathname}`)
}) as typeof fetch

const d = (n: number) => ({ label: `f${n}`, button: 'x', drive_id: String(n), file: `f${n}.zip`, bytes: n })
const listing = { id: 'l', slug: 'kit', etsy_listing_id: 123, status: 'draft', deliverables: [11, 12, 13, 14, 15].map(d) }
const pdf = { listing_file_id: 1, filename: 'kit-download.pdf', size_bytes: 2 }

async function main() {
  const { buyerFiles, replaceDraftFiles } = await import('../lib/draft-files')
  const run = () => replaceDraftFiles(listing as never)
  let n = 0
  const t = async (name: string, fn: () => unknown) => {
    files = [{ ...pdf }]; state = 'draft'; log = []; failUpload = 0; fewest = 9; short = false
    await fn()
    n++
    console.log('ok', name)
  }
  await t('quatro entram, o PDF sai, entra o quinto', async () => {
    assert.equal((await run()).length, 5)
    assert.deepEqual(log, ['+f11.zip', '+f12.zip', '+f13.zip', '+f14.zip', '-kit-download.pdf', '+f15.zip'])
    assert.equal(fewest, 4)
  })
  await t('repetir não duplica nem apaga nada', async () => {
    await run(); log = []
    assert.equal((await run()).length, 5)
    assert.deepEqual(log, [])
  })
  await t('falha a meio: o PDF fica, e repetir completa', async () => {
    failUpload = 3
    await assert.rejects(run(), /500/)
    assert.ok(files.some((f) => f.filename === pdf.filename))
    assert.equal((await run()).length, 5)
    assert.equal(files.some((f) => f.filename === pdf.filename), false)
  })
  await t('falha no quinto, depois de sair o PDF: repetir completa', async () => {
    failUpload = 5
    await assert.rejects(run(), /500/)
    assert.equal(files.length, 4)
    assert.equal((await run()).length, 5)
  })
  await t('publicado: recusa sem mexer', async () => {
    state = 'active'
    await assert.rejects(run(), /só se trocam ficheiros em rascunhos/)
    assert.deepEqual(log, [])
  })
  await t('ficheiro desconhecido no rascunho: recusa sem mexer', async () => {
    files.push({ listing_file_id: 2, filename: 'outro.pdf', size_bytes: 3 })
    await assert.rejects(run(), /outro\.pdf/)
    assert.deepEqual(log, [])
  })
  await t('Drive devolve um ficheiro incompleto: recusa sem mexer', async () => {
    short = true
    await assert.rejects(run(), /Não mexi em nada/)
    assert.deepEqual(log, [])
  })
  await t('anúncios normais (links) não têm este botão', () => {
    assert.deepEqual(buyerFiles({ deliverables: [{ label: 'a', button: 'b', drive_id: 'x' }] }), [])
    assert.deepEqual(buyerFiles({ deliverables: [] }), [])
  })
  console.log(`${n} testes passaram`)
}
main()
