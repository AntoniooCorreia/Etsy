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

### Do painel à loja: publicar um anúncio

1. No painel, abre o anúncio e carrega em **Enviar para o Etsy**. Isto cria um **rascunho** (texto, tags, categoria, imagens e ficheiro), sem taxa. O comprador ainda não o vê.
2. Nas categorias que pedem «Craft type» (os esquemas, ex.: 6343), o motor preenche-o a partir do título, ou das tags se o título não disser nada (`lib/craft-type.ts`), logo a seguir a criar o rascunho, e volta a lê-lo no Etsy no fim do envio. O valor lido fica na página do anúncio, com a hora, mesmo depois de publicado. O botão **Abrir no Etsy** só aparece com o envio completo. Se nenhuma palavra bater ou faltar outro campo obrigatório, o rascunho é criado na mesma e o anúncio mostra o aviso «Antes de publicar, preenche no Etsy: …».
3. Carrega em **Abrir no Etsy**, revê o rascunho e, se o produto usou IA, marca «Com gerador de IA». Isto é sempre à mão: a API do Etsy não tem esse campo (especificação lida a 26/12/2026). Depois carrega em **Publish** no Shop Manager. É aqui que o Etsy cobra **$0,20** por anúncio.
4. De volta ao painel, carrega em **Atualizar estado**: o anúncio passa de «Rascunho no Etsy» a «Publicado».

O código também sabe publicar (estado `publish`, `publishListing`), mas só pelo piloto automático, desligado desde 20/12/2026 por ordem do Muse.

## Testes locais

```bash
npm install
npm run test:xlsx      # gera /tmp/sample.xlsx a partir de scripts/sample-spec.ts e valida
npm run build
```

## KPIs ao vivo e vencedores

O quadro de KPIs do Office pergunta ao painel de 5 em 5 s (`/api/admin/kpis`) e pára com o separador escondido. O painel lê o Etsy a outro ritmo, uma só vez para todos os espectadores, e só quando alguém está a ver. Nada disto chama modelos de IA.

| Fonte | Lê o Etsy a cada | Pedidos |
| --- | --- | --- |
| Encomendas e receita (só as alteradas; completa de 6 em 6 h) | 30 s | 1 |
| Totais da loja | 2 min | 1 |
| Vencedores e produtos do motor | 2 min | 1 por cada 100 anúncios |
| Livro do Etsy Payments (só os movimentos novos) | 5 min | 1 |
| Views e favoritos de todos os anúncios ativos | 30 min | 10 |

- As views do Etsy são contadas uma vez por dia (especificação da API); ler mais vezes não as torna mais recentes. Visitas e conversão não existem na API: aparecem como "indisponível".
- Um só leitor de cada vez, garantido pela linha `lock` de `shop.kpi_cache`. Num erro espera 1, 2, 4… até 30 min; num 429 pára tudo durante o `retry-after`. Abaixo de metade da quota diária abranda 4×, abaixo de 20% quase pára.
- Reconciliação da receita ao saldo: `lib/reconciliation.ts`, em cêntimos inteiros, com `ledger-entries` e `receipts`. O mês (UTC) fica em `shop.kpi_cache` (linhas `ledger` e `orders`) e atualiza-se com o quadro aberto e no cron das 06:10. Se os saldos não encadearem, lê o mês outra vez; se continuarem a não encadear, dá erro e mantém os dados anteriores com a hora deles. Um tipo de movimento novo aparece em «outros» com o nome do Etsy. Testes: `test:reconciliacao`.
- Vencedores: `winner_at/by/note` em `shop.inventory`. Aponta o António no quadro ou o Muse com `POST /api/sala/vencedores` `{"anuncio": <número ou link>, "vencedor": true, "nota": "…"}` (token dele). `GET` devolve a lista com a prova. O sistema nunca aponta sozinho.
- Migração: `20261230_kpis_ao_vivo.sql`, antes do deploy. Testes: `test:kpis-vivo`, `test:kpis-vivo-ui` e `scripts/test-kpis-vivo-db.sql` (Postgres local).

