// Achadinhos de beach tennis: candidatos com desconto, vindos da busca do Mercado Livre via GeckoAPI (tipo "plp").
// Escopo (decisão do Rodrigo): só raquetes, overgrips, bolas e raqueteiras de beach tennis. Nada de roupa,
// calçado, garrafa, protetor solar nem acessórios genéricos.
// IMPORTANTE (copy): o "preço de referência" (regularPrice) é o que o ML declara; não é histórico verificado
// (a mesma raquete apareceu com 16% e 46% em anúncios diferentes). A tela só pode dizer "preço no Mercado Livre"
// / "visto por R$ X", nunca "promoção real" nem "menor preço".

import { ITEMS_BLOQUEADOS } from './achadinhos-ficha'

export type AchadinhoCategoria = 'raquete' | 'overgrip' | 'bola' | 'raqueteira'

export const MIN_DESCONTO_PCT = 20
// Filtro de desconto do próprio ML (Mais de 20% OFF) na busca "beach tennis"; páginas seguintes vêm de data.nextPageUrl.
export const ACHADINHOS_SEARCH_URL = 'https://lista.mercadolivre.com.br/beach-tennis_Discount_20-100_NoIndex_True'

// Campos do item do PLP que usamos (o resto é ignorado).
export interface PlpItem {
  url?: string | null
  offerUrl?: string | null
  imageUrl?: string | null
  name?: string | null
  domainId?: string | null
  price?: number | null
  regularPrice?: number | null
  discountPercentage?: number | null
  sellerName?: string | null
  isOfficialStore?: boolean | null
  freeShipping?: boolean | null
  isFullDelivery?: boolean | null
  isSponsored?: boolean | null
  promotionType?: string | null
  aggregateRating?: { rating?: number | null } | null
  soldCountReported?: number | null
  installmentOptions?: Array<{ text?: string | null }> | null
  itemId?: string | null
  productId?: string | null
  userProductId?: string | null
}

export interface AchadinhoCandidato {
  item_id: string
  user_product_id: string | null
  categoria: AchadinhoCategoria
  name: string
  url: string            // URL do anúncio específico (offerUrl, com pdp_filters=item_id), sem tag de afiliado
  image_url: string | null
  price: number
  regular_price: number
  discount_pct: number
  seller_name: string | null
  is_official_store: boolean
  free_shipping: boolean
  is_full: boolean
  rating: number | null
  promotion_type: string | null
  installment_text: string | null
}

export type MotivoDescarte =
  | 'sem_preco_ou_desconto' | 'desconto_baixo' | 'patrocinado' | 'sem_item_id'
  | 'fora_do_escopo' | 'nao_beach_tennis'

