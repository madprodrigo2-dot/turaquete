// Achadinhos para a home e para /achadinhos: lê a tabela `achadinhos` (preenchida pelo cron /api/cron/achadinhos), tira o
// que já está no catálogo e ordena por % de desconto calculado. Só servidor.
//   getAchadinhosTop()    -> carrossel da home: máx. 2 por marca/vendedor, top 20.
//   getAchadinhosTodos()  -> página /achadinhos: todos os ativos (sem limite por marca). Nas duas, anúncios muito parecidos
//                            vêm colapsados: só o mais barato de cada grupo (o usuário não vê os demais).
import { getSupabaseAdmin } from './supabase'
import { montarRanking, type CatalogoRaquete } from './achadinhos-ranking'
import type { AchadinhoCategoria } from './achadinhos'
import type { ReviewCard } from './achadinhos-reviews'
import { SECOES, DESCONTO_BADGE_MIN, type SecaoVitrine } from './achadinhos-curadoria'
import { haFixos } from './achadinhos-fixos'
import { destinoCompraAchadinho } from './compra'

// Destino direto do cartão (sem /ir/): anúncio limpo no HTML; link oficial do Gerador só após interação humana (BuyLink).
function destinos(url: unknown, linkOficial: unknown): { limpo: string; humano: string } {
  const d = typeof url === 'string' ? destinoCompraAchadinho({ url, link_oficial: typeof linkOficial === 'string' ? linkOficial : null }) : null
  return d ?? { limpo: '/achadinhos', humano: '/achadinhos' }
}

export interface AchadinhoCard {
  item_id: string
  categoria: AchadinhoCategoria
  name: string
  limpo: string           // anúncio no ML sem tag (href no HTML e para robôs)
  humano: string          // link do Gerador oficial (achadinhos.link_oficial) quando há; senão = limpo. Ver components/BuyLink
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
  // Vitrine curada (lib/achadinhos-curadoria.ts): título limpo, frase da Tury e se o desconto passou no filtro de credibilidade.
  titulo_curto: string | null
  blurb: string | null
  secao: SecaoVitrine | null
  desconto_credivel: boolean    // a tela só mostra preço riscado e selo de % quando true (e >= 30%)
  ficha_slug: string | null     // raquete com ficha publicada no Turaquete: o título leva à ficha (/raquetes/[slug])
}

