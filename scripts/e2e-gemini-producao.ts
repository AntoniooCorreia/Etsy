/**
 * Teste PONTA A PONTA de "Gemini assume produção": o servidor Next verdadeiro, Postgres local, storage numa pasta, Gemini e Etsy simulados.
 * Corre-se com scripts/e2e-gemini-producao.sh (precisa de build feito, Postgres local e Chromium).
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import ExcelJS from 'exceljs'
import { PDFDocument } from 'pdf-lib'
import { pngSize } from '../lib/produto-imagens'
import { pdfTask, xlsxTask } from './sample-gemini'

const OUT = process.env.E2E_OUT!
const SITE = 'http://127.0.0.1:3111'
const ok = (name: string, value: unknown = true) => {
  assert.ok(value, name)
  console.log('ok', name)
}
const api = async (p: string, token: string | null, body?: unknown) => {
  const r = await fetch(`${SITE}/api/sala/gemini/${p}`, { method: body ? 'POST' : 'GET', headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
  return { status: r.status, json: (await r.json()) as Record<string, any> }
}
const { TEAM_TOKEN_MUSE: MUSE, TEAM_TOKEN_CLAUDE: CLAUDE, TEAM_TOKEN_GEMINI: GEMINI } = process.env as Record<string, string>
const net = () => (fs.existsSync(`${OUT}/rede.jsonl`) ? fs.readFileSync(`${OUT}/rede.jsonl`, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [])
const sql = (q: string) => execFileSync('psql', ['-qAt', '-d', process.env.E2E_DB!, '-c', q]).toString().trim()
async function until(id: string, states: string[]) {
  for (let i = 0; i < 90; i++) {
    const { json } = await api(`tarefas/${id}`, MUSE)
    if (states.includes(json.tarefa.state)) return json
    await new Promise((r) => setTimeout(r, 1000))
  }
  throw new Error(`a tarefa não chegou a ${states}`)
}

async function main() {
  // 1. autorização
  for (const [who, token, want] of [['sem token', null, 401], ['token errado', 'x'.repeat(40), 401], ['Claude', CLAUDE, 403], ['Gemini', GEMINI, 403]] as const) {
    assert.equal((await api('producao', token, { ativo: true })).status, want, who)
    if (who !== 'Claude') assert.equal((await api('tarefas', token, pdfTask)).status, want, who)
    assert.equal((await api('tarefas/6f1c1c55-8f3e-4a4e-9a0d-0c3a0e1d2b10', token, { acao: 'aprovar', registo: 'inventado' })).status, want, who)
  }
  assert.equal((await fetch(`${SITE}/api/cron/gemini`)).status, 401)
  assert.equal((await fetch(`${SITE}/api/admin/gemini/ficheiro?c=x`)).status, 401)
  assert.equal((await fetch(`${SITE}/admin/office/gemini`, { redirect: 'manual' })).status, 307)
  ok('sem token, token errado, Claude, Gemini e visitante: ninguém liga nem decide, e só o Claude pode meter tarefas')

  // 2. fila com o modo desligado
  assert.equal((await api('producao', MUSE)).json.estado, 'desligado')
  const added = await api('tarefas', MUSE, pdfTask)
  assert.equal(added.status, 201)
  assert.equal((await api('tarefas', MUSE, pdfTask)).json.repetida, true)
  await new Promise((r) => setTimeout(r, 1500))
  ok('desligado: a tarefa aprovada espera na fila, uma só vez, sem chamadas', net().length === 0 && added.json.estado === 'queued')

  // 3. ligar → fila → conteúdo → ficheiros → storage → à espera do Muse
  assert.equal((await api('producao', MUSE, { ativo: true, nota: 'Claude sem uso' })).json.actor, 'muse')
  const pdf = await until(added.json.id, ['needs_review', 'failed'])
  assert.equal(pdf.tarefa.state, 'needs_review', pdf.tarefa.reason)
  const x = await api('tarefas', MUSE, xlsxTask)
  const xls = await until(x.json.id, ['needs_review', 'failed'])
  assert.equal(xls.tarefa.state, 'needs_review', xls.tarefa.reason)
  ok('dois produtos (PDF e XLSX) prontos para rever, uma chamada cada', net().filter((n) => n.api === 'gemini').length === 2)

  const report: string[] = []
  for (const task of [pdf, xls]) {
    for (const f of task.resultados[0].files) {
      const bytes = fs.readFileSync(path.join(OUT, 'storage/shop-files', f.caminho))
      assert.equal(bytes.length, f.bytes)
      let info: string
      if (f.papel === 'imagem') {
        const s = pngSize(bytes)
        assert.deepEqual(s, { w: 2000, h: 1500 })
        info = `${s.w}×${s.h}`
      } else if (f.nome.endsWith('.pdf')) {
        const d = await PDFDocument.load(bytes)
        assert.equal(d.getPageCount(), 8)
        const text = execFileSync('pdftotext', ['-layout', path.join(OUT, 'storage/shop-files', f.caminho), '-']).toString()
        for (const want of ['Moving Timeline', 'Room by Room Packing List', 'Box Inventory', 'Change of Address', 'Important Contacts', 'Notes']) assert.ok(text.includes(want), want)
        info = `${d.getPageCount()} páginas, ${Math.round(d.getPage(0).getWidth())}×${Math.round(d.getPage(0).getHeight())} pt, texto conferido`
      } else {
        const wb = new ExcelJS.Workbook()
        await wb.xlsx.load(bytes as unknown as ArrayBuffer)
        // o LibreOffice recalcula tudo: nenhuma fórmula pode dar erro
        execFileSync('soffice', ['--headless', '--convert-to', 'xlsx:Calc MS Excel 2007 XML', '--outdir', `${OUT}/recalculado`, path.join(OUT, 'storage/shop-files', f.caminho)], { stdio: 'pipe' })
        const re = new ExcelJS.Workbook()
        await re.xlsx.readFile(`${OUT}/recalculado/${f.nome}`)
        let formulas = 0
        re.eachSheet((w) => w.eachRow((r) => r.eachCell((c) => {
          if (c.formula) formulas++
          const v = (c.value as { result?: { error?: string } } | null)?.result
          assert.ok(!(v && typeof v === 'object' && 'error' in v), `${w.name}!${c.address}: ${JSON.stringify(v)}`)
        })))
        info = `folhas ${wb.worksheets.map((w) => w.name).join(', ')}; ${formulas} fórmulas recalculadas no LibreOffice sem erros`
      }
      report.push(`${f.caminho} | ${f.tipo} | ${bytes.length} bytes | ${info}`)
    }
  }
  fs.writeFileSync(`${OUT}/ficheiros.txt`, `${report.join('\n')}\n`)
  ok(`${report.length} ficheiros no storage de teste abrem e conferem (ficheiros.txt)`)

  const msgs = JSON.parse(sql(`select json_agg(m order by created_at) from (select author, kind, trigger, body, created_at from shop.team_messages) m`)) as { author: string; trigger: string; kind: string; body: string }[]
  fs.writeFileSync(`${OUT}/sala.txt`, `${msgs.map((m) => `${m.author} · ${m.kind} · ${m.trigger}\n${m.body}`).join('\n\n')}\n`)
  ok('Sala: início e fim de cada tarefa, como gemini, automáticas', msgs.length === 4 && msgs.every((m) => m.author === 'gemini' && m.trigger === 'automatico' && m.kind === 'reporte'))
  ok('à espera do Muse: nenhum anúncio criado e nada enviado ao Etsy', sql('select count(*) from shop.listings') === '0' && !net().some((n) => n.api === 'etsy'))

  // 4. teto de tarefas atingido
  const { produto: _p, ...textTask } = pdfTask
  const third = await api('tarefas', CLAUDE, { ...textTask, id_tarefa: 'teste-terceira', tipo: 'texto', titulo: 'Terceira tarefa' })
  await new Promise((r) => setTimeout(r, 2500))
  const capped = (await api('producao', MUSE)).json
  ok('teto: a 3.ª tarefa fica na fila e o estado diz porquê', capped.estado === 'teto_atingido' && capped.hoje === 2 && (await api(`tarefas/${third.json.id}`, MUSE)).json.tarefa.state === 'queued')

  const mode = sql('select count(*) from shop.gemini_mode')
  for (const [p, body] of [['producao', { ativo: true }], ['producao', { ativo: false }], ['producao', { teto_dia: 12, teto_tarefas: 8 }], ...['aprovar', 'rejeitar', 'refazer', 'ficheiros'].flatMap((acao) => [added.json.id, third.json.id].map((id) => [`tarefas/${id}`, { acao, registo: 'inventado', nota: 'x' }]))] as [string, unknown][])
    assert.equal((await api(p, CLAUDE, body)).status, 403, `${p} ${JSON.stringify(body)}`)
  ok('Claude: mete a tarefa em seu nome, mas não liga, não desliga, não muda o teto e não decide nada (403)', third.status === 201 && sql(`select added_by from shop.gemini_tasks where key = 'teste-terceira'`) === 'claude' && sql('select count(*) from shop.gemini_mode') === mode && sql('select count(*) from shop.gemini_outputs where decision is not null') === '0')

  // 5. falha da Google: uma chamada, código da lista fixa, para tudo
  fs.writeFileSync(`${OUT}/gemini-falha`, '')
  await api('producao', MUSE, { teto_dia: 10, teto_tarefas: 8 })
  const failed = await until(third.json.id, ['failed'])
  ok(`falha 503: uma chamada, motivo «${failed.chamadas[0].error_code}», sem repetição`, failed.chamadas.length === 1 && !JSON.stringify(failed).includes('texto da Google') && (await api('producao', MUSE)).json.estado === 'erro')

  // 6. o Office, com a sessão do António
  const { chromium } = createRequire(import.meta.url)('playwright')
  const browser = await chromium.launch()
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 })
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const exp = Math.floor(Date.now() / 1000) + 3600
  const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'e2e', email: process.env.ADMIN_EMAIL, exp, aud: 'authenticated', role: 'authenticated' })}.e2e-assinatura`
  await ctx.addCookies([{ name: 'sb-127-auth-token', value: `base64-${b64({ access_token: token, refresh_token: 'x', token_type: 'bearer', expires_in: 3600, expires_at: exp, user: { id: 'e2e' } })}`, url: SITE }])
  const page = await ctx.newPage()
  const errors: string[] = []
  page.on('pageerror', (e: Error) => errors.push(e.message))
  const shot = (name: string, fullPage = true) => page.screenshot({ path: `${OUT}/${name}.png`, fullPage })
  await page.goto(`${SITE}/admin/office/gemini?t=${added.json.id}`, { waitUntil: 'networkidle' })
  const broken = await page.$$eval('.gem-imgs img', (l: HTMLImageElement[]) => l.filter((i) => !i.complete || i.naturalWidth !== 2000).length)
  ok('Office: rascunho com as 6 imagens, textos e decisão', (await page.locator('.gem-imgs img').count()) === 6 && broken === 0)
  await shot('office-gemini-rever')
  await page.goto(`${SITE}/admin/office/gemini?t=${third.json.id}`, { waitUntil: 'networkidle' })
  ok('Office: diz que foi o Claude a meter a tarefa', (await page.getByText('metida por Claude').count()) === 1)
  await page.goto(`${SITE}/admin/office`, { waitUntil: 'networkidle' })
  await page.locator('.gem-switch').scrollIntoViewIfNeeded()
  ok('Office: cartão com o interruptor', (await page.locator('.gem-switch').count()) === 1)
  await page.locator('.team-side').screenshot({ path: `${OUT}/office-cartao.png` })
  await page.goto(`${SITE}/admin/custos`, { waitUntil: 'networkidle' })
  ok('Custos: registo de chamadas', (await page.getByText('Chamadas ao Gemini (nível grátis)').count()) === 1)

  // 7. o ok do Muse, registado: cria o anúncio "ready"; o rascunho do Etsy só porque foi pedido
  assert.equal((await api(`tarefas/${added.json.id}`, MUSE, { acao: 'aprovar' })).status, 400)
  const approved = await api(`tarefas/${added.json.id}`, MUSE, { acao: 'aprovar', registo: 'TESTE: diário do Muse, 22 Dez, ok final', rascunho_etsy: true })
  assert.equal(approved.status, 200, JSON.stringify(approved.json))
  for (let i = 0; i < 40 && sql('select status from shop.listings') !== 'draft'; i++) await new Promise((r) => setTimeout(r, 500))
  const listing = JSON.parse(sql('select row_to_json(l) from shop.listings l'))
  const etsy = net().filter((n) => n.api === 'etsy')
  fs.writeFileSync(`${OUT}/etsy-simulado.jsonl`, `${etsy.map((e) => JSON.stringify(e)).join('\n')}\n`)
  ok('aprovado: anúncio com preço e slug do Muse, enviado como rascunho', listing.status === 'draft' && listing.price === pdfTask.produto!.preco_eur && listing.slug === pdfTask.produto!.slug)
  ok('Etsy simulado: 1 rascunho, 2 PDFs, 6 imagens, nenhuma publicação', etsy.filter((e) => /files$/.test(e.pedido) && e.ficheiros).length === 2 && etsy.filter((e) => /images$/.test(e.pedido) && e.ficheiros).length === 6 && !etsy.some((e) => /^(PATCH|PUT)/.test(e.pedido) || e.campos?.state))

  // 8. pela página: refazer, rejeitar e desligar
  await page.goto(`${SITE}/admin/office/gemini?t=${x.json.id}`, { waitUntil: 'networkidle' })
  await page.fill('.gem-decide input[placeholder="Porquê (opcional)"]', 'Não serve para esta semana')
  await page.getByRole('button', { name: 'Rejeitar' }).click()
  await page.getByText('Rejeitado.', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Desligar' }).click()
  await page.getByText('Modo desligado.').waitFor()
  const off = (await api('producao', MUSE)).json
  ok('Office: rejeitar e desligar ficam em nome do António', off.active === false && off.actor === 'antonio' && sql(`select decided_by from shop.gemini_outputs where decision = 'rejeitar'`) === 'antonio')
  await page.goto(`${SITE}/admin/office/gemini?nova=1`, { waitUntil: 'networkidle' })
  await page.fill('[name=id_tarefa]', 'pagina-texto')
  for (const [k, v] of Object.entries({ registo: 'diário 22 Dez', titulo: 'Metida pela página', objetivo: 'Testar o formulário', entregavel: 'Um texto', formato: 'Português', criterios: 'um\ndois', repo: 'lib/format.ts' })) await page.fill(`.gem-new [name=${k}]`, v)
  await page.getByRole('button', { name: 'Meter na fila' }).click()
  await page.getByText('Tarefa inválida').waitFor()
  ok('Office: um erro no formulário não apaga o que se escreveu', (await page.inputValue('.gem-new [name=objetivo]')) === 'Testar o formulário')
  await page.fill('.gem-new [name=criterios]', 'primeiro\nsegundo')
  await page.getByRole('button', { name: 'Meter na fila' }).click()
  await page.getByText('Tarefa na fila.').waitFor()
  ok('Office: tarefa nova com um ficheiro do repositório como contexto', sql(`select context -> 0 ->> 'nome' from shop.gemini_tasks where key = 'pagina-texto'`) === 'lib/format.ts')
  await shot('office-gemini-fila')
  await page.setViewportSize({ width: 390, height: 844 })
  for (const p of ['?nova=1', `?t=${added.json.id}`]) {
    await page.goto(`${SITE}/admin/office/gemini${p}`, { waitUntil: 'networkidle' })
    const wide = await page.evaluate(() => (document.documentElement.scrollWidth <= innerWidth + 1 ? [] : [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1 && !e.closest('.table-wrap')).slice(0, 8).map((e) => `${e.tagName}.${e.className}`)))
    assert.deepEqual(wide, [], p)
  }
  ok('telemóvel: a página não transborda')
  ok('sem erros de JavaScript na página', errors.length === 0)
  await browser.close()

  const sent = net()
  ok('nenhuma saída para a Internet fora das APIs simuladas', !sent.some((n) => n.api === 'RECUSADA'))
  ok('nenhum token ou chave nos pedidos ao Gemini', !sent.filter((n) => n.api === 'gemini').some((n) => [MUSE, CLAUDE, GEMINI, 'CHAVE-FALSA'].some((s) => JSON.stringify(n).includes(s))))
  console.log('PONTA A PONTA: TUDO PASSOU')
}
main().catch((e) => {
  console.error(e)
  process.exit(1)
})
