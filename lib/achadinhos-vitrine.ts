// IO da vitrine curada dos achadinhos (chamado pelo cron /api/cron/achadinhos e por scripts/achadinhos-vitrine-preview.ts).
// Lê achadinhos + achadinho_reviews + achadinho_clicks, monta a vitrine (lib/achadinhos-curadoria.ts, puro), grava vitrine_*,
// titulo_curto e as frases da Tury (lib/achadinhos-blurb.ts). Fail-safe: se o cálculo falhar, nada é gravado (a vitrine
// anterior continua). `dry: true` calcula tudo (inclusive as frases, se `blurbsNoDry`) e não grava.
import type { SupabaseClient } from '@supabase/supabase-js'
import Anthropic from '@anthropic-ai/sdk'
import { montarVitrine, noTercoMaisBarato, notaDe, type ItemCuradoria, type ResultadoVitrine, type SecaoVitrine } from './achadinhos-curadoria'
import { tituloCurto } from './achadinhos-titulo'
import { gerarBlurb, hashFatos, type FatosBlurb } from './achadinhos-blurb'
import { MARCAS_EXTRAS } from './achadinhos-home'
import { PRICING } from './agent/pricing'

export const IDADE_MAXIMA_DIAS = 3
export const BLURBS_POR_CORRIDA = 10

export interface ResumoVitrine {
  porSecao: Record<SecaoVitrine, number>
  cortes: ResultadoVitrine['cortes']
  avaliados: number
  entraram: number
  sairam: number
  blurbs: { gerados: number; falhas: number; pendentes: number }
  exemplos: Array<{ secao: SecaoVitrine; rank: number; name: string; titulo: string; blurb: string | null; score: number }>
  dry: boolean
}

export async function marcasConhecidas(sb: SupabaseClient): Promise<string[]> {
  const { data } = await sb.from('brands').select('name')
  return [...new Set([...(data ?? []).map((b: { name: string }) => b.name), ...MARCAS_EXTRAS])]
}

