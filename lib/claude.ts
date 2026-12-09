import Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'
import { env } from './env'
import { ProductSpec, productSpecJsonSchema, validateSpec } from './spec'
import type { Niche } from './db'

let client: Anthropic | null = null
const anthropic = () => (client ??= new Anthropic({ apiKey: env.anthropicKey() }))

type ToolDef = { name: string; description: string; input_schema: Record<string, unknown> }

/** Chamada com uma ferramenta obrigatória: força a resposta a vir em JSON com o schema dado. */
async function callTool(opts: {
  system: string
  messages: Anthropic.MessageParam[]
  tool: ToolDef
  maxTokens?: number
}): Promise<{ input: unknown; toolUseId: string; content: Anthropic.ContentBlock[] }> {
  const res = await anthropic().messages.create({
    model: env.claudeModel(),
    max_tokens: opts.maxTokens ?? 8000,
    system: opts.system,
    tools: [opts.tool as Anthropic.Tool],
    tool_choice: { type: 'tool', name: opts.tool.name },
    messages: opts.messages,
  })
  const block = res.content.find((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use')
  if (!block) throw new Error(`A Claude não devolveu a ferramenta ${opts.tool.name} (stop_reason=${res.stop_reason})`)
  return { input: block.input, toolUseId: block.id, content: res.content }
}

// ---------------- Pesquisa de nichos ----------------

const NicheIdea = z.object({
  slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(60),
  name: z.string().max(80),
  audience: z.string().max(200),
  rationale: z.string().max(600),
  language: z.enum(['en', 'pt', 'es']),
  evidence: z.array(z.object({ claim: z.string().max(300), source: z.string().max(300).optional() })).max(6),
})
const NicheIdeas = z.object({ niches: z.array(NicheIdea).min(1).max(5) })
export type NicheIdea = z.infer<typeof NicheIdea>

const RESEARCH_SYSTEM = `És um analista de e-commerce especializado em produtos digitais (templates de folha de cálculo para Excel e Google Sheets).
Objetivo: encontrar nichos ESPECÍFICOS com procura real e concorrência fraca — um público concreto com uma tarefa concreta e chata (ex.: "orçamento por ordenado com plano de dívidas", "tracker de lucros para vendedores de feiras de artesanato").
Regras:
- Evita nichos genéricos e saturados (orçamento mensal genérico, planners digitais, arte de parede).
- Evita tudo o que seja padrão de costura/crochet, receitas, instruções/manuais, packs de prompts ou conteúdo com marcas registadas de terceiros.
- Evita produtos que dependam de regras fiscais exatas de um país, a não ser que as taxas sejam campos editáveis pelo utilizador.
- Dá prioridade a nichos com sinais de compra (best-sellers, reviews, pesquisas a subir) e que ainda não existam no catálogo atual.
- Sê honesto sobre a evidência: não inventes números nem fontes.`

export async function researchNiches(context: {
  existingNiches: Pick<Niche, 'slug' | 'name' | 'status'>[]
  productSales: { title: string; orders: number }[]
}): Promise<NicheIdea[]> {
  const brief = `Catálogo atual de nichos:\n${context.existingNiches.map((n) => `- ${n.slug} (${n.status}): ${n.name}`).join('\n') || '(vazio)'}\n\nVendas por produto:\n${context.productSales.map((p) => `- ${p.title}: ${p.orders} vendas`).join('\n') || '(ainda sem vendas)'}\n\nData de hoje: ${new Date().toISOString().slice(0, 10)}.`

  let notes = ''
  if (env.researchWebSearch()) {
    const res = await anthropic().messages.create({
      model: env.claudeModel(),
      max_tokens: 6000,
      system: RESEARCH_SYSTEM,
      tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 8 } as unknown as Anthropic.Tool],
      messages: [{
        role: 'user',
        content: `${brief}\n\nPesquisa na web o que está a vender agora em templates de folha de cálculo (Etsy, Gumroad, tendências de pesquisa, sazonalidade das próximas 4-8 semanas). Resume as conclusões e as fontes em notas curtas.`,
      }],
    })
    notes = res.content.filter((b): b is Anthropic.TextBlock => b.type === 'text').map((b) => b.text).join('\n')
  }

  const { input } = await callTool({
    system: RESEARCH_SYSTEM,
    tool: {
      name: 'save_niches',
      description: 'Guarda até 5 ideias de nicho priorizadas, da melhor para a pior.',
      input_schema: (() => { const s = z.toJSONSchema(NicheIdeas, { target: 'draft-7' }) as Record<string, unknown>; delete s.$schema; return s })(),
    },
    messages: [{
      role: 'user',
      content: `${brief}\n\n${notes ? `Notas de pesquisa:\n${notes}\n\n` : ''}Propõe até 5 nichos novos (slugs que não existam no catálogo).`,
    }],
    maxTokens: 4000,
  })
  return NicheIdeas.parse(input).niches
}

