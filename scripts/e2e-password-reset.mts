/** Corre-se com scripts/e2e-password-reset.sh. O Auth local exige 15 caracteres, para testar uma password recusada por ele (o painel exige 12). */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { createClient } from '@supabase/supabase-js'

const { chromium } = createRequire(import.meta.url)('playwright')
const SITE = 'http://127.0.0.1:3112'
const E = process.env as Record<string, string>
const ADMIN = E.ADMIN_EMAIL, OTHER = 'outra@example.com', CODE = E.ADMIN_PASSWORD
const OLD = 'password-antiga-123', NEW = 'password-nova-456789', OTHER_PW = 'password-da-outra-1'
const ok = (name: string, value: unknown = true) => { assert.ok(value, name); console.log('ok', name) }
const sql = (q: string) => execFileSync('psql', ['-qAt', '-v', 'ON_ERROR_STOP=1', '-c', q], { stdio: ['pipe', 'pipe', 'pipe'] }).toString().trim()
const client = (key = E.NEXT_PUBLIC_SUPABASE_ANON_KEY) => createClient(E.NEXT_PUBLIC_SUPABASE_URL, key, { auth: { persistSession: false, autoRefreshToken: false } })
const canLogin = async (email: string, password: string) => !(await client().auth.signInWithPassword({ email, password })).error
const hash = (email: string) => sql(`select encrypted_password from auth.users where email = '${email}'`)
const open = (ttl = '1 hour') => sql(`select shop.password_reset_open('${ADMIN}', interval '${ttl}', 'teste')`)
const events = (id: string) => sql(`select string_agg(event, ',' order by id) from shop.password_reset_events where reset_id = '${id}'`)
const team = async (token: string) => (await fetch(`${SITE}/api/sala/mensagens`, { headers: { authorization: `Bearer ${token}` } })).status

const service = client(E.SUPABASE_SERVICE_ROLE_KEY)
for (const [email, password] of [[ADMIN, OLD], [OTHER, OTHER_PW]]) assert.ifError((await service.auth.admin.createUser({ email, password, email_confirm: true })).error)

const browser = await chromium.launch()
const visit = async (ip: string) => (await browser.newContext({ extraHTTPHeaders: { 'x-real-ip': ip }, viewport: { width: 1100, height: 800 }, deviceScaleFactor: 2 })).newPage()
type Fields = { email?: string; code?: string; password?: string; confirm?: string }
const submit = async (page: any, f: Fields = {}) => {
  await page.goto(`${SITE}/login?modo=repor`)
  await page.fill('[name=email]', f.email ?? ADMIN)
  await page.fill('[name=code]', f.code ?? CODE)
  await page.fill('[name=password]', f.password ?? NEW)
  await page.fill('[name=confirm]', f.confirm ?? f.password ?? NEW)
  await page.click('button.primary')
  await page.waitForSelector('.alert')
  return { url: page.url() as string, text: (await page.textContent('.alert')) as string }
}
const login = async (page: any, password: string) => {
  await page.goto(`${SITE}/login`)
  await page.fill('[name=email]', ADMIN)
  await page.fill('[name=password]', password)
  await page.click('button.primary')
  await page.waitForURL((u: URL) => u.pathname.startsWith('/admin') || u.searchParams.has('erro'))
  return new URL(page.url()).pathname.startsWith('/admin')
}