export async function atualizarVitrine(
  sb: SupabaseClient,
  opts: { dry?: boolean; blurbsNoDry?: boolean; hasta?: number; anthropicKey?: string; limiteBlurbs?: number } = {},
): Promise<ResumoVitrine> {
  const corte = new Date(Date.now() - IDADE_MAXIMA_DIAS * 86_400_000).toISOString()
  // Ativos recentes + quem está na vitrine agora (mesmo velho/inativo: precisa sair).
  const { data: rows, error } = await sb.from('achadinhos').select('*').or(`and(ativo.eq.true,last_seen_at.gte.${corte}),vitrine_secao.not.is.null`)
  if (error) throw new Error(`achadinhos: ${error.message}`)
  const linhas = rows ?? []
  const ids = linhas.map(r => r.item_id as string)

  const reviews = new Map<string, { n: number; avg: number | null; mais: boolean }>()
  for (let i = 0; i < ids.length; i += 200) {
    const { data: rv, error: e } = await sb.from('achadinho_reviews').select('item_id, n_reviews, avg_rating, has_more').in('item_id', ids.slice(i, i + 200))
    if (e) throw new Error(`achadinho_reviews: ${e.message}`)
    for (const x of rv ?? []) reviews.set(x.item_id as string, { n: Number(x.n_reviews) || 0, avg: x.avg_rating == null ? null : Number(x.avg_rating), mais: x.has_more === true })
  }
  const desde30 = new Date(Date.now() - 30 * 86_400_000).toISOString()
  const { data: cl, error: ce } = await sb.from('achadinho_clicks').select('item_id').eq('is_test', false).gte('created_at', desde30).limit(10000)
  if (ce) throw new Error(`achadinho_clicks: ${ce.message}`)
  const cliques = new Map<string, number>()
  for (const c of cl ?? []) cliques.set(c.item_id as string, (cliques.get(c.item_id as string) ?? 0) + 1)

  const marcas = await marcasConhecidas(sb)
  const porId = new Map(linhas.map(r => [r.item_id as string, r]))
  const items: ItemCuradoria[] = linhas.map(r => {
    const rv = reviews.get(r.item_id as string)
    return {
      item_id: r.item_id, categoria: r.categoria, name: r.name, price: Number(r.price), regular_price: Number(r.regular_price),
      discount_pct: Number(r.discount_pct), seller_name: r.seller_name ?? null, is_official_store: r.is_official_store === true,
      is_full: r.is_full === true, rating: r.rating == null ? null : Number(r.rating), seen_count: Number(r.seen_count) || 0,
      ativo: r.ativo === true && new Date(r.last_seen_at).getTime() >= Date.parse(corte), image_url: r.image_url ?? null, image_hash: r.image_hash ?? null,
      image_sig: r.image_sig ?? null, n_reviews: rv ? rv.n : null, avg_rating: rv?.avg ?? null,
      cliques30d: cliques.get(r.item_id as string) ?? 0, vitrine_secao: r.vitrine_secao ?? null,
    }
  })

  const res = montarVitrine(items, marcas)

  // Fatos e títulos (código). Frases: só para quem entrou ou cujos fatos mudaram, máx. N por corrida, dentro do prazo.
  const precosCat = new Map<string, number[]>()
  for (const it of items) if (it.ativo) { if (!precosCat.has(it.categoria)) precosCat.set(it.categoria, []); precosCat.get(it.categoria)!.push(it.price) }
  const planos = res.vitrine.map(v => {
    const row = porId.get(v.item.item_id)!
    const titulo = tituloCurto(v.item.name, marcas)
    const rv = reviews.get(v.item.item_id)
    const marca = titulo.includes(' · ') ? titulo.split(' · ')[0] : null
    const qtd = titulo.match(/\((\d+) un\.\)$/)
    const nota = notaDe(v.item)
    const fatos: FatosBlurb = {
      categoria: v.secao, produto: titulo.replace(/^.* · /, '').replace(/ \(\d+ un\.\)$/, ''), marca,
      quantidade: qtd ? Number(qtd[1]) : null,
      nota_ml: nota == null ? null : Math.round(nota * 10) / 10,
      opinioes_ml: rv && rv.n > 0 ? rv.n : null,
      opinioes_ml_mais: rv?.mais === true,
      preco_no_terco_mais_barato: noTercoMaisBarato(v.item.price, precosCat.get(v.item.categoria) ?? []),
      loja_oficial: v.item.is_official_store, envio_full: v.item.is_full,
    }
    const hash = hashFatos(fatos)
    const precisaBlurb = !row.blurb || row.blurb_facts_hash !== hash
    return { v, row, titulo, fatos, hash, precisaBlurb, blurb: (row.blurb as string | null) ?? null }
  })

  const blurbs = { gerados: 0, falhas: 0, pendentes: 0 }
  const gerar = !opts.dry || opts.blurbsNoDry
  const key = opts.anthropicKey ?? process.env.ANTHROPIC_API_KEY
  const client = gerar && key ? new Anthropic({ apiKey: key }) : null
  const limite = opts.limiteBlurbs ?? BLURBS_POR_CORRIDA
  const novosBlurbs = new Map<string, { texto: string | null }>()
  for (const p of planos) {
    if (!p.precisaBlurb) continue
    if (!client || blurbs.gerados + blurbs.falhas >= limite || (opts.hasta && Date.now() > opts.hasta)) { blurbs.pendentes++; continue }
    const g = await gerarBlurb(client, PRICING.model, p.fatos, marcas, { timeoutMs: 12_000 })
    if (g.texto) blurbs.gerados++
    else blurbs.falhas++
    novosBlurbs.set(p.v.item.item_id, { texto: g.texto })
  }

  if (!opts.dry) {
    const agora = new Date().toISOString()
    for (const p of planos) {
      const nb = novosBlurbs.get(p.v.item.item_id)
      const upd: Record<string, unknown> = {
        vitrine_secao: p.v.secao, vitrine_rank: p.v.rank, curadoria_score: p.v.score, titulo_curto: p.titulo,
        vitrine_desde: p.row.vitrine_secao === p.v.secao && p.row.vitrine_desde ? p.row.vitrine_desde : agora,
      }
      // Frase nova (ou null se falhou: melhor sem frase do que uma frase com fatos velhos).
      if (nb) Object.assign(upd, { blurb: nb.texto, blurb_facts_hash: nb.texto ? p.hash : null, blurb_at: agora })
      const { error: e } = await sb.from('achadinhos').update(upd).eq('item_id', p.v.item.item_id)
      if (e) throw new Error(`gravar vitrine: ${e.message}`)
    }
    if (res.sairam.length) {
      const { error: e } = await sb.from('achadinhos').update({ vitrine_secao: null, vitrine_rank: null, vitrine_desde: null }).in('item_id', res.sairam)
      if (e) throw new Error(`limpar vitrine: ${e.message}`)
    }
  }

  return {
    porSecao: res.porSecao, cortes: res.cortes, avaliados: items.length,
    entraram: res.entraram.length, sairam: res.sairam.length, blurbs, dry: !!opts.dry,
    exemplos: planos.map(p => ({
      secao: p.v.secao, rank: p.v.rank, name: p.v.item.name, titulo: p.titulo, score: p.v.score,
      blurb: novosBlurbs.has(p.v.item.item_id) ? novosBlurbs.get(p.v.item.item_id)!.texto : p.blurb,
    })),
  }
}