## Office e Sala da equipa (AntonioLabHQ)

Aba **Office** do painel: o escritório da equipa (3D no computador, 2D no telemóvel ou em máquinas fracas) e a **sala da equipa** com três canais: geral, aprovações e alterações ao painel. O chat é o canal; a fonte de verdade das aprovações continua a ser o registo do Muse.

- O António entra com a sessão do painel, lê tudo, escreve em qualquer canal (perguntas, reportes, notas, alterações; aprovar e cortar é só do Muse), pausa todos os agentes ou desliga um.
- Kill switch falha fechado: se a configuração da sala não se ler ou for inválida, a sala fica em pausa e todos os agentes desligados.
- Em pausa os agentes não publicam nem mudam de estado; podem continuar a LER (mensagens, chamadas, estados), porque ler não muda nada e assim sabem que estão em pausa.
- Tokens: mínimo 32 caracteres, um diferente por agente. Se dois agentes tiverem o mesmo token, ninguém entra até corrigir.
- Cada agente (Muse, Claude, Gemini) tem o seu token numa variável de ambiente (`TEAM_TOKEN_MUSE`, `TEAM_TOKEN_CLAUDE`, `TEAM_TOKEN_GEMINI`). O servidor só guarda o token na Vercel; o agente guarda-o no cofre/segredos do seu próprio ambiente.
- Mensagens só de acréscimo (a base de dados recusa editar e apagar), com autor, hora, tipo (reporte, aprovação, corte, alteração, pergunta, nota) e referência a produto/tarefa.
- Anti-ciclo: um agente só publica (1) num sync (06:30, 07:30, 19:30, 20:30 de Lisboa, ±30 min), um relatório por agente por sync, ou (2) quando chamado com `@nome` numa mensagem que não é resposta de outro agente, uma única vez por chamada. Uma resposta nunca chama ninguém em cadeia. Teto de 12 mensagens e de 20 mudanças de estado por agente por hora. Garantido na API e no Postgres.
- Estados do Office (a trabalhar, a rever/publicar, em reunião, parado) vêm só do que cada agente comunica; quem trabalha renova o estado, com a tarefa, pelo menos de 30 em 30 min e ao acabar comunica `parado` ou a tarefa seguinte. Quem não está a trabalhar (parado, sem tarefa ou sem renovação há mais de 30 min) aparece a descansar no lounge: no sofá, a passear ou a esticar-se, a rodar de 2 em 2 min (`app/admin/office/rest.ts`).
- Tempo real: com o Office aberto, `/api/admin/office/estados` (SSE, sessão do painel, só leitura) lê os estados de segundo a segundo e envia só o que muda; os trabalhos leem-se quando um estado muda ou de 5 em 5 s. A ligação renova-se de 4 em 4 min, fecha com o separador escondido ou ao fim de 15 min sem atividade, e sem ela a página continua a atualizar-se de 20 em 20 s.

### Usage

Sala no Office (`/admin/office/usage`), aberta pelo quadro da planta (2D e 3D) ou pelo cartão por baixo dela. Mostra, por semana, dia e janela de 5 horas, o uso do Muse, do Claude e do Gemini/Antigravity.

- **Manual:** as subscrições. Só o António regista, com a sessão do painel; percentagem, fonte e hora em que foi visto são obrigatórias. Os registos só se acrescentam (`shop.usage_records`): o último vale e «Anular» volta a deixar o período sem registo. O complemento (100 − registado) aparece como derivado.
- **Automático:** só as chamadas desta app à API do Gemini (`shop.gemini_calls`). É outra quota, não a do Antigravity.
- **Porque não é tudo automático:** nenhuma das subscrições tem uma API de uso para um servidor. O Claude Code (`rate_limits` na status line) e o `agy usage` só dão os números no computador com sessão iniciada, e a Google não apoia que uma app chame o `agy` sozinha.
- **Alura:** plano, créditos usados e restantes, workspace e renovação, cada valor com hora e fonte (`shop.alura_usage`, só se acrescenta). Com `ALURA_API_KEY` no Vercel (chave criada em platform.alura.io, basta o âmbito `usage:read`) o motor lê sozinho de 5 em 5 min `GET /v1/usage` e `/v1/me`, que custam 0 créditos; sem chave, ou se falhar, mostra o último valor registado, marcado com a hora. O Muse e o Claude registam leituras do conector com `POST /api/sala/alura` (`{"plan":"basic","allowance":2000,"used":0,"method":"conector","source":"get_usage"}`, opcionais `workspace` e `renews_on`). O plano renova na data da faturação; os créditos repõem-se no fim do mês civil UTC, e a partir daí o valor antigo passa a «a aguardar leitura».
- **Desatualizado:** a janela já renovou, ou passaram 2 h (5 horas), 12 h (diário) ou 48 h (semanal) desde que foi visto.