function norm(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

// Termos que tiram o item do escopo, qualquer que seja a categoria do ML (roupa, calçado, óculos, quadra, limpeza...).
const FORA_ESCOPO = /\b(infantil|crianca|brinquedo|tornozeleira|garrafa|protetor solar|camiseta|camisa|camisas|vestido|short|saia|legging|conjunto|sapatilha|calcado|meia|bota|chinelo|viseira|bone|rede|marcacao|demarcacao|trena|pulseira|munhequeira|escova|limpeza|frescobol|toalha|squeeze|mala|caneca|adesivo|quadro|oculos|smartwatch|relogio|testeira|faixa|suporte|corretor|kids|plastica|plastico|infantis)\b/
// Outros esportes: tira raquetes e bolas (nos overgrips/raqueteiras, "padel" junto de "beach tennis" é só título multiuso).
const OUTRO_ESPORTE = /\b(padel|paddle|squash)\b/
// Kits/combos de várias raquetes (lazer/iniciante, não a raquete de jogo). "Raquete + capa/bolas" (uma raquete) continua valendo.
const KIT_RAQUETES = /((?<![\d.,])(?:[2-9]|1\d)\s*raquetes?\b|\b(kit|combo|par)\b.{0,20}\braquetes\b)/
// Acessório de raquete: só conta quando o título COMEÇA com ele ("Capa para raquete...", "Fita protetora..."), não "Raquete ... + Capa".
const ACESSORIO_NO_INICIO = /^(protetor|fita|\d+\s*fitas|capa\b|bolsa|mochila|raqueteira|overgrip|grip|corretor|testeira|suporte|escova|saco|cesto|tubo)/
// Marcas de beach tennis do catálogo: raquetes cujo título não diz "beach" (ex.: "Raquete André Baran Kona Gladiator 2025").
const MARCAS_BEACH = /\b(kona|shark|heroes|zand|alma genius|mormaii|ama sport|ama sports|nox|quicksand|vision|drop shot|dropshot|turquoise|fobel|zeiq|joog|minimalist|oxy|pichau|camewin|total|adidas|wilson|head|siux|babolat|titan|xcalante|vinci|sexy brand|dkn|hbl)\b/

export function ehBeachTennis(name: string): boolean {
  return /(beach|tenis de praia|tenis praia)/.test(norm(name))
}

// Devolve a categoria do achadinho, ou null se o item não é raquete/overgrip/bola/raqueteira de beach tennis.
export function classificar(item: Pick<PlpItem, 'name' | 'domainId'>): AchadinhoCategoria | 'nao_beach' | null {
  const name = item.name ?? ''
  const n = norm(name)
  const dom = item.domainId ?? ''
  if (!name) return null
  if (FORA_ESCOPO.test(n)) return null
  const beach = ehBeachTennis(name)

  if (dom === 'MLB-PADDLE_TENNIS_RACKETS') {
    if (OUTRO_ESPORTE.test(n)) return null
    if (!beach && !MARCAS_BEACH.test(n)) return 'nao_beach'
    if (KIT_RAQUETES.test(n) || ACESSORIO_NO_INICIO.test(n)) return null
    return /\braquete\b/.test(n) || MARCAS_BEACH.test(n) ? 'raquete' : null
  }
  if (!beach) return 'nao_beach'
  if (dom === 'MLB-GRIPS_AND_OVERGRIPS') {
    if (/(protetor|fita protetora|cabeca)/.test(n)) return null
    return /(overgrip|grip)/.test(n) ? 'overgrip' : null
  }
  if (dom === 'MLB-TENNIS_BALLS') {
    if (OUTRO_ESPORTE.test(n) || /(saco|bolsa|cesto|carrinho|tubo|porta)/.test(n)) return null
    return /\b(bola|bolas|bolinha|bolinhas)\b/.test(n) ? 'bola' : null
  }
  if (dom === 'MLB-TENNIS_BAGS') {
    // Bolsa "multiuso" (tênis/pádel/badminton) não é raqueteira de beach tennis.
    if (OUTRO_ESPORTE.test(n) || /\bbadminton\b/.test(n)) return null
    return /(raqueteira|porta.?raquete|mochila.{0,30}raquete|capa.{0,20}raquete|bolsa.{0,20}raquete)/.test(n) && !/\b(saco|bolas)\b/.test(n)
      ? 'raqueteira'
      : null
  }
  return null
}

export function normalizarItem(item: PlpItem): { ok: AchadinhoCandidato } | { descartado: MotivoDescarte } {
  if (item.itemId && ITEMS_BLOQUEADOS.has(item.itemId)) return { descartado: 'fora_do_escopo' }
  if (item.isSponsored) return { descartado: 'patrocinado' }
  if (!item.itemId) return { descartado: 'sem_item_id' }
  const price = item.price
  const regular = item.regularPrice
  if (typeof price !== 'number' || price <= 0 || typeof regular !== 'number' || regular <= price) {
    return { descartado: 'sem_preco_ou_desconto' }
  }
  // % calculado por nós a partir dos dois preços (não confiamos só no campo declarado).
  const pct = Math.round((1 - price / regular) * 100)
  if (pct < MIN_DESCONTO_PCT) return { descartado: 'desconto_baixo' }

  const cat = classificar(item)
  if (cat === 'nao_beach') return { descartado: 'nao_beach_tennis' }
  if (!cat) return { descartado: 'fora_do_escopo' }

  return {
    ok: {
      item_id: item.itemId,
      user_product_id: item.userProductId ?? null,
      categoria: cat,
      name: (item.name ?? '').trim(),
      url: (item.offerUrl || item.url || '').trim(),
      image_url: item.imageUrl ?? null,
      price,
      regular_price: regular,
      discount_pct: pct,
      seller_name: item.sellerName ?? null,
      is_official_store: item.isOfficialStore === true,
      free_shipping: item.freeShipping === true,
      is_full: item.isFullDelivery === true,
      rating: typeof item.aggregateRating?.rating === 'number' ? item.aggregateRating.rating : null,
      promotion_type: item.promotionType ?? null,
      installment_text: item.installmentOptions?.[0]?.text ?? null,
    },
  }
}

export interface BuscaResultado {
  candidatos: AchadinhoCandidato[]
  vistos: number
  paginas: number
  creditos: number
  descartes: Record<MotivoDescarte, number>
  descartados: Array<{ motivo: MotivoDescarte; name: string; price: number | null; pct: number | null }>
  erros: string[]
}

const GECKO_URL = 'https://api.geckoapi.com.br/v1/extract'

async function fetchPlp(url: string, geckoKey: string): Promise<{ items: PlpItem[]; nextPageUrl: string | null } | { erro: string }> {
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    const ac = new AbortController()
    const t = setTimeout(() => ac.abort(), 30_000)
    try {
      const res = await fetch(GECKO_URL, {
        signal: ac.signal,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${geckoKey}` },
        body: JSON.stringify({ target: 'mercadolivre.com.br', type: 'plp', url }),
      })
      clearTimeout(t)
      if (res.status === 429) { await new Promise(r => setTimeout(r, 2000 * (tentativa + 1))); continue }
      if (!res.ok) return { erro: `gecko_${res.status}` }
      const body = await res.json() as { data?: { items?: PlpItem[]; nextPageUrl?: string | null } }
      return { items: body.data?.items ?? [], nextPageUrl: body.data?.nextPageUrl ?? null }
    } catch (e) {
      clearTimeout(t)
      if (tentativa === 2) return { erro: e instanceof Error ? e.message : String(e) }
    }
  }
  return { erro: 'gecko_429' }
}

// Busca `paginas` páginas (1 crédito cada, 48 itens por página) e devolve só os candidatos que passam nos filtros.
export async function buscarCandidatos(geckoKey: string, paginas = 3, delayMs = 1200): Promise<BuscaResultado> {
  const out: BuscaResultado = {
    candidatos: [], vistos: 0, paginas: 0, creditos: 0, erros: [], descartados: [],
    descartes: { sem_preco_ou_desconto: 0, desconto_baixo: 0, patrocinado: 0, sem_item_id: 0, fora_do_escopo: 0, nao_beach_tennis: 0 },
  }
  const vistosIds = new Set<string>()
  let url: string | null = ACHADINHOS_SEARCH_URL
  for (let p = 0; p < paginas && url; p++) {
    const r = await fetchPlp(url, geckoKey)
    out.creditos++
    if ('erro' in r) { out.erros.push(`pagina ${p + 1}: ${r.erro}`); break }
    out.paginas++
    for (const item of r.items) {
      out.vistos++
      const res = normalizarItem(item)
      if ('descartado' in res) {
        out.descartes[res.descartado]++
        if (out.descartados.length < 300) out.descartados.push({ motivo: res.descartado, name: item.name ?? '', price: item.price ?? null, pct: item.discountPercentage ?? null })
        continue
      }
      if (vistosIds.has(res.ok.item_id)) continue
      vistosIds.add(res.ok.item_id)
      out.candidatos.push(res.ok)
    }
    url = r.nextPageUrl
    if (url && p < paginas - 1) await new Promise(r => setTimeout(r, delayMs))
  }
  out.candidatos.sort((a, b) => b.discount_pct - a.discount_pct)
  return out
}

// Link do anúncio no ML SEM tag de afiliado. As regras do programa de Afiliados ML só aceitam links gerados nas
// ferramentas oficiais do ML (proibido montar/editar link ou gerar por método automatizado): aviso do ML em 2026-12-18.
// Os achadinhos vêm de busca automática, então nunca levam tag; se a URL já vier com matt_*, a tag é removida.
export function linkAnuncioMl(url: string): string {
  try {
    const u = new URL(url)
    for (const k of [...u.searchParams.keys()]) if (k.startsWith('matt_')) u.searchParams.delete(k)
    return u.toString()
  } catch {
    return url
  }
}
