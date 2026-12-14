// Opiniões de compradores do Mercado Livre para os achadinhos (GeckoAPI, tipo "review"): 1 crédito por anúncio (só a página 0,
// até 15 avaliações). O resultado fica em public.achadinho_reviews e só é consultado de novo após 15 dias (erro: após 1 dia).
// Regras (aprovadas): NÃO filtrar pela nota (a tela mostra as opiniões como vêm, ordenadas por utilidade), sempre dizer
// "no Mercado Livre" junto da nota. O `totalReviews` do GeckoAPI volta null: não usar.

import type { SupabaseClient } from '@supabase/supabase-js'

export interface ReviewML {
  reviewId?: string | null
  rating?: number | null
  title?: string | null
  comment?: string | null
  reviewDate?: string | null
  reviewDateIso?: string | null
  helpfulCount?: number | null
  media?: Array<{ type?: string | null; url?: string | null; variations?: Array<{ size?: string | null; url?: string | null }> | null }> | null
}

export interface RespostaReviews { reviews?: ReviewML[] | null; hasNextPage?: boolean | null }

// Uma opinião já no formato da tela (é o que vai para a coluna jsonb `reviews`).
export interface ReviewCard {
  rating: number
  date: string | null      // ISO (aaaa-mm-dd)
  helpful: number
  comment: string
  photo: string | null
}

export interface LinhaReviews {
  item_id: string
  fetched_at: string
  status: 'ok' | 'vazio' | 'erro'
  n_reviews: number
  has_more: boolean
  avg_rating: number | null
  reviews: ReviewCard[]
}

export const MAX_REVIEWS = 5
export const MAX_COMENTARIO = 400
export const REFRESCO_DIAS = 15        // aprovado: refresco a cada 15 dias (as opiniões mudam pouco)
export const RETENTAR_ERRO_DIAS = 1

const lados = (size: string | null | undefined): [number, number] | null => {
  const m = (size ?? '').match(/(\d+)\s*x\s*(\d+)/i)
  return m ? [Number(m[1]), Number(m[2])] : null
}
const FOTO_MIN_LADO = 120   // miniatura de ~60 px na tela (x2 em retina); o ML também manda 40x40/70x70/90x90, borradas demais

// Foto do comprador: a menor variação (lado >= 120 px) da primeira mídia que tem imagem (vídeos vêm com url null e sem variações).
function fotoDe(r: ReviewML): string | null {
  for (const m of r.media ?? []) {
    if (!m) continue
    const vars = (m.variations ?? []).filter(v => v?.url).map(v => ({ url: v.url as string, l: lados(v.size) }))
    const boas = vars.filter(v => v.l && Math.min(v.l[0], v.l[1]) >= FOTO_MIN_LADO).sort((a, b) => a.l![0] * a.l![1] - b.l![0] * b.l![1])
    if (boas.length) return boas[0].url
    if (m.url) return m.url
    if (vars.length) return vars[0].url
  }
  return null
}

function textoDe(r: ReviewML): string {
  const t = (r.comment ?? '').trim() || (r.title ?? '').trim()
  return t.length > MAX_COMENTARIO ? t.slice(0, MAX_COMENTARIO - 1).trimEnd() + '…' : t
}

// Até 5 opiniões: com texto primeiro, depois mais "útil", depois mais recente. Sem filtro por estrelas.
// `avg_rating` = média das notas lidas (todas as da página, não só as 5).
export function selecionarReviews(raw: RespostaReviews | null | undefined): { reviews: ReviewCard[]; n_reviews: number; has_more: boolean; avg_rating: number | null } {
  const todas = (raw?.reviews ?? []).filter(r => r && typeof r.rating === 'number' && r.rating >= 1 && r.rating <= 5)
  const notas = todas.map(r => r.rating as number)
  const avg = notas.length ? Math.round((notas.reduce((s, n) => s + n, 0) / notas.length) * 100) / 100 : null
  const cards = todas.map((r, i) => ({
    i,
    card: {
      rating: r.rating as number,
      date: /^\d{4}-\d{2}-\d{2}/.test(r.reviewDateIso ?? '') ? (r.reviewDateIso as string).slice(0, 10) : null,
      helpful: Math.max(0, Number(r.helpfulCount) || 0),
      comment: textoDe(r),
      photo: fotoDe(r),
    } satisfies ReviewCard,
  }))
  cards.sort((a, b) =>
    Number(b.card.comment !== '') - Number(a.card.comment !== '')
    || b.card.helpful - a.card.helpful
    || (b.card.date ?? '').localeCompare(a.card.date ?? '')
    || a.i - b.i)
  return { reviews: cards.slice(0, MAX_REVIEWS).map(c => c.card), n_reviews: todas.length, has_more: raw?.hasNextPage === true, avg_rating: avg }
}

// Precisa consultar de novo? Sem linha: sim. ok/vazio: após 15 dias. erro: após 1 dia.
export function precisaAtualizar(row: Pick<LinhaReviews, 'status' | 'fetched_at'> | null | undefined, agora: Date = new Date()): boolean {
  if (!row) return true
  const t = new Date(row.fetched_at).getTime()
  if (Number.isNaN(t)) return true
  const dias = row.status === 'erro' ? RETENTAR_ERRO_DIAS : REFRESCO_DIAS
  return agora.getTime() - t >= dias * 86_400_000
}

const GECKO_URL = 'https://api.geckoapi.com.br/v1/extract'

