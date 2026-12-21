function required(name: string): string {
  const v = process.env[name]
  if (!v) throw new Error(`Falta a variável de ambiente ${name}`)
  return v
}

function flag(name: string, fallback = false): boolean {
  const v = process.env[name]
  if (v === undefined || v === '') return fallback
  return v === 'true' || v === '1'
}

export const env = {
  supabaseUrl: () => required('NEXT_PUBLIC_SUPABASE_URL'),
  supabaseServiceKey: () => required('SUPABASE_SERVICE_ROLE_KEY'),
  anthropicKey: () => required('ANTHROPIC_API_KEY'),
  /** Chave do nível grátis do Gemini. Só na Vercel; vazia = funcionalidade desligada. */
  geminiKey: () => process.env.GEMINI_API_KEY?.trim() || '',
  claudeModel: () => process.env.CLAUDE_MODEL || 'claude-sonnet-5-5',
  researchWebSearch: () => flag('RESEARCH_WEB_SEARCH', true),
  autoApproveNiches: () => flag('AUTO_APPROVE_NICHES'),
  autoPublish: () => flag('AUTO_PUBLISH'),
  productsPerRun: () => Math.max(1, Math.min(5, Number(process.env.PRODUCTS_PER_RUN || 1))),
  cronSecret: () => process.env.CRON_SECRET || '',
  adminPassword: () => process.env.ADMIN_PASSWORD || '',
  storeName: () => process.env.STORE_NAME || 'Motor Digital',
  siteUrl: () => {
    const explicit = process.env.NEXT_PUBLIC_SITE_URL
    if (explicit) return explicit.replace(/\/$/, '')
    const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL
    if (vercel) return `https://${vercel}`
    return 'http://localhost:3000'
  },
  stripeSecret: () => required('STRIPE_SECRET_KEY'),
  stripeWebhookSecret: () => required('STRIPE_WEBHOOK_SECRET'),
  etsyApiKey: () => required('ETSY_API_KEY'),
  etsySharedSecret: () => process.env.ETSY_SHARED_SECRET || '',
  etsyTaxonomyId: () => (process.env.ETSY_TAXONOMY_ID ? Number(process.env.ETSY_TAXONOMY_ID) : null),
  supabaseAnonKey: () => required('NEXT_PUBLIC_SUPABASE_ANON_KEY'),
  /** Único email com acesso ao painel. */
  adminEmail: () => required('ADMIN_EMAIL').trim().toLowerCase(),
}