try {
  // sessões e tokens que já existiam
  const mine = await visit('10.0.0.1')
  ok('antes: a password antiga entra no painel', await login(mine, OLD))
  const otherClient = client()
  const other = (await otherClient.auth.signInWithPassword({ email: OTHER, password: OTHER_PW })).data.session!
  const otherHash = hash(OTHER), users = sql('select count(*) from auth.users')
  const tokens = [E.TEAM_TOKEN_MUSE, E.TEAM_TOKEN_CLAUDE, E.TEAM_TOKEN_GEMINI]
  ok('antes: os três tokens da equipa funcionam', (await Promise.all(tokens.map(team))).every((s) => s === 200))
  ok('um token errado não entra', (await team('x'.repeat(40))) === 401)

  const page = await visit('10.0.0.2')
  const denied = await submit(page)
  ok('sem pedido aberto, o código certo não faz nada', denied.text.startsWith('Não foi possível') && (await canLogin(ADMIN, OLD)))

  let id = open()
  const wrongCode = await submit(page, { code: 'errado' })
  const wrongEmail = await submit(page, { email: OTHER })
  ok('código errado, email errado e sem pedido dão a mesma mensagem', wrongCode.text === denied.text && wrongEmail.text === denied.text)
  ok('passwords diferentes não gastam tentativas', (await submit(page, { confirm: 'outra-coisa-diferente' })).text.includes('não coincidem') && sql(`select attempts from shop.password_resets where id = '${id}'`) === '2')
  ok('password recusada pelo Auth: nada muda e o pedido continua aberto', (await submit(page, { password: 'doze-letras1' })).text.includes('recusada') && (await canLogin(ADMIN, OLD)) && sql(`select used_at is null from shop.password_resets where id = '${id}'`) === 't')
  await submit(page, { code: 'errado' }); await submit(page, { code: 'errado' })
  ok('à 6.ª tentativa do mesmo IP nem o código certo passa', (await submit(page)).text === denied.text && (await canLogin(ADMIN, OLD)) && events(id).endsWith('bloqueado'))

  sql(`update shop.password_resets set attempts = 20 where id = '${id}'`)
  ok('com 20 tentativas no total fica bloqueado para qualquer IP', (await submit(await visit('10.0.0.3'))).text === denied.text && (await canLogin(ADMIN, OLD)))

  id = open()
  sql(`update shop.password_resets set opened_at = now() - interval '2 hours', expires_at = now() - interval '1 second' where id = '${id}'`)
  ok('pedido fora de prazo não serve', (await submit(await visit('10.0.0.4'))).text === denied.text && (await canLogin(ADMIN, OLD)))

  const older = open()
  id = open()
  ok('abrir um pedido novo fecha o anterior', sql(`select expires_at <= now() from shop.password_resets where id = '${older}'`) === 't')

  const create = await visit('10.0.0.5')
  await create.goto(`${SITE}/login?modo=criar`)
  for (const [n, v] of [['email', ADMIN], ['password', NEW], ['confirm', NEW], ['code', 'errado']]) await create.fill(`[name=${n}]`, v)
  await create.click('button.primary'); await create.waitForSelector('.alert')
  ok('"criar conta" já não serve para adivinhar o código', (await create.textContent('.alert')).includes('já foi feito'))

  // dois envios certos ao mesmo tempo: só um passa
  const p1 = await visit('10.0.0.6'), p2 = await visit('10.0.0.7')
  await p1.goto(`${SITE}/login?modo=repor`); await p1.screenshot({ path: `${E.E2E_OUT}/repor.png` })
  const NEW2 = `${NEW}-b`
  const both = await Promise.all([submit(p1, { password: NEW }), submit(p2, { password: NEW2 })])
  const wins = both.map((r) => r.url.includes('ok=password'))
  ok('dois envios ao mesmo tempo: só um muda a password', wins.filter(Boolean).length === 1)
  const [winner, loser] = wins[0] ? [NEW, NEW2] : [NEW2, NEW]
  await (wins[0] ? p1 : p2).screenshot({ path: `${E.E2E_OUT}/mudada.png` })
  ok('o registo tem código aceite e concluído uma vez', (events(id).match(/codigo_aceite/g) ?? []).length === 1 && events(id).endsWith('concluido'))

  ok('a password antiga já não entra', !(await canLogin(ADMIN, OLD)) && !(await login(await visit('10.0.0.8'), OLD)))
  ok('a password do envio que perdeu não entra', !(await canLogin(ADMIN, loser)))
  ok('a password nova entra no painel', await login(await visit('10.0.0.9'), winner))
  ok('o mesmo código não volta a servir', (await submit(await visit('10.0.0.10'), { password: 'terceira-password-1' })).text === denied.text && (await canLogin(ADMIN, winner)))

  await mine.goto(`${SITE}/admin`)
  ok('a sessão antiga do próprio administrador terminou', mine.url().includes('/login'))
  ok('a sessão da outra conta continua', !(await client().auth.getUser(other.access_token)).error && !(await otherClient.auth.refreshSession({ refresh_token: other.refresh_token })).error)
  ok('a password da outra conta e o número de contas não mudaram', hash(OTHER) === otherHash && sql('select count(*) from auth.users') === users)
  ok('os três tokens da equipa continuam a funcionar', (await Promise.all(tokens.map(team))).every((s) => s === 200))

  for (const [name, key] of [['anon', E.NEXT_PUBLIC_SUPABASE_ANON_KEY], ['o servidor', E.SUPABASE_SERVICE_ROLE_KEY]]) {
    const c = client(key).schema('shop')
    ok(`${name} não consegue abrir pedidos nem ler ou mudar as tabelas`, (await c.rpc('password_reset_open', { p_email: ADMIN, p_ttl: '1 hour', p_note: 'abuso' })).error
      && (await c.from('password_resets').select()).error && (await c.from('password_reset_events').delete().gt('id', 0)).error)
  }
  ok('anon não consegue tentar', (await client().schema('shop').rpc('password_reset_attempt', { p_ip_hash: '0'.repeat(16) })).error)

  const audit = sql('select json_agg(r) from shop.password_resets r') + sql('select json_agg(e) from shop.password_reset_events e')
  const logs = ['next.log', 'auth.log', 'rest.log'].map((f) => fs.readFileSync(`${E.E2E_OUT}/${f}`, 'utf8')).join('')
  ok('nem o registo nem os logs têm passwords ou o código', [CODE, OLD, NEW, OTHER_PW, 'doze-letras1'].every((s) => !audit.includes(s) && !logs.includes(s)))
  ok('o registo não tem emails nem IPs', !audit.includes('@') && !audit.includes('10.0.0.'))
} finally {
  await browser.close()
}
console.log('tudo certo')
