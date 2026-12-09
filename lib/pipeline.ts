import { db, startRun, FILES_BUCKET, type Niche, type Product } from './db'
import { env } from './env'
import { researchNiches, generateProductSpec } from './claude'
import { buildWorkbook, checkWorkbook } from './xlsx'
import type { ProductSpec } from './spec'

/** Pesquisa semanal: propõe nichos novos com base no mercado e nas vendas que já existem. */
export async function runResearch() {
  const run = await startRun('research')
  try {
    const { data: niches, error: e1 } = await db().from('niches').select('slug,name,status')
    if (e1) throw e1
    const { data: products, error: e2 } = await db().from('products').select('id,title').neq('status', 'failed')
    if (e2) throw e2
    const { data: orders, error: e3 } = await db().from('orders').select('product_id')
    if (e3) throw e3
    const counts = new Map<string, number>()
    for (const o of orders ?? []) counts.set(o.product_id, (counts.get(o.product_id) ?? 0) + 1)

    const ideas = await researchNiches({
      existingNiches: niches ?? [],
      productSales: (products ?? []).map((p) => ({ title: p.title, orders: counts.get(p.id) ?? 0 })),
    })
    const existing = new Set((niches ?? []).map((n) => n.slug))
    const fresh = ideas.filter((i) => !existing.has(i.slug))
    if (fresh.length) {
      const status = env.autoApproveNiches() ? 'active' : 'idea'
      const { error } = await db().from('niches').insert(fresh.map((i) => ({ ...i, status })))
      if (error) throw error
    }
    await run.ok({ proposed: fresh.map((f) => f.slug) })
    return fresh
  } catch (err) {
    await run.fail(err)
    throw err
  }
}

async function uniqueSlug(base: string) {
  const { data } = await db().from('products').select('slug').like('slug', `${base}%`)
  const taken = new Set((data ?? []).map((d) => d.slug))
  if (!taken.has(base)) return base
  for (let i = 2; i < 100; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`
  return `${base}-${Date.now()}`
}

/** Gera o .xlsx a partir da spec, valida-o e guarda-o no Storage. */
export async function buildAndStore(spec: ProductSpec, slug: string) {
  const buf = await buildWorkbook(spec, env.storeName())
  const problems = await checkWorkbook(buf, spec)
  if (problems.length) throw new Error('Ficheiro reprovado na validação: ' + problems.join('; '))
  const path = `products/${slug}/${slug}.xlsx`
  const { error } = await db().storage.from(FILES_BUCKET).upload(path, buf, {
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    upsert: true,
  })
  if (error) throw error
  return { path, bytes: buf.byteLength }
}

/** Escolhe o nicho ativo com menos produtos e fabrica um produto novo. */
export async function produceOne(nicheId?: string) {
  const run = await startRun('produce')
  let niche: Niche | null = null
  try {
    const { data: active, error } = await db().from('niches').select('*').eq('status', 'active')
    if (error) throw error
    if (!active?.length) {
      await run.ok({ skipped: 'sem nichos ativos — aprova nichos no /admin' })
      return null
    }
    const { data: prods } = await db().from('products').select('niche_id,slug').neq('status', 'failed')
    const perNiche = new Map<string, number>()
    for (const p of prods ?? []) if (p.niche_id) perNiche.set(p.niche_id, (perNiche.get(p.niche_id) ?? 0) + 1)
    niche = nicheId
      ? (active as Niche[]).find((n) => n.id === nicheId) ?? null
      : [...(active as Niche[])].sort((a, b) => (perNiche.get(a.id) ?? 0) - (perNiche.get(b.id) ?? 0))[0]
    if (!niche) throw new Error('Nicho não encontrado ou não está ativo')

    const spec = await generateProductSpec(niche, (prods ?? []).map((p) => p.slug))
    const slug = await uniqueSlug(spec.listing.slug)
    spec.listing.slug = slug
    const file = await buildAndStore(spec, slug)

    const publish = env.autoPublish()
    const { data: product, error: insErr } = await db()
      .from('products')
      .insert({
        niche_id: niche.id,
        slug,
        title: spec.listing.title,
        subtitle: spec.listing.subtitle,
        description: spec.listing.description,
        tags: spec.listing.tags,
        price_cents: Math.round(spec.listing.price_eur * 100),
        currency: 'eur',
        language: spec.listing.language,
        status: publish ? 'published' : 'review',
        published_at: publish ? new Date().toISOString() : null,
        spec,
        file_path: file.path,
        file_bytes: file.bytes,
      })
      .select('id,slug,status')
      .single()
    if (insErr) throw insErr
    await run.ok({ niche: niche.slug, product: product })
    return product
  } catch (err) {
    await run.fail(err, { niche: niche?.slug })
    throw err
  }
}

export async function runProduce() {
  const results = []
  for (let i = 0; i < env.productsPerRun(); i++) {
    const p = await produceOne()
    if (!p) break
    results.push(p)
  }
  return results
}

export async function setProductStatus(id: string, status: Product['status']) {
  const patch: Partial<Product> = { status }
  if (status === 'published') patch.published_at = new Date().toISOString()
  const { error } = await db().from('products').update(patch).eq('id', id)
  if (error) throw error
}