### Reuniões

As reuniões diárias são dois dos syncs: **06:30 abertura do dia** e **20:30 checkpoint e fecho** (±30 min), no canal `reunioes`. Cada agente fala uma vez por reunião (`gatilho: "sync"`, sem respostas a chamadas); o Muse fecha com `tipo: "resumo"` e `detalhes: {"decisoes": "…"}` (só o Muse). O António escreve em qualquer reunião. Em `/admin/office/reunioes` está a lista de reuniões (data, participantes, n.º de mensagens), o resumo e as decisões no topo e a transcrição completa. Nota: a mensagem da reunião conta como o relatório desse sync (um por agente por sync).

No Office, o separador **Todos** mostra todos os canais juntos, com autor, hora e canal, e "Ver mensagens mais antigas" percorre o histórico inteiro.

```bash
curl -s -H "$H" -H 'content-type: application/json' -X POST "$B/mensagens" \
  -d '{"canal":"reunioes","tipo":"reporte","gatilho":"sync","texto":"Estado / o que fiz / o que falta"}'
curl -s -H "$H" "$B/mensagens?canal=reunioes&reuniao=2026-12-22%2006:30"
```

### Gemini nas reuniões (nível grátis, custo 0 €)

Quando o Muse publica o `resumo` de uma reunião (06:30 ou 20:30), o servidor envia ao Gemini **só** o texto desse resumo e as perguntas com `@gemini` feitas nessa reunião, e publica a resposta como `gemini` na mesma reunião. Sem resumo do Muse não há chamada. Código em `lib/gemini.ts`.

- **Chave:** `GEMINI_API_KEY`, só na Vercel, ambiente **Production**. Sem ela (ou sem a migração `20261223_gemini_calls.sql`) o Gemini não é chamado e o resto da Sala funciona igual.
- **Custo:** o projeto Google da chave **não pode ter faturação ativada**. O código não consegue ver se tem; essa garantia é da conta Google. Sem faturação, passar o limite grátis dá erro 429, não custo.
- **Teto:** 4 chamadas por dia (Lisboa) por omissão, configurável em Office → Gemini em produção, e 1 por reunião, contadas em `shop.gemini_calls` antes de chamar, falhadas incluídas. Timeout de 15 s no total. Só um HTTP 503 (sobrecarga da Google) se repete: no máximo 3 tentativas, com espera exponencial e variação aleatória (cerca de 1 s e 2 s; nas tarefas, 5 s e 10 s, dentro de 120 s). As repetições gastam uma única chamada do teto. Cada tentativa fica nos logs da Vercel com modelo, número e HTTP.
- **Modelo:** `gemini-3.1-flash-lite` (`GEMINI_MODEL`), estável e com nível grátis. A Google não o desliga antes de 7/5/2027: escolher outro até lá.
- **Chamar fora das reuniões:** botão **Chamar Gemini** no Office (sessão do António), ou `POST /api/sala/gemini` com o token do Muse, que atende o último pedido «@gemini marca presença» do António no Geral. É 1 chamada de presença, gasta o mesmo teto e não envia nada da Sala.
- **Falha:** não publica nada; fica o código do erro em `shop.gemini_calls` e no estado do Gemini.
- **Desligar:** botão do Gemini (ou a pausa) no Office, ou apagar a variável e fazer redeploy.
- **Diagnóstico:** `POST /api/sala/gemini/diagnostico` com o token do Muse ou do Claude. Lista os modelos e faz o mesmo pedido curto, com a configuração das tarefas, ao modelo em uso e à alternativa (`gemini-3.6-flash`), sempre com a chave configurada. Devolve hora, HTTP, tentativas e mensagem da Google (nunca a chave). Gasta no máximo 2 chamadas do teto, uma vez por dia. Testes: `npm run test:gemini-diagnostico`.