export interface VitrineAchadinhos {
  secoes: Record<SecaoVitrine, AchadinhoCard[]>
  total: number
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
// Quem precisa de opiniões do ML: todos os candidatos à vitrine curada (a nota é filtro). Ordem (o limite por corrida corta
// o resto): quem já está na vitrine, acessórios, e raquetes mais perto de entrar (loja oficial, Full, vistas 2+ vezes).
export function alvoDeReviews(r: {
  categoria: string; discount_pct: number; is_official_store?: boolean | null; is_full?: boolean | null
  seen_count?: number | null; vitrine_secao?: string | null
}): { entra: boolean; prioridade: number } {
  if (r.vitrine_secao) return { entra: true, prioridade: 3 }
  if (r.categoria !== 'raquete') return { entra: true, prioridade: 2 }
  const p = 1 + (r.is_official_store ? 0.5 : 0) + (r.is_full ? 0.3 : 0) + ((r.seen_count ?? 0) >= 2 ? 0.1 : 0)
  return { entra: true, prioridade: p }
}
const IDADE_MAXIMA_DIAS = 3        // se o cron parar, dados com mais de 3 dias deixam de aparecer

// Marcas extras (não estão na tabela brands) que aparecem em achadinhos de bolas/overgrips/bolsas.
export const MARCAS_EXTRAS = ['Camewin', 'Wilson', 'Penalty', 'Odissey', 'Yonex', 'Titan', 'Head', 'Emit', 'Xcalante', 'Robin Soderling', 'Ramboo',
  'Zarsia', 'Noene', 'Pro Spin', 'Brasport', 'Pro Balls', 'Wave', 'Babolat', 'Pro Beach',
  'Alma']   // "Alma" sozinho = Alma Genius em títulos de acessórios ("Raqueteira ... Alma Preto")

type LinhaCatalogo = { name: string; nome_base: string | null; slug: string; affiliate_url: string | null; ml_url: string | null; brands: { name: string } | { name: string }[] | null }

async function carregarRanking(top: number, porMarca: number, colapsarSimilares: boolean): Promise<AchadinhoCard[]> {
  try {
    const sb = getSupabaseAdmin()
    const corte = new Date(Date.now() - IDADE_MAXIMA_DIAS * 86_400_000).toISOString()
    const { data: rows, error } = await sb.from('achadinhos').select('*').eq('ativo', true).gte('last_seen_at', corte)
    if (error || !rows || rows.length === 0) return []

    const { data: cr } = await sb.from('rackets').select('name, nome_base, slug, affiliate_url, ml_url, brands(name)')
    const catalogo: CatalogoRaquete[] = ((cr ?? []) as unknown as LinhaCatalogo[]).map(r => ({
      name: r.name, nome_base: r.nome_base, slug: r.slug, affiliate_url: r.affiliate_url, ml_url: r.ml_url,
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
      ...destinos(porId.get(c.item_id)?.url, porId.get(c.item_id)?.link_oficial),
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
      titulo_curto: null,
      blurb: null,
      secao: null,
      desconto_credivel: true,   // comportamento antigo (sem vitrine): sempre mostra o % calculado
      ficha_slug: null,
    }))
  } catch {
    return []
  }
}

async function lerOpinioes(sb: ReturnType<typeof getSupabaseAdmin>, ids: string[]) {
  const opinioes = new Map<string, { n_reviews: number; has_more: boolean; avg_rating: number | null; reviews: ReviewCard[] }>()
  for (let i = 0; i < ids.length; i += 200) {
    const { data: rv } = await sb.from('achadinho_reviews').select('item_id, n_reviews, has_more, avg_rating, reviews').in('item_id', ids.slice(i, i + 200))
    for (const x of rv ?? []) opinioes.set(x.item_id as string, { n_reviews: Number(x.n_reviews) || 0, has_more: x.has_more === true, avg_rating: x.avg_rating == null ? null : Number(x.avg_rating), reviews: Array.isArray(x.reviews) ? x.reviews as ReviewCard[] : [] })
  }
  return opinioes
}

// Vitrine curada gravada pelo cron (vitrine_secao/vitrine_rank). Só itens ativos e vistos nos últimos 3 dias.
export async function getVitrine(): Promise<VitrineAchadinhos> {
  const vazia: VitrineAchadinhos = { secoes: { raquete: [], raqueteira: [], overgrip: [], bola: [] }, total: 0 }
  try {
    const sb = getSupabaseAdmin()
    const corte = new Date(Date.now() - IDADE_MAXIMA_DIAS * 86_400_000).toISOString()
    const { data: rows, error } = await sb.from('achadinhos').select('*').not('vitrine_secao', 'is', null).eq('ativo', true)
      .gte('last_seen_at', corte).order('vitrine_rank', { ascending: true })
    if (error || !rows?.length) return vazia
    const opinioes = await lerOpinioes(sb, rows.map(r => r.item_id as string))
    for (const r of rows) {
      const secao = r.vitrine_secao as SecaoVitrine
      if (!SECOES.includes(secao)) continue
      const op = opinioes.get(r.item_id as string)
      vazia.secoes[secao].push({
        item_id: r.item_id, categoria: r.categoria, name: r.name, ...destinos(r.url, r.link_oficial), image_url: r.image_url ?? null,
        price: Number(r.price), regular_price: Number(r.regular_price), discount_pct: Number(r.discount_pct),
        last_seen_at: r.last_seen_at ?? '', first_seen_at: r.first_seen_at ?? '', is_official_store: r.is_official_store === true,
        free_shipping: r.free_shipping === true, is_full: r.is_full === true, seller_name: r.seller_name ?? null,
        // Mesma fonte da frase da Tury (notaDe em achadinhos-vitrine): nota da busca do ML; sem ela, a média das opiniões lidas.
        // Antes o cartão dizia "Ainda sem opiniões" quando a busca não trazia nota, enquanto a frase citava a média (2026-12-19).
        rating: r.rating != null ? Number(r.rating) : (op && op.n_reviews > 0 ? op.avg_rating : null), n_reviews: op?.n_reviews ?? 0, has_more: op?.has_more ?? false, reviews: op?.reviews ?? [],
        titulo_curto: r.titulo_curto ?? null, blurb: r.blurb ?? null, secao,
        // passou nos filtros da curadoria (inclui o de credibilidade do desconto); o selo só a partir de 30%
        desconto_credivel: Number(r.discount_pct) >= DESCONTO_BADGE_MIN,
        ficha_slug: r.categoria === 'raquete' ? (r.ficha_slug ?? null) : null,
      })
      vazia.total++
    }
    return vazia
  } catch {
    return vazia
  }
}

// Carrossel da home: a vitrine intercalada por seção (raqueteira, grip, bola, raqueteira...). Com menos de 4 itens na
// vitrine, volta ao ranking antigo (maior desconto), para a seção nunca sumir.
export function intercalarVitrine(v: VitrineAchadinhos): AchadinhoCard[] {
  const out: AchadinhoCard[] = []
  const max = Math.max(...SECOES.map(s => v.secoes[s].length))
  for (let i = 0; i < max; i++) for (const s of SECOES) { const it = v.secoes[s][i]; if (it) out.push(it) }
  return out
}

// Modo fixo (achadinhos.fixo, lib/achadinhos-fixos.ts): só os itens escolhidos à mão, nunca o ranking automático.
async function modoFixo(): Promise<boolean> {
  try { return await haFixos(getSupabaseAdmin()) } catch { return false }
}

export async function getAchadinhosTop(): Promise<AchadinhoCard[]> {
  const v = await getVitrine()
  if (v.total >= MINIMO_PARA_EXIBIR) return intercalarVitrine(v)
  if (await modoFixo()) return v.total ? intercalarVitrine(v) : []
  const r = await carregarRanking(TOP, POR_MARCA, true)
  return r.length < MINIMO_PARA_EXIBIR ? [] : r
}

export async function getAchadinhosTodos(): Promise<AchadinhoCard[]> {
  if (await modoFixo()) return intercalarVitrine(await getVitrine())
  return carregarRanking(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, true)
}
