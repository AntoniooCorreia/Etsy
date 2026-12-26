/**
 * Rascunhos do Etsy: transferência imediata (when_made) e «Craft type» nos esquemas. npm run test:etsy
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
/** Atributos que a categoria pede, os que o rascunho já tem e a resposta do Etsy ao gravar um. */
let categoryProps: unknown[] = []
let draftProps: unknown[] = []
let onProperty: () => Response = () => json({})
/** O que o motor gravou em shop.listings, por ordem. */
let saved: Record<string, unknown>[] = []
let settings: { key: string; value: Record<string, { values: string[] }> }[] = []
/** false: o Etsy responde bem à gravação, mas o valor não fica. */
let keeps = true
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
    if (method === 'POST' && url.pathname.endsWith('/settings')) settings.push(JSON.parse(String(init.body)))
    if (method === 'PATCH' && url.pathname.endsWith('/listings')) saved.push(JSON.parse(String(init.body)))
    return new Response(null, { status: 204 })
  }
  if (url.host === 'api.etsy.com') {
    const body = init.body instanceof URLSearchParams ? new URLSearchParams(init.body) : init.body
    calls.push({ method, path: url.pathname, body })
    if (method === 'POST' && url.pathname.endsWith('/shops/7/listings')) return onCreate(body as URLSearchParams)
    if (/\/seller-taxonomy\/nodes\/\d+\/properties$/.test(url.pathname)) return json({ results: categoryProps })
    if (url.pathname.endsWith('/listings/123/properties')) return json({ results: draftProps })
    if (method === 'PUT' && /\/listings\/123\/properties\/\d+$/.test(url.pathname)) {
      const res = onProperty()
      const b = body as URLSearchParams
      if (res.ok && keeps) draftProps = [{ property_id: Number(url.pathname.split('/').pop()), value_ids: b.getAll('value_ids[]').map(Number), values: b.getAll('values[]') }]
      return res
    }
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
  const { pickCraftTypes } = await import('../lib/craft-type')
  let n = 0
  const t = async (name: string, fn: () => unknown) => {
    calls = []
    onCreate = () => json({ listing_id: 123 })
    onProperty = () => json({})
    categoryProps = []
    draftProps = []
    saved = []
    settings = []
    keeps = true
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

  // recorte da resposta real do Etsy para a categoria 6343 (lida a 25/12/2026)
  const craftType = {
    property_id: 47626759760, name: 'Craft type', display_name: 'Craft type', is_required: true, supports_attributes: true, is_multivalued: true, max_values_allowed: 5,
    possible_values: [{ value_id: 543, name: 'Crochet' }, { value_id: 544, name: 'Cross stitch' }, { value_id: 550, name: 'Embroidery' }], selected_values: [],
  }
  const occasion = { ...craftType, property_id: 46803063641, name: 'Occasion', display_name: 'Occasion', is_required: false, possible_values: [] }
  const blackwork = 'Blackwork Pattern PDF, Azulejo Tile Sampler, 36 Portuguese Tiles, One Color Counted Embroidery Chart, Geometric Backstitch, Letter and A4'
  const sashiko = 'Sashiko Pattern PDF, 24 Japanese Embroidery Designs, Visible Mending Patches, Hitomezashi, Printable Stick and Stitch Sheets, Letter and A4'
  const flowers = 'Cross Stitch Pattern PDF, Flowers After Dark, 9 Night Flowers, Botanical Moon Garden Sampler for Black or Navy Fabric, Letter and A4'
  const harbor = 'Coastal Cross Stitch Pattern PDF, Harbor Row, Seaside Houses and Boats Sampler, 10 Mini Charts, Nautical Counted Embroidery, Letter and A4'
  const sendPattern = (patch = {}) => sendListingToEtsy({ ...listing, taxonomy_id: 6343, title: sashiko, ...patch } as never)
  const puts = () => calls.filter((c) => c.method === 'PUT')
  const last = () => saved.at(-1)!

  await t('tipo de artesanato: o título manda, as tags só desempatam', () => {
    assert.deepEqual(pickCraftTypes({ title: blackwork }), ['Embroidery'])
    assert.deepEqual(pickCraftTypes({ title: sashiko }), ['Embroidery'])
    assert.deepEqual(pickCraftTypes({ title: 'Fox Pattern', tags: ['crochet fox'] }), ['Crochet'])
    assert.deepEqual(pickCraftTypes({ title: flowers }), ['Embroidery'])
    assert.deepEqual(pickCraftTypes({ title: harbor }), ['Embroidery'])
    assert.deepEqual(pickCraftTypes({ title: 'Crochet Fox', tags: ['embroidery'] }), ['Crochet'])
    assert.deepEqual(pickCraftTypes({ title: 'Macramé Wall Hanging' }), ['Macrame'])
    assert.deepEqual(pickCraftTypes({ title: 'Logic Puzzles', tags: ['brain teaser'] }), [])
  })

  await t('esquema: o rascunho sai com o Craft type preenchido e sem aviso', async () => {
    categoryProps = [craftType, occasion]
    await sendPattern()
    assert.equal(puts().length, 1)
    assert.equal(puts()[0].path, '/v3/application/shops/7/listings/123/properties/47626759760')
    const b = puts()[0].body as URLSearchParams
    assert.deepEqual([b.getAll('value_ids[]'), b.getAll('values[]')], [['550'], ['Embroidery']])
    const firstUpload = calls.findIndex((c) => c.method === 'POST' && /\/123\/(files|images)$/.test(c.path))
    assert.ok(calls.indexOf(puts()[0]) < firstUpload, 'tem de ficar preenchido antes dos ficheiros e das imagens')
    assert.deepEqual(settings.filter((s) => s.key === 'craft_type_log').map((s) => s.value['123'].values), [['Embroidery']])
    assert.deepEqual([last().status, last().etsy_error], ['draft', null])
  })

  await t('categoria sem Craft type: não grava nada', async () => {
    categoryProps = [occasion]
    await sendPattern()
    assert.equal(puts().length, 0)
    assert.deepEqual([last().status, last().etsy_error], ['draft', null])
  })

  await t('escolha já feita no rascunho: não é substituída', async () => {
    categoryProps = [craftType]
    draftProps = [{ property_id: 47626759760, value_ids: [544], values: ['Cross stitch'] }]
    await sendPattern()
    assert.equal(puts().length, 0)
    assert.equal(last().etsy_error, null)
  })

  await t('técnica desconhecida: não inventa, cria o rascunho e avisa', async () => {
    categoryProps = [craftType]
    await sendPattern({ title: 'Fox Pattern PDF', tags: ['fox'] })
    assert.equal(puts().length, 0)
    assert.deepEqual([last().status, last().etsy_error], ['draft', 'Antes de publicar, preenche no Etsy: Craft type.'])
  })

  await t('o Etsy aceita mas o valor não fica: avisa, em vez de dar por feito', async () => {
    categoryProps = [craftType]
    keeps = false
    await sendPattern()
    assert.deepEqual([last().status, last().etsy_error], ['draft', 'Antes de publicar, preenche no Etsy: Craft type.'])
    assert.equal(settings.filter((s) => s.key === 'craft_type_log').length, 0)
  })

  await t('a primeira gravação falha: repete no fim e fica preenchido', async () => {
    categoryProps = [craftType]
    let n = 0
    onProperty = () => (n++ ? json({}) : json({ error: 'x' }, 500))
    await sendPattern()
    assert.equal(puts().length, 2)
    assert.equal(last().etsy_error, null)
  })

  await t('o Etsy recusa o atributo: o rascunho fica, com aviso', async () => {
    categoryProps = [craftType]
    onProperty = () => json({ error: 'x' }, 400)
    assert.equal(await sendPattern(), 123)
    assert.equal(last().status, 'draft')
    assert.match(String(last().etsy_error), /confirma no Etsy o «Craft type».*400/)
  })

  console.log(`${n} testes passaram`)
}

main().catch((e) => { console.error(e); process.exit(1) })
