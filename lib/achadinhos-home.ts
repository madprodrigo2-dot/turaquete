// Achadinhos para a home e para /achadinhos: lê a tabela `achadinhos` (preenchida pelo cron /api/cron/achadinhos), tira o
// que já está no catálogo e ordena por % de desconto calculado. Só servidor.
//   getAchadinhosTop()    -> carrossel da home: máx. 2 por marca/vendedor, top 20.
//   getAchadinhosTodos()  -> página /achadinhos: todos os ativos (sem limite por marca). Nas duas, anúncios muito parecidos
//                            vêm colapsados: só o mais barato de cada grupo (o usuário não vê os demais).
import { getSupabaseAdmin } from './supabase'
import { montarRanking, type CatalogoRaquete } from './achadinhos-ranking'
import type { AchadinhoCategoria } from './achadinhos'
import type { ReviewCard } from './achadinhos-reviews'

export interface AchadinhoCard {
  item_id: string
  categoria: AchadinhoCategoria
  name: string
  href: string            // rota de clique própria (/ir/achadinho/[item_id]): registra o clique e redireciona ao anúncio no ML
  image_url: string | null
  price: number
  regular_price: number
  discount_pct: number
  last_seen_at: string
  first_seen_at: string
  is_official_store: boolean
  free_shipping: boolean
  is_full: boolean
  seller_name: string | null   // usado para detectar anúncios parecidos (regra C)
  // Opiniões no Mercado Livre: nota da busca do ML (achadinhos.rating) + até 5 opiniões guardadas em achadinho_reviews.
  rating: number | null
  n_reviews: number            // opiniões lidas (página 0 do ML, até 15); 0 = sem linha ou sem opiniões
  has_more: boolean            // o ML tem mais páginas: a tela mostra "15+"
  reviews: ReviewCard[]
}

const TOP = 20
const POR_MARCA = 2
const MINIMO_PARA_EXIBIR = 4       // com menos que isso a seção da home some
// Critério BASE de inclusão (não é filtro do usuário): desconto >= 30%, de qualquer vendedor (loja oficial é filtro opcional na página). O cron continua coletando >= 20% de
// qualquer vendedor (a coleta fica larga; o critério vale na hora de exibir e pode mudar sem recoletar).
export const DESCONTO_BASE_MIN = 30
export function atendeCriterioBase(r: { discount_pct: number }): boolean {
  return r.discount_pct >= DESCONTO_BASE_MIN
}
const IDADE_MAXIMA_DIAS = 3        // se o cron parar, dados com mais de 3 dias deixam de aparecer

// Marcas extras (não estão na tabela brands) que aparecem em achadinhos de bolas/overgrips/bolsas.
const MARCAS_EXTRAS = ['Camewin', 'Wilson', 'Penalty', 'Odissey', 'Yonex', 'Titan', 'Head', 'Emit', 'Xcalante', 'Robin Soderling', 'Ramboo']

type LinhaCatalogo = { name: string; nome_base: string | null; slug: string; affiliate_url: string | null; brands: { name: string } | { name: string }[] | null }

async function carregarRanking(top: number, porMarca: number, colapsarSimilares: boolean): Promise<AchadinhoCard[]> {
  try {
    const sb = getSupabaseAdmin()
    const corte = new Date(Date.now() - IDADE_MAXIMA_DIAS * 86_400_000).toISOString()
    const { data: rows, error } = await sb.from('achadinhos').select('*').eq('ativo', true).gte('last_seen_at', corte)
    if (error || !rows || rows.length === 0) return []

    const { data: cr } = await sb.from('rackets').select('name, nome_base, slug, affiliate_url, brands(name)')
    const catalogo: CatalogoRaquete[] = ((cr ?? []) as unknown as LinhaCatalogo[]).map(r => ({
      name: r.name, nome_base: r.nome_base, slug: r.slug, affiliate_url: r.affiliate_url,
      brand: (Array.isArray(r.brands) ? r.brands[0]?.name : r.brands?.name) ?? null,
    }))
    const { data: br } = await sb.from('brands').select('name')
    const marcas = [...new Set([...(br ?? []).map((b: { name: string }) => b.name), ...MARCAS_EXTRAS])]

    const base = rows.filter(r => atendeCriterioBase({ discount_pct: Number(r.discount_pct) }))
    if (base.length === 0) return []
    const cands = base.map(r => ({ ...r, price: Number(r.price), regular_price: Number(r.regular_price), rating: r.rating == null ? null : Number(r.rating) }))
    const { ranking } = montarRanking(cands as never, catalogo, marcas, { top, porMarca, colapsarSimilares })
    const porId = new Map(rows.map(r => [r.item_id as string, r]))
    // Opiniões: lidas só para os do ranking. Se a tabela falhar (ou não existir), os cartões saem sem opiniões.
    const opinioes = new Map<string, { n_reviews: number; has_more: boolean; reviews: ReviewCard[] }>()
    const idsRanking = ranking.map(c => c.item_id)
    for (let i = 0; i < idsRanking.length; i += 200) {
      const { data: rv } = await sb.from('achadinho_reviews').select('item_id, n_reviews, has_more, reviews').in('item_id', idsRanking.slice(i, i + 200))
      for (const x of rv ?? []) opinioes.set(x.item_id as string, { n_reviews: Number(x.n_reviews) || 0, has_more: x.has_more === true, reviews: Array.isArray(x.reviews) ? x.reviews as ReviewCard[] : [] })
    }
    return ranking.map(c => ({
      item_id: c.item_id,
      categoria: c.categoria,
      name: c.name,
      href: `/ir/achadinho/${c.item_id}`,
      image_url: c.image_url,
      price: c.price,
      regular_price: c.regular_price,
      discount_pct: c.discount_pct,
      last_seen_at: (porId.get(c.item_id)?.last_seen_at as string) ?? '',
      first_seen_at: (porId.get(c.item_id)?.first_seen_at as string) ?? '',
      is_official_store: c.is_official_store === true,
      free_shipping: c.free_shipping === true,
      is_full: c.is_full === true,
      seller_name: c.seller_name ?? null,
      rating: porId.get(c.item_id)?.rating == null ? null : Number(porId.get(c.item_id)?.rating),
      n_reviews: opinioes.get(c.item_id)?.n_reviews ?? 0,
      has_more: opinioes.get(c.item_id)?.has_more ?? false,
      reviews: opinioes.get(c.item_id)?.reviews ?? [],
    }))
  } catch {
    return []
  }
}

export async function getAchadinhosTop(): Promise<AchadinhoCard[]> {
  const r = await carregarRanking(TOP, POR_MARCA, true)
  return r.length < MINIMO_PARA_EXIBIR ? [] : r
}

export async function getAchadinhosTodos(): Promise<AchadinhoCard[]> {
  return carregarRanking(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, true)
}
