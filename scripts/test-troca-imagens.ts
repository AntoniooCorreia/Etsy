/** Troca de imagens de anúncios publicados, com um Etsy de mentira. Sem rede. npm run test:troca-imagens */
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_SETTINGS } from '../lib/team'
import { SWAPS, handleSwapGet, handleSwapPost, type LiveImage, type SwapDeps, type SwapRecord } from '../lib/troca-imagens'

const tokens = { claude: 'c'.repeat(40), muse: 'm'.repeat(40), gemini: 'g'.repeat(40) }
for (const [a, v] of Object.entries(tokens)) process.env[`TEAM_TOKEN_${a.toUpperCase()}`] = v

let n = 0
const t = async (name: string, fn: () => unknown) => { await fn(); n++; console.log('ok', name) }
const CLEANING = 4636456162
const WEDDING = 4646843842

function world(count: number) {
  let next = 1000
  const img = (id: number, rank: number): LiveImage => ({ id, rank, width: 2000, height: 1600, url: `u${id}` })
  const w = {
    images: Array.from({ length: count }, (_, i) => img(i + 1, i + 1)),
    listing: { state: 'active', title: 'T', description: 'D', price: '12.99 EUR', tags: ['a'], quantity: 999, taxonomy_id: 1, auto_renew: true },
    record: null as SwapRecord | null, paused: false, failAt: 0, puts: 0,
  }
  const deps: SwapDeps = {
    settings: async () => ({ ...DEFAULT_SETTINGS, paused: w.paused }),
    listing: async () => ({ ...w.listing }),
    images: async () => w.images.map((i) => ({ ...i })).sort((a, b) => a.rank - b.rank),
    file: async (id, k) => readFileSync(join('assets/anuncios', String(id), `${String(k).padStart(2, '0')}.jpg`)),
    put: async (_id, rank, image) => {
      if (++w.puts === w.failAt) throw new Error('Etsy 500')
      w.images = [...w.images.filter((i) => i.rank !== rank), img(typeof image === 'number' ? image : next++, rank)]
    },
    remove: async (_id, imageId) => { w.images = w.images.filter((i) => i.id !== imageId) },
    record: async () => w.record,
    saveRecord: async (_id, r) => { w.record = r },
    now: () => new Date('2026-12-24T08:00:00Z'),
  }
  return { w, deps }
}
const post = (deps: SwapDeps, body: unknown, agent: keyof typeof tokens | null = 'claude') =>
  handleSwapPost(new Request('http://x/api/sala/imagens', { method: 'POST', headers: agent ? { authorization: `Bearer ${tokens[agent]}` } : {}, body: JSON.stringify(body) }), deps)
const ids = (w: { images: LiveImage[] }) => [...w.images].sort((a, b) => a.rank - b.rank).map((i) => i.id)

async function main() {
  await t('os ficheiros aprovados existem, são JPEG e batem com a lista', () => {
    for (const [id, s] of Object.entries(SWAPS)) {
      const dir = join('assets/anuncios', id)
      assert.ok(existsSync(dir))
      assert.equal(readdirSync(dir).length, s.images)
      for (const f of readdirSync(dir)) assert.equal(readFileSync(join(dir, f)).readUInt16BE(0), 0xffd8)
    }
    assert.deepEqual(readdirSync('assets/anuncios').sort(), Object.keys(SWAPS).sort())
  })
  await t('Cleaning: troca só a capa', async () => {
    const { w, deps } = world(5)
    assert.equal((await post(deps, { anuncio: CLEANING, acao: 'trocar' })).status, 200)
    assert.deepEqual(ids(w), [1000, 2, 3, 4, 5])
    assert.equal(w.record?.state, 'feito')
  })
  await t('Wedding: 7 passam a 10, e desfazer volta às 7', async () => {
    const { w, deps } = world(7)
    assert.equal((await post(deps, { anuncio: WEDDING, acao: 'trocar' })).status, 200)
    assert.deepEqual(ids(w), Array.from({ length: 10 }, (_, i) => 1000 + i))
    assert.equal((await post(deps, { anuncio: WEDDING, acao: 'trocar' })).status, 409)
    assert.equal((await post(deps, { anuncio: WEDDING, acao: 'desfazer' })).status, 200)
    assert.deepEqual(ids(w), [1, 2, 3, 4, 5, 6, 7])
  })
  await t('falha a meio: retoma e continua a poder desfazer para o original', async () => {
    const { w, deps } = world(7)
    w.failAt = 4
    assert.equal((await post(deps, { anuncio: WEDDING, acao: 'trocar' })).status, 502)
    assert.equal(w.record?.state, 'a_meio')
    assert.equal((await post(deps, { anuncio: WEDDING, acao: 'trocar' })).status, 200)
    assert.equal(w.images.length, 10)
    await post(deps, { anuncio: WEDDING, acao: 'desfazer' })
    assert.deepEqual(ids(w), [1, 2, 3, 4, 5, 6, 7])
  })
  await t('recusas: sem token, Gemini, fora da lista, número de imagens diferente, pausa, inativo', async () => {
    const { w, deps } = world(6)
    const go = { anuncio: WEDDING, acao: 'trocar' }
    assert.equal((await post(deps, go, null)).status, 401)
    assert.equal((await post(deps, go, 'gemini')).status, 403)
    assert.equal((await post(deps, { ...go, anuncio: 4646843230 })).status, 404)
    assert.equal((await post(deps, { ...go, acao: 'apagar' })).status, 400)
    assert.equal((await post(deps, go)).status, 409)
    w.paused = true
    assert.equal((await post(deps, go)).status, 409)
    const other = world(7)
    other.w.listing.state = 'inactive'
    assert.equal((await post(other.deps, go)).status, 409)
    assert.equal(w.puts + other.w.puts, 0)
  })
  await t('avisa se outro campo do anúncio mudar', async () => {
    const { w, deps } = world(5)
    const put = deps.put
    deps.put = async (...a) => { await put(...a); w.listing.title = 'outro' }
    const res = await post(deps, { anuncio: CLEANING, acao: 'trocar' })
    assert.equal(res.status, 500)
    assert.deepEqual((await res.json()).problemas, ['mudou: title'])
  })
  await t('GET só lê', async () => {
    const { w, deps } = world(5)
    const res = await handleSwapGet(new Request(`http://x/?anuncio=${CLEANING}`, { headers: { authorization: `Bearer ${tokens.muse}` } }), deps)
    assert.equal((await res.json()).imagens.length, 5)
    assert.equal(w.puts, 0)
  })
  console.log(`${n} testes ok`)
}
main().catch((e) => { console.error(e); process.exit(1) })
