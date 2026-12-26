import { getSetting, setSetting } from './db'
import { etsyFetch } from './etsy'

/**
 * Atributos obrigatórios da categoria, no rascunho.
 *
 * Nas categorias de esquemas (ex.: 6343) o Etsy exige "Craft type" para publicar e a criação do rascunho
 * não o aceita: preenche-se depois, à parte. As opções lêem-se no Etsy; aqui só está que palavras
 * do anúncio correspondem a que opção (nomes tal como o Etsy os escreve).
 */
const RULES: { type: string; re: RegExp }[] = [
  // o ponto de cruz também vai como «Embroidery»: é a escolha do Muse nos anúncios da loja (26/12/2026)
  { type: 'Embroidery', re: /\b(embroidery|cross[- ]?stitch(ing)?|blackwork|sashiko|hitomezashi|redwork|stick and stitch)\b/i },
  { type: 'Crewel', re: /\bcrewel(work)?\b/i },
  { type: 'Needlepoint', re: /\bneedlepoint\b/i },
  { type: 'Plastic canvas', re: /\bplastic canvas\b/i },
  { type: 'Crochet', re: /\b(crochet|amigurumi)\b/i },
  { type: 'Knitting', re: /\b(knit|knitting|knitted)\b/i },
  { type: 'Quilting', re: /\b(quilting|quilt (block|pattern)s?|paper piecing)\b/i },
  { type: 'Sewing', re: /\bsewing\b/i },
  { type: 'Macrame', re: /\bmacram[eé](?!\p{L})/iu },
  { type: 'Origami', re: /\borigami\b/i },
  { type: 'Paper quilling', re: /\bquilling\b/i },
  { type: 'Stained glass', re: /\bstained glass\b/i },
]

/** O título manda; as tags só contam quando o título não diz nada. */
export function pickCraftTypes(l: { title: string; tags?: string[] | null }) {
  const match = (text: string) => RULES.filter((r) => r.re.test(text)).map((r) => r.type)
  const fromTitle = match(l.title)
  return fromTitle.length ? fromTitle : match((l.tags ?? []).join(' | '))
}

type Property = {
  property_id: number
  name: string
  display_name: string
  is_required: boolean
  supports_attributes: boolean
  is_multivalued: boolean
  max_values_allowed: number | null
  possible_values: { value_id: number | null; name: string }[]
  selected_values: unknown[]
}

/** O que o Etsy tem mesmo no rascunho, lido depois de gravar. */
export type Attributes = {
  /** Obrigatórios que continuam vazios: o Etsy não deixa publicar sem eles. */
  missing: string[]
  /** Valores do "Craft type"; null se a categoria não o tiver. */
  craftType: string[] | null
}

/**
 * Preenche o "Craft type" do rascunho, se a categoria o tiver e ainda estiver vazio (uma escolha feita à mão fica).
 * Depois de gravar volta a ler: a resposta do Etsy à gravação não chega como prova de que o valor ficou.
 */
export async function fillCraftType(shop: number, listingId: number, taxonomyId: number, l: { title: string; tags?: string[] | null }): Promise<Attributes> {
  const category = (await etsyFetch(`/application/seller-taxonomy/nodes/${taxonomyId}/properties`, {}, false)) as { results?: Property[] }
  const props = (category.results ?? []).filter((p) => p.supports_attributes)
  const craft = props.find((p) => p.name.toLowerCase() === 'craft type')
  if (!craft && !props.some((p) => p.is_required)) return { missing: [], craftType: null }

  const path = `/application/shops/${shop}/listings/${listingId}/properties`
  const read = async () => {
    const json = (await etsyFetch(path)) as { results?: { property_id: number; value_ids?: number[]; values?: string[] }[] }
    return new Map((json.results ?? []).filter((p) => p.value_ids?.length || p.values?.length).map((p) => [p.property_id, p.values ?? []]))
  }
  let filled = await read()

  if (craft && !filled.has(craft.property_id)) {
    const wanted = pickCraftTypes(l)
    const max = craft.is_multivalued ? craft.max_values_allowed ?? wanted.length : 1
    const values = wanted
      .map((w) => craft.possible_values.find((v) => v.value_id && v.name.toLowerCase() === w.toLowerCase()))
      .filter((v) => !!v)
      .slice(0, max)
    if (values.length) {
      const body = new URLSearchParams()
      for (const v of values) {
        body.append('value_ids[]', String(v.value_id))
        body.append('values[]', v.name)
      }
      await etsyFetch(`${path}/${craft.property_id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      })
      filled = await read()
    }
  }
  return {
    missing: props.filter((p) => p.is_required && !p.selected_values?.length && !filled.has(p.property_id)).map((p) => p.display_name || p.name),
    craftType: craft ? filled.get(craft.property_id) ?? [] : null,
  }
}

/** Registo do que o Etsy confirmou em cada envio, por número do anúncio. Fica depois de publicar. */
export type CraftLog = Record<string, { at: string; values: string[] }>
export const CRAFT_LOG = 'craft_type_log'

export async function logCraftType(listingId: number, values: string[]) {
  const log = (await getSetting<CraftLog>(CRAFT_LOG)) ?? {}
  await setSetting(CRAFT_LOG, { ...log, [String(listingId)]: { at: new Date().toISOString(), values } })
}