// Consulta as opiniões (1 crédito por chamada que chega ao GeckoAPI). Devolve:
//   { ok: true, data }     resposta 200 (data pode vir sem reviews = anúncio sem opiniões)
//   { ok: true, data: null } notFound (anúncio sem página de opiniões): tratado como "vazio"
//   { ok: false }          5xx, timeout ou 429 persistente: o cron grava "erro" e tenta de novo no dia seguinte.
// `hasta` (epoch ms): não começa uma nova tentativa depois desse prazo.
export async function buscarReviews(url: string, geckoKey: string, opts: { hasta?: number; timeoutMs?: number } = {}):
  Promise<{ ok: true; data: RespostaReviews | null; chamadas: number } | { ok: false; motivo: string; chamadas: number }> {
  const clean = url.split('#')[0].split('?')[0]
  let chamadas = 0
  let motivo = 'sem resposta'
  for (let t = 0; t < 2; t++) {
    if (t > 0 && opts.hasta && Date.now() > opts.hasta) break
    const ac = new AbortController()
    const to = setTimeout(() => ac.abort(), opts.timeoutMs ?? 20_000)
    try {
      chamadas++
      const res = await fetch(GECKO_URL, {
        signal: ac.signal, method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${geckoKey}` },
        body: JSON.stringify({ target: 'mercadolivre.com.br', type: 'review', url: clean, page: 0 }),
      })
      clearTimeout(to)
      if (res.status === 429) { motivo = 'http 429'; await new Promise(r => setTimeout(r, 2000 * (t + 1))); continue }
      const body = await res.json().catch(() => null) as { data?: RespostaReviews | null; notFound?: boolean } | null
      if (body?.notFound) return { ok: true, data: null, chamadas }
      if (!res.ok) return { ok: false, motivo: `http ${res.status}`, chamadas }
      return { ok: true, data: body?.data ?? null, chamadas }
    } catch (e) {
      clearTimeout(to)
      motivo = e instanceof Error && e.name === 'AbortError' ? 'timeout' : 'falha de rede'
    }
  }
  return { ok: false, motivo, chamadas }
}

// Linha a gravar a partir do resultado da consulta. Num erro de refresco, mantém as opiniões que já tínhamos (a tela segue
// mostrando-as) e marca "erro" para tentar de novo no dia seguinte.
export function linhaDeResultado(
  item_id: string, r: Awaited<ReturnType<typeof buscarReviews>>, quando: string,
  anterior?: Pick<LinhaReviews, 'n_reviews' | 'has_more' | 'avg_rating' | 'reviews'> | null,
): LinhaReviews {
  if (!r.ok) {
    const a = anterior && anterior.n_reviews > 0 ? anterior : null
    return { item_id, fetched_at: quando, status: 'erro', n_reviews: a?.n_reviews ?? 0, has_more: a?.has_more ?? false, avg_rating: a?.avg_rating ?? null, reviews: a?.reviews ?? [] }
  }
  const s = selecionarReviews(r.data)
  return { item_id, fetched_at: quando, status: s.n_reviews > 0 ? 'ok' : 'vazio', ...s }
}

export interface ResumoReviews { consultados: number; creditos: number; ok: number; vazio: number; erro: number; pendentes: number; erroGravar: string | null }

// Atualiza as opiniões dos achadinhos que precisam (sem linha, ok/vazio com 15+ dias, erro com 1+ dia), por `prioridade` (maior
// primeiro; candidatos à vitrine) e depois do maior desconto para o menor. `limite` = máx. de anúncios por corrida; `hasta` (epoch ms) = não começa consulta nova depois disso (orçamento da função).
// `sb` = cliente service_role (writes sempre com a chave admin; a tabela não tem policies).
export async function atualizarReviews(
  sb: SupabaseClient,
  itens: Array<{ item_id: string; url: string; discount_pct: number; prioridade?: number }>,
  geckoKey: string,
  opts: { limite?: number; pausaMs?: number; hasta?: number; agora?: Date } = {},
): Promise<ResumoReviews> {
  const resumo: ResumoReviews = { consultados: 0, creditos: 0, ok: 0, vazio: 0, erro: 0, pendentes: 0, erroGravar: null }
  if (itens.length === 0) return resumo
  const { data: existentes, error } = await sb.from('achadinho_reviews').select('*').in('item_id', itens.map(i => i.item_id))
  if (error) { resumo.erroGravar = String(error.message ?? error); return resumo }
  const porId = new Map(((existentes ?? []) as LinhaReviews[]).map(e => [e.item_id, e]))
  const agora = opts.agora ?? new Date()
  const alvo = [...itens].sort((a, b) => (b.prioridade ?? 0) - (a.prioridade ?? 0) || b.discount_pct - a.discount_pct).filter(i => precisaAtualizar(porId.get(i.item_id), agora))
  const limite = opts.limite ?? 40
  for (const it of alvo) {
    if (resumo.consultados >= limite || (opts.hasta && Date.now() > opts.hasta)) { resumo.pendentes++; continue }
    if (resumo.consultados > 0) await new Promise(r => setTimeout(r, opts.pausaMs ?? 1200))
    const r = await buscarReviews(it.url, geckoKey, { hasta: opts.hasta })
    resumo.consultados++
    resumo.creditos += r.chamadas
    const linha = linhaDeResultado(it.item_id, r, new Date().toISOString(), porId.get(it.item_id))
    resumo[linha.status]++
    const { error: e } = await sb.from('achadinho_reviews').upsert(linha, { onConflict: 'item_id' })
    if (e) { resumo.erroGravar = String(e.message ?? e); break }
  }
  return resumo
}
