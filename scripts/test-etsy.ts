/**
 * Rascunhos do Etsy como transferência imediata (when_made). npm run test:etsy
 * O Etsy, o Supabase e o Drive são simulados em fetch: nada sai para a rede e nenhum rascunho real é criado.
 */
import assert from 'node:assert/strict'

Object.assign(process.env, {
  NEXT_PUBLIC_SUPABASE_URL: 'http://supabase.test',
  SUPABASE_SERVICE_ROLE_KEY: 'x',
  ETSY_API_KEY: 'x',
  NEXT_PUBLIC_SITE_URL: 'http://site.test',
})

type Call = { method: string; path: string; body: unknown }
let calls: Call[] = []
/** Resposta do Etsy simulado à criação do rascunho. */
let onCreate: (form: URLSearchParams) => Response = () => json({ listing_id: 123 })
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } })

globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
  const url = new URL(input instanceof Request ? input.url : String(input))
  const method = init.method ?? 'GET'
  if (url.host === 'supabase.test') {
    if (url.pathname.startsWith('/storage/')) return new Response('xlsx')
    if (url.pathname.endsWith('/settings') && method === 'GET') {
      const key = url.searchParams.get('key')
      if (key === 'eq.etsy_tokens') return json([{ value: { access_token: '1.t', refresh_token: 'r', expires_at: Date.now() + 1e6, user_id: '1', shop_id: 7 } }])
      if (key === 'eq.etsy_taxonomy') return json([{ value: { id: 12471, path: 'x' } }])
      return json([])
    }
    return new Response(null, { status: 204 })
  }
  if (url.host === 'api.etsy.com') {
    const body = init.body instanceof URLSearchParams ? new URLSearchParams(init.body) : init.body
    calls.push({ method, path: url.pathname, body })
    if (method === 'POST' && url.pathname.endsWith('/shops/7/listings')) return onCreate(body as URLSearchParams)
    return json({ count: 0, results: [] })
  }
  if (url.host === 'drive.google.com' || url.host === 'site.test') return new Response('x', { headers: { 'content-type': 'image/png' } })
  throw new Error(`Rede não simulada: ${url}`)
}) as typeof fetch

const created = () => calls.filter((c) => c.method === 'POST' && c.path.endsWith('/shops/7/listings')).map((c) => c.body as URLSearchParams)
const eras = () => created().map((b) => b.get('when_made'))

const listing = {
  id: 'l1', slug: 'elements', short_name: null, title: 'Elements of Art Worksheets', description: 'd', tags: ['art'], price: 5.99,
  taxonomy_id: 12471, image_drive_ids: ['img'], xlsx_drive_id: null, sheets_drive_id: null, delivery_drive_id: 'pdf', format: null,
  deliverables: [], steps: null, status: 'ready', etsy_listing_id: null,
}
const product = { id: 'p1', slug: 'sheet', title: 'Sheet', description: 'd', price_cents: 999, tags: ['a'], file_path: 'sheet.xlsx', spec: { workbook: { sheets: [] } } }

async function main() {
  const { sendListingToEtsy, createEtsyDraft, recentlyMade } = await import('../lib/etsy')
  let n = 0
  const t = async (name: string, fn: () => unknown) => {
    calls = []
    onCreate = () => json({ listing_id: 123 })
    await fn()
    n++
    console.log('ok', name)
  }
  const send = () => sendListingToEtsy({ ...listing } as never)
  const [now, before] = recentlyMade()

  await t('período: o ano corrente primeiro, o anterior a seguir', () => {
    assert.deepEqual(recentlyMade(new Date('2026-12-22T12:00:00Z')), ['2020_2026', '2020_2025'])
    assert.deepEqual(recentlyMade(new Date('2027-01-01T00:00:00Z')), ['2020_2027', '2020_2026'])
  })

  await t('fila: rascunho digital imediato, com o ficheiro anexado', async () => {
    assert.equal(await send(), 123)
    assert.deepEqual(eras(), [now])
    const b = created()[0]
    assert.deepEqual([b.get('type'), b.get('who_made'), b.get('is_supply')], ['download', 'i_did', 'false'])
    assert.equal(calls.filter((c) => c.method === 'POST' && c.path.endsWith('/123/files')).length, 1)
  })

  await t('plano B: o mesmo', async () => {
    assert.equal(await createEtsyDraft(product as never), 123)
    assert.deepEqual(eras(), [now])
    assert.equal(calls.filter((c) => c.method === 'POST' && c.path.endsWith('/123/files')).length, 1)
  })

  await t('viragem do ano: se o Etsy ainda não aceita o ano novo, usa o anterior', async () => {
    onCreate = (b) => (b.get('when_made') === now ? json({ error: 'invalid when_made' }, 400) : json({ listing_id: 123 }))
    assert.equal(await send(), 123)
    assert.deepEqual(eras(), [now, before])
  })

  await t('erro 400 por outro motivo: mostra o primeiro erro e nunca volta a "por encomenda"', async () => {
    onCreate = (b) => json({ error: `título inválido (${b.get('when_made')})` }, 400)
    await assert.rejects(send, new RegExp(`título inválido \\(${now}\\)`))
    assert.deepEqual(eras(), [now, before])
  })

  await t('erro 500: não repete, para não duplicar rascunhos', async () => {
    onCreate = () => json({ error: 'x' }, 500)
    await assert.rejects(send, /→ 500/)
    assert.equal(created().length, 1)
  })

  console.log(`${n} testes passaram`)
}

main().catch((e) => { console.error(e); process.exit(1) })
