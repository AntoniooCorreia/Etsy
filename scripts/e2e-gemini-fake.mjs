// Supabase falso para o teste ponta a ponta: REST e RPC vão a um Postgres LOCAL como service_role (com as permissões verdadeiras);
// o storage é uma pasta; o login aceita só a sessão de teste. Uso: scripts/e2e-gemini-producao.sh
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const { E2E_DB: DB, E2E_OUT: OUT, ADMIN_EMAIL } = process.env
const lit = (v) => (v === null || v === undefined ? 'null' : `'${String(v).replaceAll("'", "''")}'`)
const id = (s) => { if (!/^[a-z_0-9]+$/.test(s)) throw new Error(`nome inválido ${s}`); return `"${s}"` }
const sql = (q) => execFileSync('psql', ['-qAt', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose', '-d', DB], { input: `set role service_role; set search_path = shop;\n${q}`, stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 1e9 }).toString().trim()
const OPS = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' }

function where(u) {
  const out = []
  for (const [k, v] of u.searchParams) {
    if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(k)) continue
    let m, not = ''
    let s = v
    if (s.startsWith('not.')) { not = 'not '; s = s.slice(4) }
    if ((m = /^(eq|neq|gt|gte|lt|lte)\.(.*)$/s.exec(s))) out.push(`${not}${id(k)} ${OPS[m[1]]} ${lit(m[2])}`)
    else if ((m = /^is\.(null|true|false)$/.exec(s))) out.push(`${not}(${id(k)} is ${m[1]})`)
    else if ((m = /^in\.\((.*)\)$/s.exec(s))) out.push(`${not}${id(k)} in (${m[1].split(',').map((x) => lit(x.replace(/^"|"$/g, ''))).join(',') || 'null'})`)
    else if ((m = /^cs\.(.*)$/s.exec(s))) out.push(`${not}${id(k)} @> ${lit(m[1])}`)
    else throw new Error(`filtro não suportado ${k}=${v}`)
  }
  return out.length ? ` where ${out.join(' and ')}` : ''
}
const columns = (table) => JSON.parse(sql(`select json_object_agg(column_name, udt_name) from information_schema.columns where table_schema = 'shop' and table_name = ${lit(table)}`))
const value = (v, type) => (v === null || v === undefined ? 'null' : type.startsWith('json') ? `${lit(JSON.stringify(v))}::jsonb` : Array.isArray(v) ? `array[${v.map(lit).join(',')}]::${type.slice(1)}[]` : lit(typeof v === 'object' ? JSON.stringify(v) : v))

http.createServer((req, res) => {
  const chunks = []
  req.on('data', (d) => chunks.push(d)).on('end', () => {
    const raw = Buffer.concat(chunks)
    const u = new URL(req.url, 'http://x')
    const send = (code, body, h = {}) => { res.writeHead(code, { 'content-type': 'application/json', ...h }); res.end(req.method === 'HEAD' ? undefined : body) }
    try {
      if (u.pathname === '/auth/v1/user') {
        const ok = req.headers.authorization?.includes('.e2e-assinatura')
        return ok ? send(200, JSON.stringify({ id: 'e2e', aud: 'authenticated', email: ADMIN_EMAIL })) : send(401, '{"message":"no"}')
      }
      if (u.pathname.startsWith('/storage/v1/object/')) {
        const p = decodeURIComponent(u.pathname.replace('/storage/v1/object/', ''))
        if (p.startsWith('sign/')) return send(200, JSON.stringify(JSON.parse(raw).paths.map((x) => ({ path: x, signedURL: `/object/sign/${x}?token=teste`, error: null }))))
        const file = path.join(OUT, 'storage', path.normalize(p))
        if (req.method === 'GET') return fs.existsSync(file) ? send(200, fs.readFileSync(file), { 'content-type': JSON.parse(fs.readFileSync(`${file}.tipo`)) }) : send(400, '{"statusCode":"404","message":"not found"}')
        fs.mkdirSync(path.dirname(file), { recursive: true })
        fs.writeFileSync(file, raw)
        fs.writeFileSync(`${file}.tipo`, JSON.stringify(req.headers['content-type'] ?? ''))
        return send(200, JSON.stringify({ Key: p, Id: 'x' }))
      }
      const name = u.pathname.replace('/rest/v1/', '')
      if (name.startsWith('rpc/')) {
        const args = Object.entries(JSON.parse(raw.length ? raw : '{}'))
        const fn = name.slice(4)
        const types = Object.fromEntries(JSON.parse(sql(`select coalesce(json_agg(json_build_array(n, format_type(t, null))), '[]') from pg_proc p, unnest(p.proargnames, p.proargtypes::oid[]) a(n, t) where pronamespace = 'shop'::regnamespace and proname = ${lit(fn)}`)))
        const r = sql(`select to_json(shop.${id(fn)}(${args.map(([k, v]) => `${id(k)} => ${types[k] === 'jsonb' && v !== null ? lit(JSON.stringify(v)) : lit(v)}::${types[k]}`).join(', ')}))`)
        return send(200, r || 'null')
      }
      const table = id(name)
      const cols = columns(name)
      const one = (req.headers.accept ?? '').includes('vnd.pgrst.object')
      let rows
      if (req.method === 'GET' || req.method === 'HEAD') {
        const sel = (u.searchParams.get('select') ?? '*').split(',').map((c) => (c === '*' ? '*' : id(c))).join(',')
        const order = u.searchParams.get('order')
        const w = where(u)
        const tail = `${order ? ` order by ${order.split(',').map((o) => { const [c, d] = o.split('.'); return `${id(c)} ${d === 'desc' ? 'desc' : 'asc'}` }).join(',')}` : ''}${u.searchParams.get('limit') ? ` limit ${+u.searchParams.get('limit')}` : ''}${u.searchParams.get('offset') ? ` offset ${+u.searchParams.get('offset')}` : ''}`
        rows = JSON.parse(sql(`select coalesce(json_agg(x), '[]') from (select ${sel} from ${table}${w}${tail}) x`))
        const total = /count=/.test(req.headers.prefer ?? '') ? sql(`select count(*) from ${table}${w}`) : '*'
        res.setHeader('content-range', `0-${Math.max(0, rows.length - 1)}/${total}`)
      } else if (req.method === 'POST') {
        const list = [JSON.parse(raw)].flat()
        const conflict = u.searchParams.get('on_conflict') ?? (name === 'settings' ? 'key' : name === 'team_presence' ? 'agent' : null)
        rows = list.flatMap((r) => {
          const k = Object.keys(r)
          const up = /resolution=merge/.test(req.headers.prefer ?? '') ? ` on conflict (${conflict.split(',').map(id)}) do update set ${k.map((c) => `${id(c)} = excluded.${id(c)}`)}` : ''
          return JSON.parse(sql(`with x as (insert into ${table} (${k.map(id)}) values (${k.map((c) => value(r[c], cols[c]))})${up} returning *) select json_agg(x) from x`))
        })
      } else if (req.method === 'PATCH') {
        const r = JSON.parse(raw)
        rows = JSON.parse(sql(`with x as (update ${table} set ${Object.keys(r).map((c) => `${id(c)} = ${value(r[c], cols[c])}`)}${where(u)} returning *) select coalesce(json_agg(x), '[]') from x`))
      } else throw new Error(`método ${req.method}`)
      if (!one) return send(req.method === 'POST' ? 201 : 200, JSON.stringify(rows))
      return rows.length === 1 ? send(200, JSON.stringify(rows[0])) : send(406, JSON.stringify({ code: 'PGRST116', details: `The result contains ${rows.length} rows`, message: 'single' }))
    } catch (e) {
      const text = String(e.stderr ?? e.message)
      const m = /ERROR:\s+(\w{5}): (.*)/.exec(text)
      if (!m) console.error(req.method, req.url, text.slice(0, 500))
      send(m?.[1] === '23505' ? 409 : 400, JSON.stringify({ code: m?.[1] ?? 'XX000', message: m?.[2] ?? text.slice(0, 200) }))
    }
  })
}).listen(4999, '127.0.0.1')
