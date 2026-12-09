# Motor Digital

Motor que pesquisa nichos, fabrica templates de Excel/Google Sheets com a Claude API, valida os ficheiros e vende-os numa loja própria (Stripe). Opcionalmente cria **rascunhos** no Etsy.

## Como funciona

```
Cron semanal  /api/cron/research → Claude (+ pesquisa web) propõe nichos → shop.niches
Cron diário   /api/cron/produce  → escolhe nicho ativo com menos produtos
                                 → Claude gera a spec (JSON validado com zod + regras próprias)
                                 → o código gera o .xlsx (exceljs): fórmulas, dropdowns, dashboard
                                 → reabre e valida o ficheiro → Supabase Storage
                                 → produto em "review" (ou "published" se AUTO_PUBLISH=true)
Loja          /            → produtos publicados
              /p/[slug]    → página com pré-visualizações reais do ficheiro + checkout Stripe
              /obrigado    → link de download (assinado, máx. 10 downloads)
Admin         /admin       → aprovar nichos, fabricar, publicar, arquivar, rascunho Etsy
```

A IA nunca escreve fórmulas do dashboard: só descreve colunas e métricas. As fórmulas por linha usam `[Header]` e passam por uma lista de funções permitidas, por isso o ficheiro sai sem `#REF!`.

## Stack

Next.js 16 (App Router) · Supabase (schema `shop` no projeto *trading-journal*) · Claude API · exceljs · Stripe Checkout · Vercel Cron.

## Configuração

1. **Supabase → Settings → API → Exposed schemas**: adiciona `shop`.
2. **Variáveis na Vercel** (ver `.env.example`): `SUPABASE_SERVICE_ROLE_KEY`, `ANTHROPIC_API_KEY`, `ADMIN_PASSWORD`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`.
3. **Stripe → Webhooks**: endpoint `https://<domínio>/api/stripe/webhook`, eventos `checkout.session.completed` e `checkout.session.async_payment_succeeded`.
4. Abre `/admin` (utilizador `admin`, senha `ADMIN_PASSWORD`) → "Pesquisar nichos agora" → ativa um nicho → "Fabricar".

### Etsy (opcional)

Cria uma app em developers.etsy.com com o callback `https://<domínio>/api/etsy/callback`, define `ETSY_API_KEY`, `ETSY_SHARED_SECRET` e `ETSY_TAXONOMY_ID` (categoria de templates digitais) e carrega em "Ligar Etsy" no admin. O motor só cria rascunhos: publicas tu no Etsy, porque as regras do Etsy proíbem anúncios criados por bots sem envolvimento humano.

## Testes locais

```bash
npm install
npm run test:xlsx      # gera /tmp/sample.xlsx a partir de scripts/sample-spec.ts e valida
npm run build
```