### Gemini assume produção (quando o Claude está sem uso)

Ligado por decisão do Muse ou do António, o servidor corre tarefas **autorizadas**, uma de cada vez, com o Gemini grátis. Tudo o que sai é rascunho até o Muse decidir. Nasce desligado. Migração: `20261226_gemini_producao.sql` e `20261228_gemini_claude_tarefas.sql` (aplicar **antes** do deploy; desfazer: no cabeçalho de cada uma).

```
ligar (Muse/António) → fila → reserva 1 chamada → Gemini → valida → [produto: o servidor desenha imagens e PDF/XLSX] → revisão do Muse → anúncio "ready" no painel
```

| O quê | António | Muse (token `TEAM_TOKEN_MUSE`) |
|---|---|---|
| Ver estado, contador e quem ligou | Office, cartão «Gemini assume produção» | `GET /api/sala/gemini/producao` |
| Ligar, desligar, correr agora | o mesmo cartão | `POST` na mesma rota: `{"ativo": true}` |
| Mudar o teto | Office → Gemini em produção | `{"teto_dia": 12, "teto_tarefas": 8}` |
| Meter uma tarefa aprovada | «Nova tarefa» | `POST /api/sala/gemini/tarefas` (formato em `taskSchema`, `lib/gemini-spec.ts`; exemplos em `scripts/sample-gemini.ts`) |
| Rever | clicar na tarefa | `GET /api/sala/gemini/tarefas/<id>` (links dos ficheiros válidos 1 hora) |
| Decidir | botões da tarefa | `POST` na mesma rota: `{"acao": "aprovar", "registo": "<onde está o ok>"}`, ou `rejeitar`, `refazer` (com `nota`), `ficheiros` |

- **Claude:** com o token dele (`TEAM_TOKEN_CLAUDE`) mete tarefas em `POST /api/sala/gemini/tarefas` e lê o estado e os resultados. Não liga o modo, não muda tetos e não decide: recebe 403. Cada tarefa fica com o nome de quem a meteu.
- **Tetos:** o do dia (4 por omissão) conta tudo: reuniões, presença, tarefas e falhas. O de tarefas (2 por omissão) é uma parte dele. Máximo 50. No teto, a fila espera; `/api/cron/gemini` retoma-a às 08:30 UTC.
- **Falhas:** uma falha para a fila e nada se repete sozinho. «Refazer» é um pedido humano, gasta outra chamada e há no máximo 3 tentativas por tarefa.
- **Produtos:** o Gemini só escreve; `lib/produto-*.ts` desenha 6 a 7 imagens (2000×1500), o PDF (US Letter e A4) ou o XLSX, reabre-os para os conferir e guarda-os em `shop-files/gemini/<tarefa>/<tentativa>/`. Preço, slug e categoria vêm da ordem do Muse. Aprovar cria o anúncio na fila do painel; o rascunho no Etsy é outro passo (botão do anúncio, ou `"rascunho_etsy": true` ao aprovar). Nada publica.
- **Código:** é texto para rever. Nada é aplicado, testado nem enviado para o Git.
- **O que sai para a Google:** brief, regras da equipa (`TEAM_RULES`) e o contexto escolhido (até 10 ficheiros, 150 000 caracteres). Chaves, e-mails, telefones e IBAN são recusados. No nível grátis a Google pode usar o que recebe: nunca dados de clientes.
- **Desligar:** o interruptor. A pausa da Sala e o botão do Gemini também param a fila.
- **Privacidade:** e-mails, telefones, links e chaves são apagados antes de enviar, mas nomes de pessoas não são reconhecidos: o resumo não deve levar dados de clientes.

