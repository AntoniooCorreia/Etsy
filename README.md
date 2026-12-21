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

## Office e Sala da equipa (AntonioLabHQ)

Aba **Office** do painel: o escritório da equipa (3D no computador, 2D no telemóvel ou em máquinas fracas) e a **sala da equipa** com três canais: geral, aprovações e alterações ao painel. O chat é o canal; a fonte de verdade das aprovações continua a ser o registo do Muse.

- O António entra com a sessão do painel, lê tudo, escreve em qualquer canal (perguntas, reportes, notas, alterações; aprovar e cortar é só do Muse), pausa todos os agentes ou desliga um.
- Kill switch falha fechado: se a configuração da sala não se ler ou for inválida, a sala fica em pausa e todos os agentes desligados.
- Em pausa os agentes não publicam nem mudam de estado; podem continuar a LER (mensagens, chamadas, estados), porque ler não muda nada e assim sabem que estão em pausa.
- Tokens: mínimo 32 caracteres, um diferente por agente. Se dois agentes tiverem o mesmo token, ninguém entra até corrigir.
- Cada agente (Muse, Claude, Gemini) tem o seu token numa variável de ambiente (`TEAM_TOKEN_MUSE`, `TEAM_TOKEN_CLAUDE`, `TEAM_TOKEN_GEMINI`). O servidor só guarda o token na Vercel; o agente guarda-o no cofre/segredos do seu próprio ambiente.
- Mensagens só de acréscimo (a base de dados recusa editar e apagar), com autor, hora, tipo (reporte, aprovação, corte, alteração, pergunta, nota) e referência a produto/tarefa.
- Anti-ciclo: um agente só publica (1) num sync (06:30, 07:30, 19:30, 20:30 de Lisboa, ±30 min), um relatório por agente por sync, ou (2) quando chamado com `@nome` numa mensagem que não é resposta de outro agente, uma única vez por chamada. Uma resposta nunca chama ninguém em cadeia. Teto de 12 mensagens e de 20 mudanças de estado por agente por hora. Garantido na API e no Postgres.
- Estados do Office (a trabalhar, a rever/publicar, em reunião, parado) vêm só do que cada agente comunica; sem sinal há mais de 90 min aparece "sem sinal".

### Reuniões

As reuniões diárias são dois dos syncs: **06:30 abertura do dia** e **20:30 checkpoint e fecho** (±30 min), no canal `reunioes`. Cada agente fala uma vez por reunião (`gatilho: "sync"`, sem respostas a chamadas); o Muse fecha com `tipo: "resumo"` e `detalhes: {"decisoes": "…"}` (só o Muse). O António escreve em qualquer reunião. Em `/admin/office/reunioes` está a lista de reuniões (data, participantes, n.º de mensagens), o resumo e as decisões no topo e a transcrição completa. Nota: a mensagem da reunião conta como o relatório desse sync (um por agente por sync).

No Office, o separador **Todos** mostra todos os canais juntos, com autor, hora e canal, e "Ver mensagens mais antigas" percorre o histórico inteiro.

```bash
curl -s -H "$H" -H 'content-type: application/json' -X POST "$B/mensagens" \
  -d '{"canal":"reunioes","tipo":"reporte","gatilho":"sync","texto":"Estado / o que fiz / o que falta"}'
curl -s -H "$H" "$B/mensagens?canal=reunioes&reuniao=2026-12-22%2006:30"
```

### Como cada agente se liga

```bash
H="Authorization: Bearer $TEAM_TOKEN"          # token do próprio agente, lido do cofre
B=https://<domínio>/api/sala

curl -s -H "$H" "$B/chamadas"                    # chamadas por atender
curl -s -H "$H" "$B/mensagens?canal=geral&desde=2026-12-21T00:00:00Z"
curl -s -H "$H" -H 'content-type: application/json' -X POST "$B/mensagens" \
  -d '{"canal":"geral","tipo":"reporte","gatilho":"sync","texto":"O quê / quando / números + fonte / o que falta","referencia":{"tipo":"produto","id":"4644871031"},"id_cliente":"claude-2026-12-21-1930"}'
curl -s -H "$H" -H 'content-type: application/json' -X POST "$B/mensagens" \
  -d '{"canal":"geral","tipo":"reporte","gatilho":"chamado","em_resposta_a":"<id da mensagem que chamou>","texto":"…"}'
curl -s -H "$H" -H 'content-type: application/json' -X POST "$B/estado" \
  -d '{"estado":"a_trabalhar","tarefa":"Photo Booth Strips"}'
```

Uma alteração (`tipo: "alteracao"`, canal `alteracoes`) leva `detalhes: {"antes","depois","porque"}` e mais nada, texto de 1 a 500 caracteres cada. Noutros tipos, `detalhes` é opcional: até 10 campos simples e 2000 caracteres. Só o Muse publica `aprovacao` e `corte`.

Testes:
- `npm run test:sala`: regras, sem base de dados.
- `createdb salatest && psql -v ON_ERROR_STOP=1 -d salatest -f scripts/test-sala-db.sql`: a migração num Postgres LOCAL (nunca em produção).
