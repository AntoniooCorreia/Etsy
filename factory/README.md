# Fábrica de produtos digitais

Guia da tarefa diária (e de quem trabalha no projeto). Qualquer formato digital é bem-vindo,
desde que passe nos três filtros: **procura provada**, **qualidade que eu consigo garantir**, **regras do Etsy**.

## Regras que nunca mudam
- Nunca publicar no Etsy. O motor cria RASCUNHOS; o António revê e publica.
- Nada sobre IA dentro dos ficheiros, no PDF de entrega nem na descrição do anúncio.
  O António declara o uso de IA ele próprio no Etsy.
- Proibido pelo Etsy (desde 22/10/2026): padrões, receitas, instruções/how-to feitos com IA, packs de prompts.
  Também fora: PLR, marcas de terceiros, personagens/IP de terceiros, fotos de pessoas reais.
- Pré-visualizações = capturas REAIS do produto entregue.
- Mesmo padrão visual em todas as capas (covers.py): fundo escuro em gradiente, título grande com palavra em
  destaque, dispositivos com o produto real, cartões com números/factos reais, selos de formato.

## Formatos (todos possíveis; escolhe o que melhor resolve o problema)
| Formato | Como fazer | Entregas (deliverables) | Capturas para as capas |
|---|---|---|---|
| Folha de cálculo Excel + Google Sheets | `kit2.py` (ver `examples/p*.py`); recalcular com o LibreOffice, 0 erros | Make my copy (Sheets) + Download XLSX (Drive) | LibreOffice → PDF → `pdftoppm -r 220` (PREVIEW=1 define áreas de impressão) |
| Template Canva (redes sociais, branding, convites, menus, CV, apresentações) | Conector Canva: criar o design, editar, partilhar como link de template | "Open in Canva" (link de template) por peça | Exportar PNG pelo Canva |
| Template Notion | Conector Notion: página/base de dados pública duplicável | "Duplicate in Notion" | Captura da página (browser) |
| Secção/tema Shopify, landing page HTML, template Framer/Carrd, kit de e-mail HTML | Código a sério (Liquid / HTML+Tailwind), testado no browser | ZIP no Drive + guia de instalação curto do próprio produto | Capturas reais no browser (desktop + mobile) |
| Documentos editáveis (CV, propostas, contratos-modelo com aviso legal, faturas) | skills docx/pptx; Google Docs | Download DOCX/PPTX + Make a copy (Google) | LibreOffice → PDF → PNG |
| Planner/imprimível PDF com links (GoodNotes, A4/Letter) | Gerado por código (reportlab/pdf-lib) | Download PDF (Drive) | `pdftoppm` |
| Outros (packs de ícones SVG, mockups, gráficos, wallpapers, etc.) | Só se a qualidade for comparável aos melhores do Etsy | ZIP/PNG/SVG no Drive | Capturas reais |

## Fluxo de um produto
1. **Prova de procura** (com links): anúncios parecidos no Etsy com reviews / Bestseller / "in X carts".
2. **Fabricar** no formato escolhido. Dados de exemplo realistas. Verificar (fórmulas, links, browser).
3. **Capturas reais** → `python factory/render.py <nome> <pasta_capturas> <saída>` com um `spec_<nome>.py`
   (ver `examples/spec_*.py`; `pages` = capturas numeradas `hi-1.png`, `hi-2.png`, …). 5 imagens 2000×1500.
4. **Drive**: pasta do produto dentro de `1TjQFZ-FozHKIBKE64bxAWjCqTjF9Qk3m`; carregar cada ficheiro e partilhar
   CADA ficheiro (nunca a pasta) como "anyone with the link: reader".
