/**
 * Testes da usage do Alura (sem BD nem rede): valor verificado com hora, reposição, leitura automática e registo pela Sala.
 * npm run test:alura
 */
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import { handleSalaAluraPost, type SalaAluraDeps } from '../app/api/sala/alura/route'
import { AluraPanel, AluraRow } from '../app/admin/office/usage/alura'
import { createAluraReader } from '../lib/alura'
import { aluraBoardRow, aluraUsage, creditsText, type AluraReading } from '../lib/alura-shared'
import { buildUsageSnapshot } from '../lib/usage-shared'

const t = async (name: string, fn: () => void | Promise<void>) => {
  await fn()
  console.log('ok', name)
}

const SEEN: AluraReading = {
  plan: 'basic',
  allowance: 2000,
  used: 0,
  workspace: 'Antonio Correia Workspace',
  renews_on: '2027-01-24',
  method: 'verificado',
  observed_at: '2026-12-24T16:52:00+00:00',
  source: 'platform.alura.io',
}
const NOW = Date.parse('2026-12-24T17:30:00Z')
const text = (el: React.ReactElement) => renderToStaticMarkup(el).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
const both = (alura: ReturnType<typeof aluraUsage>, nowMs = NOW, error = false) => [
  text(<AluraPanel alura={alura} nowMs={nowMs} error={error} />),
  text(<AluraRow alura={alura} nowMs={nowMs} error={error} />),
]

async function main() {
  await t('valor verificado: plano, créditos, workspace, renovação e hora, marcado como tal', () => {
    for (const s of both(aluraUsage([SEEN]))) {
      for (const want of ['Basic', 'Último valor verificado', '0 de 2.000', 'Antonio Correia Workspace', '24/01/2027 (em 31 dias)', '24/12/2026, 16:52', '01/01/2027']) assert.ok(s.includes(want), `${want} em: ${s}`)
      assert.doesNotMatch(s, /Automático/)
    }
    assert.deepEqual(aluraBoardRow(aluraUsage([SEEN]), new Date(NOW)), { plan: 'Basic', credits: '0/2.000 usados', meta: 'verificado 24/12, 16:52', empty: false })
    assert.equal(creditsText(20000), '20.000')
  })

  await t('leitura do conector: créditos novos, workspace e renovação com a hora de quando foram vistos', () => {
    const conn: AluraReading = { ...SEEN, used: 25, workspace: null, renews_on: null, method: 'conector', observed_at: '2026-12-24T17:20:00Z', source: 'get_usage' }
    const [panel, row] = both(aluraUsage([conn, SEEN, SEEN]))
    assert.match(panel, /25 de 2\.000.*1\.975/)
    assert.match(panel, /Antonio Correia Workspace · visto 24\/12\/2026, 16:52 em platform\.alura\.io/)
    assert.match(panel, /Último valor lido/)
    assert.match(row, /lido 24\/12\/2026, 17:20/)
  })

  await t('sem leitura, com erro e depois da reposição: nenhum número como atual', () => {
    for (const s of both(null)) assert.match(s, /a aguardar/i)
    for (const s of both(null, NOW, true)) assert.match(s, /Não consegui ler/)
    for (const s of both(aluraUsage([SEEN]), Date.parse('2027-01-01T00:00:00Z'))) {
      assert.match(s, /a aguardar leitura/)
      assert.doesNotMatch(s, /2\.000/)
    }
    assert.match(both(aluraUsage([SEEN]), Date.parse('2027-01-25T10:00:00Z'))[0], /24\/01\/2027 \(já passou/)
  })

  await t('a versão do painel muda quando muda a leitura do Alura', () => {
    const snap = (used: number) => buildUsageSnapshot({ records: [], recordsError: false, api: null, apiError: false, alura: aluraUsage([{ ...SEEN, used }]), serverNow: SEEN.observed_at }).v
    assert.equal(snap(1), snap(1))
    assert.notEqual(snap(1), snap(2))
  })

  await t('leitura automática: só operações grátis, com cache, e nada sem chave ou com falha', async () => {
    const urls: string[] = []
    let status = 200
    const fake = (async (u: string, init: RequestInit) => {
      urls.push(u)
      assert.equal((init.headers as Record<string, string>).Authorization, 'Bearer chave')
      const body = u.includes('/me?') ? { workspace: { id: '1', name: 'W' } } : { plan: 'basic', credits: { allowance: 2000, used: 7, remaining: 1993 } }
      return new Response(JSON.stringify(body), { status })
    }) as unknown as typeof fetch
    const at = (min: number) => new Date(NOW + min * 60e3)
    const read = createAluraReader(fake, () => 'chave')
    const [a, b] = await Promise.all([read(at(0)), read(at(0))])
    assert.deepEqual([a?.used, a?.workspace, a?.method, b], [7, 'W', 'automatico', a])
    await read(at(4))
    assert.deepEqual(urls, ['https://api.alura.io/v1/usage?fields=plan,credits', 'https://api.alura.io/v1/me?fields=workspace'])
    status = 500
    const log = console.error
    const logged: unknown[] = []
    console.error = (...x) => void logged.push(...x)
    assert.equal(await read(at(6)), null)
    console.error = log
    assert.doesNotMatch(JSON.stringify(logged), /chave/)
    assert.equal(urls.length, 4)
    assert.equal(await createAluraReader(fake, () => undefined)(at(0)), null)
    assert.equal(urls.length, 4)
  })

  await t('POST /api/sala/alura: token, permissões, validação e cache', async () => {
    let agent: 'muse' | 'claude' | 'gemini' | null = 'claude'
    const saved: unknown[] = []
    let invalidated = 0
    const deps: SalaAluraDeps = {
      agentFromRequest: () => agent,
      current: async () => null,
      save: async (input, by) => (saved.push([input, by]), SEEN),
      invalidateCache: () => void invalidated++,
      touchPresence: async () => null,
    }
    const good = { plan: 'basic', allowance: 2000, used: 3, method: 'conector', source: 'get_usage' }
    const post = async (body: unknown) => (await handleSalaAluraPost(new Request('http://x', { method: 'POST', body: JSON.stringify(body) }), deps)).status
    assert.equal(await post(good), 201)
    assert.deepEqual(saved, [[good, 'claude']])
    assert.equal(invalidated, 1)
    for (const bad of [null, { ...good, used: -1 }, { ...good, used: 1.5 }, { ...good, plan: 'ouro' }, { ...good, method: 'automatico' }, { ...good, source: ' ' }, { ...good, renews_on: '2027-02-31' }, { ...good, observed_at: 'x' }]) assert.equal(await post(bad), 400, JSON.stringify(bad))
    agent = 'gemini'
    assert.equal(await post(good), 403)
    agent = null
    assert.equal(await post(good), 401)
    assert.equal(saved.length, 1)
  })
}
main().catch((e) => {
  console.error(e)
  process.exit(1)
})