// ---------------- Geração do produto ----------------

const PRODUCT_SYSTEM = `Desenhas templates de folha de cálculo premium que se vendem como download digital.
O teu output é uma especificação JSON; o código do motor transforma-a num .xlsx real (Excel + Google Sheets).

Qualidade:
- O produto resolve UMA tarefa concreta para UM público concreto. Nada genérico.
- 2 a 4 folhas de dados bem pensadas; colunas com nomes curtos e claros; dropdowns sempre que o utilizador escolhe entre categorias.
- Dados de exemplo realistas (3 a 8 linhas) que mostram o valor do template.
- Colunas "computed" só quando acrescentam valor (ex.: restante, % progresso, total com taxa). Fórmulas só com [Header] da mesma folha e funções Excel comuns, separador vírgula.
- Taxas, percentagens fiscais e valores-limite são SEMPRE colunas editáveis pelo utilizador, nunca valores fixos nas fórmulas.
- O dashboard mostra 4 a 6 métricas úteis e 1 a 2 breakdowns por categoria.

Anúncio:
- Título até 140 caracteres, com as palavras que o comprador pesquisa no início; inclui "Excel" e "Google Sheets".
- 13 tags (máx. 20 caracteres cada), sem repetir o título palavra a palavra.
- Descrição honesta: o que inclui, para quem é, compatibilidade (Excel 2019+ / Google Sheets), que é download digital. Não prometas resultados financeiros nem dês aconselhamento fiscal/financeiro.
- Não uses marcas registadas de terceiros no título (podes dizer "Excel" e "Google Sheets" como compatibilidade).
- Preço entre 7 e 19 EUR conforme a complexidade.
- Escreve tudo (folhas, colunas, instruções, anúncio) na língua pedida.`

export async function generateProductSpec(niche: Pick<Niche, 'name' | 'audience' | 'rationale' | 'language'>, avoidSlugs: string[]): Promise<ProductSpec> {
  const tool: ToolDef = {
    name: 'submit_product',
    description: 'Submete a especificação completa do template e do anúncio.',
    input_schema: productSpecJsonSchema(),
  }
  const messages: Anthropic.MessageParam[] = [{
    role: 'user',
    content: `Nicho: ${niche.name}\nPúblico: ${niche.audience ?? ''}\nPorquê: ${niche.rationale ?? ''}\nLíngua: ${niche.language}\nSlugs já usados (não repetir): ${avoidSlugs.join(', ') || '(nenhum)'}\n\nCria o produto.`,
  }]

  for (let attempt = 0; attempt < 3; attempt++) {
    const { input, toolUseId, content } = await callTool({ system: PRODUCT_SYSTEM, messages, tool, maxTokens: 10000 })
    const parsed = ProductSpec.safeParse(input)
    const errors = parsed.success
      ? validateSpec(parsed.data)
      : parsed.error.issues.slice(0, 15).map((i) => `${i.path.join('.')}: ${i.message}`)
    if (parsed.success && errors.length === 0) return parsed.data

    // devolve os erros à Claude e pede correção
    messages.push({ role: 'assistant', content })
    messages.push({
      role: 'user',
      content: [{
        type: 'tool_result',
        tool_use_id: toolUseId,
        is_error: true,
        content: `A especificação tem erros. Corrige TODOS e submete de novo a especificação completa:\n- ${errors.join('\n- ')}`,
      }],
    })
  }
  throw new Error('Não consegui uma especificação válida após 3 tentativas')
}