5. **Fila do site**: inserir em `shop.listings` (Supabase, projeto `bbakabvmyxgbybmfikzu`) com `status='ready'`:
   `slug, short_name, title (≤140), description, tags (13, ≤20 car.), price, niche, problem, image_drive_ids[] (capa primeiro),
   drive_folder_id, format, deliverables` — ex.:
   ```json
   [{"label":"Invitation (5x7)","sub":"Opens in Canva (free account works)","button":"Open in Canva","url":"https://www.canva.com/design/.../view?utm_content=...&mode=preview"},
    {"label":"Download files","sub":"ZIP with all sizes","button":"Download ZIP","drive_id":"<id do ficheiro>"}]
   ```
   (Folhas de cálculo podem continuar a usar `xlsx_drive_id` + `sheets_drive_id` em vez de `deliverables`.)
   `steps`: 3 passos curtos para o PDF (opcional).
   `taxonomy_id` (opcional): categoria do Etsy. Se ficar vazio, o motor escolhe pelo título (`lib/taxonomy.ts`):
   jogos de festa 1350, fichas 12471, flashcards 12472, quadros de tarefas/rotinas 12479, finanças pessoais 12487,
   negócio/contabilidade 12478, diários de leitura 12475, planners 12476 (por defeito). Mudar `taxonomy_id` num anúncio
   já publicado faz o motor corrigir a categoria no Etsy (só se ainda estiver na categoria por defeito).
   Esquemas (bordado, croché, costura…): o título ou as tags têm de dizer a técnica em inglês (ex.: `embroidery`), porque é daí
   que sai o «Craft type» que o Etsy exige para publicar (lista em `lib/craft-type.ts`).
   O rascunho cria-se no painel, em "Enviar para o Etsy" (PDF de entrega gerado sozinho com estes botões). Publicar é à mão,
   no Shop Manager ($0,20): ver "Do painel à loja" no `README.md`.
6. **Projeto**: `produtos/<slug>.md` com quem/problema/prova/ângulo/título/tags/descrição/preço/ficheiros.

## Aprender com as vendas
- `shop.sales` (transações) e `shop.inventory` (views, favoritos, decisão do gestor) dizem o que vende na loja.
- Antes de escolher ideias, ver que nichos/formatos venderam nos últimos 90 dias e fazer mais do que funciona
  (sem repetir o mesmo produto).

## Gestor no Telegram (desde 13 Dez 2026)

Todas as manhãs (9:47, depois de o lote do dia estar publicado) o bot @EtsyAntonio_bot manda ao António um resumo curto do **lote desse dia** (produtos criados ou publicados hoje, hora de Lisboa), com o estado lido no Etsy no momento e as vendas reais (encomendas do Etsy, depois de descontos, na moeda da loja). Para o resumo ter conteúdo, **cada produto inserido em `shop.listings` leva também**:

| coluna | o que escrever | exemplo |
|---|---|---|
| `family` | família do produto (ver `claude/estrategia-diversificacao.md` no projeto) | `Jogos de festa` |
| `expectation` | expectativa curta e honesta, com base nos dados | `5–15 vendas/mês a partir de janeiro` |
| `rationale` | porquê este produto, numa frase com o dado principal | `n.º1 vende ~250/mês a $14; só 4 concorrentes fortes` |

A `expectation` fala só de vendas esperadas. Nunca escrevas nela o estado do processo ("a rever", "antes de publicar", "aguarda aprovação"): o anúncio muda de estado e o texto fica. O resumo esconde essas frases quando o anúncio já está publicado.

**Notas do gestor** (o que estás a pensar, decisões, trocas, alertas): uma linha por nota em `shop.bot_messages` com `direction='note'`. Saem no resumo seguinte.

```sql
insert into shop.bot_messages(direction, text) values ('note', 'Troquei 3 planners por wall art: o nicho tem 4x menos concorrência.');
```

**Mensagens do António** (feedback e pedidos que ele escreve no Telegram): lê no início de cada lote e marca-as como lidas depois de as aplicar.

```sql
select id, at, text from shop.bot_messages where direction='in' and handled_at is null order by at;
update shop.bot_messages set handled_at = now() where id in (...);
```

Responde-lhes com uma nota (`direction='note'`), por exemplo: "Pediste menos jogos: esta semana ficam 4 em vez de 10."
