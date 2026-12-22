#!/usr/bin/env bash
# Teste ponta a ponta de "Gemini assume produção". Só usa serviços locais e chaves falsas; nada sai para a Internet.
# Antes: npm run build; um Postgres local onde o utilizador atual possa criar roles; Chromium do Playwright; poppler; LibreOffice.
# Uso: createdb gemprod && E2E_DB=gemprod scripts/e2e-gemini-producao.sh [pasta para as provas]
set -euo pipefail
cd "$(dirname "$0")/.."
export E2E_DB="${E2E_DB:-gemprod}" E2E_OUT="$(realpath -m "${1:-/tmp/e2e-gemini}")"
rm -rf "$E2E_OUT" && mkdir -p "$E2E_OUT"
r() { printf "$1%.0s" {1..40}; }
export NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:4999 NEXT_PUBLIC_SUPABASE_ANON_KEY=anon-falsa SUPABASE_SERVICE_ROLE_KEY=service-falsa ADMIN_EMAIL=teste@example.com
export TEAM_TOKEN_MUSE=$(r m) TEAM_TOKEN_CLAUDE=$(r c) TEAM_TOKEN_GEMINI=$(r g) GEMINI_API_KEY=CHAVE-FALSA-e2e ETSY_API_KEY=chave-etsy-falsa CRON_SECRET=$(r z)
psql -q -v ON_ERROR_STOP=1 -d "$E2E_DB" -f scripts/shop-stub.sql 2>/dev/null
psql -q -d "$E2E_DB" -c "insert into shop.settings (key, value) values ('etsy_tokens', '{\"access_token\":\"falso\",\"refresh_token\":\"falso\",\"expires_at\":99999999999999,\"shop_id\":1}')"
npx tsx -e "
import { writeFileSync } from 'node:fs'
import { apiReply, pdfResult, xlsxResult } from './scripts/sample-gemini'
writeFileSync(process.env.E2E_OUT + '/resposta-pdf.json', apiReply(pdfResult))
writeFileSync(process.env.E2E_OUT + '/resposta-xlsx.json', apiReply(xlsxResult))"
node scripts/e2e-gemini-fake.mjs > "$E2E_OUT/supabase-falso.log" 2>&1 & FAKE=$!
NODE_OPTIONS="--import $PWD/scripts/e2e-gemini-preload.mjs" node node_modules/next/dist/bin/next start -p 3111 > "$E2E_OUT/next.log" 2>&1 & NEXT=$!
trap 'kill $FAKE $NEXT 2>/dev/null || true' EXIT
for _ in $(seq 60); do curl -s -o /dev/null http://127.0.0.1:3111/login && break; sleep 0.5; done
npx tsx scripts/e2e-gemini-producao.ts