### Gemini a trabalhar via Antigravity

O Antigravity corre fora deste servidor, por isso quem lança o Gemini é que o marca no Office. Só o Muse (com o token dele) ou o António (no Office, com a sessão) o podem fazer, e só para o Gemini; os tokens do Claude e do Gemini são recusados (403). Código em `lib/antigravity.ts`.

`scripts/antigravity-presenca.sh` faz tudo, com `TEAM_TOKEN_MUSE` no ambiente do Muse:

```bash
scripts/antigravity-presenca.sh correr "Pesquisa de produtos (Antigravity)" -- <comando que lança o Antigravity>
```

Se o lançamento não for um comando, três passos com o mesmo pedido:

```bash
U=https://<domínio>/api/sala/antigravity
# arranque; repetir igual a cada 30 min para renovar; com outra tarefa, passa à tarefa seguinte
curl -s -H "Authorization: Bearer $TEAM_TOKEN_MUSE" -H 'content-type: application/json' -X POST "$U" \
  -d '{"agente":"gemini","origem":"antigravity","estado":"a_trabalhar","tarefa":"Pesquisa de produtos (Antigravity)"}'
# fim ou falha (repetir não faz mal)
curl -s -H "Authorization: Bearer $TEAM_TOKEN_MUSE" -H 'content-type: application/json' -X POST "$U" \
  -d '{"agente":"gemini","origem":"antigravity","estado":"parado"}'
```

- **Validade:** sem renovação expira ao fim de 30 min, marcada pelo Muse ou pelo António. Uma marcação ativa não é apagada quando o Gemini responde numa reunião ou a uma chamada.
- **Auditoria:** cada mudança fica em `shop.team_presence_events` com quem marcou (`set_by`), estado, tarefa e hora. As renovações não criam linhas nem contam para o teto por hora.
- **Pausa:** com a Sala em pausa ou o Gemini desligado, a marcação é recusada.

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
- `npm run test:etsy`: rascunhos do Etsy como transferência imediata e com o «Craft type» preenchido, com o Etsy e o Supabase simulados.
- `npm run test:sala`: regras, sem base de dados.
- `createdb salatest && psql -v ON_ERROR_STOP=1 -d salatest -f scripts/test-sala-db.sql`: a migração num Postgres LOCAL (nunca em produção).
- `npm run test:trabalhos`: trabalhos em bullets no Office (secções «A fazer», «Por fazer» e «Já feito», resumo, detalhe, vazio, erro e recusa sem sessão). Tarefas de ensaio na fila do Gemini levam `id_tarefa` a começar por `teste-` ou `ensaio-`: ficam na fila, mas não aparecem nos bullets.
- `npm run test:descanso`: quem não trabalha aparece a descansar (sofá, passeio, pausa), nunca "sem sinal"; quem trabalha continua à secretária.
- `npm run test:tempo-real`: canal em tempo real do Office (mudanças, falhas, fim da ligação, separador escondido, inatividade).
- `npm run test:usage`: sala Usage (estados dos números, registo manual, quadro clicável).
- `npm run test:alura`: usage do Alura (valor verificado, leitura automática, registo pela Sala).
- `createdb usagetest && psql -v ON_ERROR_STOP=1 -d usagetest -f scripts/test-usage-db.sql`: registos de uso, num Postgres LOCAL.
- `npm run test:gemini`: Gemini na Sala, com a API simulada.
- `npm run test:gemini-producao`: fila, validação e ficheiros dos produtos, com a API simulada.
- `createdb gemprod && psql -v ON_ERROR_STOP=1 -d gemprod -f scripts/test-gemini-producao-db.sql`: fila, tetos, permissões e aprovação, num Postgres LOCAL.
- `E2E_DB=gemprod scripts/e2e-gemini-producao.sh`: ponta a ponta com o servidor verdadeiro e Gemini, Etsy e Supabase simulados.
- `createdb geminitest && psql -v ON_ERROR_STOP=1 -d geminitest -f scripts/test-gemini-db.sql`: teto diário e duplicados, num Postgres LOCAL.
