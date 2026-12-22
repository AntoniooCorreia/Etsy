#!/usr/bin/env bash
# Teste ponta a ponta de "Repor password": Next verdadeiro, Supabase Auth e PostgREST verdadeiros, Postgres local. Nada toca em produção.
# Antes: npm run build; binários de github.com/supabase/auth e github.com/PostgREST/postgrest (releases); Chromium do Playwright.
# Uso: AUTH_DIR=/tmp/bin/auth POSTGREST=/tmp/bin/rest/postgrest scripts/e2e-password-reset.sh [pasta para as provas]
set -euo pipefail
cd "$(dirname "$0")/.."
export E2E_OUT="$(realpath -m "${1:-/tmp/e2e-reset}")" PGHOST=127.0.0.1 PGPORT=5499 PGUSER=postgres PGDATABASE=postgres
PGBIN="${PGBIN:-/usr/lib/postgresql/16/bin}" DATA=$(mktemp -d) PIDS=()
rm -rf "$E2E_OUT" && mkdir -p "$E2E_OUT"
# o Postgres não corre como root
as_pg() { if [ "$(id -u)" = 0 ]; then chown postgres "$DATA"; (cd / && setpriv --reuid=postgres --regid=postgres --init-groups "$@"); else "$@"; fi; }
stop() { kill "${PIDS[@]}" 2>/dev/null || true; as_pg "$PGBIN/pg_ctl" -D "$DATA" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$DATA"; }
trap stop EXIT
as_pg "$PGBIN/initdb" -D "$DATA" -U postgres -A trust >/dev/null
as_pg "$PGBIN/pg_ctl" -D "$DATA" -o "-p $PGPORT -k $DATA -c listen_addresses=127.0.0.1" -w -l "$DATA/log" start >/dev/null
psql -q -c "create schema auth; create role supabase_auth_admin superuser login; alter role supabase_auth_admin set search_path = auth; create role authenticator login noinherit"

SECRET=$(openssl rand -hex 32)
jwt() { node -e "
const { createHmac } = require('node:crypto'), b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const p = b({ alg: 'HS256', typ: 'JWT' }) + '.' + b({ role: '$1', iss: 'supabase', exp: 4102444800 })
console.log(p + '.' + createHmac('sha256', '$SECRET').update(p).digest('base64url'))"; }
(cd "$AUTH_DIR" && exec env GOTRUE_API_HOST=127.0.0.1 PORT=4997 API_EXTERNAL_URL=http://127.0.0.1:4999/auth/v1 GOTRUE_SITE_URL=http://127.0.0.1:3112 \
  GOTRUE_DB_DRIVER=postgres DATABASE_URL="postgres://supabase_auth_admin@127.0.0.1:$PGPORT/postgres?sslmode=disable" DB_NAMESPACE=auth \
  GOTRUE_JWT_SECRET="$SECRET" GOTRUE_JWT_EXP=3600 GOTRUE_JWT_AUD=authenticated GOTRUE_JWT_ADMIN_ROLES=service_role GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated \
  GOTRUE_EXTERNAL_EMAIL_ENABLED=true GOTRUE_MAILER_AUTOCONFIRM=true GOTRUE_PASSWORD_MIN_LENGTH=15 sh -c "./auth migrate && exec ./auth serve") > "$E2E_OUT/auth.log" 2>&1 & PIDS+=($!)
for _ in $(seq 60); do curl -sf -o /dev/null http://127.0.0.1:4997/health && break; sleep 0.5; done
psql -q -v ON_ERROR_STOP=1 -f scripts/shop-stub.sql > "$E2E_OUT/sql.log" 2>&1
psql -q -v ON_ERROR_STOP=1 -c "grant anon, authenticated, service_role to authenticator" -f supabase/migrations/20261229_password_reset.sql -f supabase/migrations/20261229_password_reset.sql >> "$E2E_OUT/sql.log" 2>&1
PGRST_DB_URI="postgres://authenticator@127.0.0.1:$PGPORT/postgres" PGRST_DB_SCHEMAS=shop PGRST_DB_ANON_ROLE=anon PGRST_JWT_SECRET="$SECRET" \
  PGRST_SERVER_HOST=127.0.0.1 PGRST_SERVER_PORT=4998 "$POSTGREST" > "$E2E_OUT/rest.log" 2>&1 & PIDS+=($!)
# a porta única do Supabase: /auth/v1 e /rest/v1
node -e "
const http = require('node:http')
http.createServer((q, s) => {
  const [, api, rest] = /^\/(auth|rest)\/v1(.*)$/.exec(q.url) ?? []
  if (!api) return s.writeHead(404).end()
  q.pipe(http.request({ host: '127.0.0.1', port: api === 'auth' ? 4997 : 4998, path: rest || '/', method: q.method, headers: q.headers }, (r) => { s.writeHead(r.statusCode, r.headers); r.pipe(s) }).on('error', () => s.writeHead(502).end()))
}).listen(4999, '127.0.0.1')" & PIDS+=($!)

r() { printf "$1%.0s" {1..40}; }
export NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:4999 NEXT_PUBLIC_SUPABASE_ANON_KEY=$(jwt anon) SUPABASE_SERVICE_ROLE_KEY=$(jwt service_role)
export ADMIN_EMAIL=teste@example.com ADMIN_PASSWORD=codigo-de-teste-$(openssl rand -hex 8) TEAM_TOKEN_MUSE=$(r m) TEAM_TOKEN_CLAUDE=$(r c) TEAM_TOKEN_GEMINI=$(r g) CRON_SECRET=$(r z)
node node_modules/next/dist/bin/next start -p 3112 > "$E2E_OUT/next.log" 2>&1 & PIDS+=($!)
for _ in $(seq 60); do curl -s -o /dev/null http://127.0.0.1:3112/login && break; sleep 0.5; done
npx tsx scripts/e2e-password-reset.mts
