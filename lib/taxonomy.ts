/**
 * Categoria do Etsy por produto.
 *
 * Antes, todos os anúncios iam para a categoria por defeito (Planner Templates),
 * incluindo fichas escolares, jogos de festa e flashcards. Aqui o motor escolhe
 * a categoria certa a partir do título, das tags e do nicho do anúncio.
 * Se a fila já trouxer taxonomy_id, esse valor ganha sempre.
 *
 * IDs da árvore de categorias do Etsy (seller taxonomy), confirmados a 15/12/2026.
 */
export const TAXONOMY = {
  partyGames: 1350, // Paper & Party Supplies › Party Supplies › Party Favors & Games › Party Games
  worksheets: 12471, // … › Design & Templates › Worksheets
  flashcards: 12472, // … › Design & Templates › Flashcards
  studyGuides: 12474, // … › Design & Templates › Study Guides
  choreCharts: 12479, // … › Templates › Chore Chart Templates
  personalFinance: 12487, // … › Templates › Personal Finance Templates
  bookkeeping: 12478, // … › Templates › Bookkeeping Templates
  journal: 12475, // … › Templates › Journal Templates
  resume: 1876, // … › Templates › Résumé Templates
  socialMedia: 12486, // … › Templates › Social Media Templates
  invitations: 1294, // Paper › Invitations & Announcements › Invitation Templates
  planner: 12476, // … › Templates › Planner Templates
  templates: 1874, // Paper & Party Supplies › Paper › … › Templates (validada no Alura browse_categories a 20/12/2026; usada nos guias e no photo booth)
} as const

/** Nome legível de cada categoria confirmada (para o painel). */
export const TAXONOMY_NAME: Record<number, string> = {
  [TAXONOMY.partyGames]: 'Party Games',
  [TAXONOMY.worksheets]: 'Worksheets',
  [TAXONOMY.flashcards]: 'Flashcards',
  [TAXONOMY.studyGuides]: 'Study Guides',
  [TAXONOMY.choreCharts]: 'Chore Chart Templates',
  [TAXONOMY.personalFinance]: 'Personal Finance Templates',
  [TAXONOMY.bookkeeping]: 'Bookkeeping Templates',
  [TAXONOMY.journal]: 'Journal Templates',
  [TAXONOMY.resume]: 'Résumé Templates',
  [TAXONOMY.socialMedia]: 'Social Media Templates',
  [TAXONOMY.invitations]: 'Invitation Templates',
  [TAXONOMY.planner]: 'Planner Templates',
  [TAXONOMY.templates]: 'Templates',
  // confirmadas no Alura (browse_categories) a 28/12/2026; escolhidas à mão, o motor não as deduz do título
  6343: 'Patterns & Blueprints',
  2394: 'Role Playing Games',
  2387: 'Mahjong',
  12626: 'Word & Number Puzzles',
  12380: '3D Printer Files',
}

/** "Worksheets (12471)", ou só o id quando não é uma das categorias confirmadas. */
export function categoryLabel(id: number | null | undefined) {
  if (!id) return 'Sem categoria'
  return TAXONOMY_NAME[id] ? `${TAXONOMY_NAME[id]} (${id})` : `Categoria ${id}`
}

/** Ordem importa: a primeira regra que bate decide. */
const RULES: { id: number; re: RegExp }[] = [
  { id: TAXONOMY.partyGames, re: /\b(party games?|bingo|game night|feud|would you rather|most likely to|trivia|scavenger hunt|squares pool|prop bets|charades|bridal shower game|baby shower game)\b/i },
  { id: TAXONOMY.flashcards, re: /\b(flash ?cards?|sight words?)\b/i },
  { id: TAXONOMY.worksheets, re: /\b(worksheets?|tracing|workbook|cutting practice|scissor skills|fine motor|math pages|phonics|handwriting practice|calm (down|corner)|feelings (chart|thermometer))\b/i },
  { id: TAXONOMY.studyGuides, re: /\b(study guide|cheat sheet|exam prep)\b/i },
  { id: TAXONOMY.choreCharts, re: /\b(chore chart|reward chart|sticker chart|token board|behavior chart|routine chart|visual schedule|class(room)? jobs?|cleaning (checklist|schedule|planner))\b/i },
  // planners que falam de orçamento (ex.: "Food Budget") não são finanças pessoais
  { id: TAXONOMY.planner, re: /\b(meal planner|menu planner|workout|fitness planner|habit tracker|goal planner|travel planner|trip itinerary|wedding planner|wedding day binder|homeschool planner|daily planner|pantry inventory|family tree)\b/i },
  { id: TAXONOMY.bookkeeping, re: /\b(bookkeeping|small business|business planner|order tracker|income and expense|profit|commission|rental host|short term rental|airbnb|real estate|bakery|invoice|mileage)\b/i },
  { id: TAXONOMY.personalFinance, re: /\b(budget|debt|savings?|paycheck|sinking funds?|money challenge|net worth|bills?)\b/i },
  { id: TAXONOMY.resume, re: /\b(r[ée]sum[ée]|cv template|cover letter)\b/i },
  { id: TAXONOMY.socialMedia, re: /\b(instagram|social media|canva post|reels? template)\b/i },
  { id: TAXONOMY.invitations, re: /\b(invitation|invite)\b/i },
  { id: TAXONOMY.journal, re: /\b(reading (journal|log)|book tracker|journal)\b/i },
]

export function pickTaxonomyId(l: { title: string; tags?: string[] | null; niche?: string | null; short_name?: string | null }) {
  // O título manda; as tags e o nicho só desempatam quando o título não diz nada.
  const primary = [l.short_name ?? '', l.title].join(' | ')
  for (const r of RULES) if (r.re.test(primary)) return r.id
  const secondary = [...(l.tags ?? []), l.niche ?? ''].join(' | ')
  for (const r of RULES) if (r.re.test(secondary)) return r.id
  return null
}
