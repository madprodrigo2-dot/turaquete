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
import { criarMatcherMarcas } from './achadinhos-marcas'
import { jaNoCatalogo, type CatalogoRaquete } from './achadinhos-ranking'
import { tokensModelo } from './achadinhos-similares'
import { haFixos, montarVitrineFixa } from './achadinhos-fixos'

type FichaCatalogo = CatalogoRaquete & {
  weight_g: number | null; face_material: string | null; core: string | null
  notas: { potencia: number | null; controle: number | null; conforto: number | null }
}
type LinhaRacket = {
  name: string; nome_base: string | null; slug: string; affiliate_url: string | null; ml_url: string | null; weight_g: number | null
  face_material: string | null; core: string | null; brands: { name: string } | { name: string }[] | null
  racket_insights: { power: number | null; control: number | null; comfort: number | null } | Array<{ power: number | null; control: number | null; comfort: number | null }> | null
}

const anos = (s: string) => new Set(s.match(/(?<!\d)20[1-3]\d(?!\d)/g) ?? [])
export function anoConflita(tituloAnuncio: string, fichaTexto: string): boolean {
  const a = anos(tituloAnuncio)
  const f = anos(fichaTexto)
  return a.size > 0 && f.size > 0 && ![...a].some(x => f.has(x))
}

// Para LIGAR à ficha a regra é mais estrita que jaNoCatalogo (que só exclui): além do ano, toda palavra de modelo do anúncio
// precisa estar no nome/slug da ficha ("Jaws Tour" não liga à ficha "Tour"). Na dúvida, o cartão fica sem ficha.
// Adjetivos de anúncio que não identificam o modelo.
const DESCRITIVAS = new Set(['equilibrada', 'equilibrado', 'macia', 'macio', 'resistente', 'iniciantes', 'intermediario', 'avancado',
  'unissex', 'masculina', 'feminina', 'adulto', 'esportiva', 'treino', 'lazer'])
export function fichaConfere(tituloAnuncio: string, ficha: Pick<CatalogoRaquete, 'name' | 'nome_base' | 'slug' | 'brand'>): boolean {
  const texto = `${ficha.name} ${ficha.nome_base ?? ''} ${ficha.slug} ${ficha.brand ?? ''}`
  if (anoConflita(tituloAnuncio, texto)) return false
  const daFicha = new Set(texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['’]/g, '').split(/[^a-z0-9]+/).filter(Boolean))
  const doAnuncio = [...tokensModelo(tituloAnuncio)].filter(t => !/^\d+(mm|cm|g)?$/.test(t) && t.length > 1 && !DESCRITIVAS.has(t))
  return doAnuncio.length > 0 && doAnuncio.every(t => daFicha.has(t))
}

// Raquetes PUBLICADAS do catálogo (só essas têm ficha que abre): para ligar o achadinho à ficha e dar fatos à frase da Tury.
async function carregarCatalogo(sb: SupabaseClient): Promise<FichaCatalogo[]> {
  const { data, error } = await sb.from('rackets')
    .select('name, nome_base, slug, affiliate_url, ml_url, weight_g, face_material, core, brands(name), racket_insights(power, control, comfort)')
    .eq('publicada', true)
  if (error) throw new Error(`rackets: ${error.message}`)
  const num = (x: unknown) => (x == null || !Number.isFinite(Number(x)) ? null : Number(x))
  return ((data ?? []) as unknown as LinhaRacket[]).map(r => {
    const ins = Array.isArray(r.racket_insights) ? r.racket_insights[0] : r.racket_insights
    return {
      name: r.name, nome_base: r.nome_base, slug: r.slug, affiliate_url: r.affiliate_url, ml_url: r.ml_url,
      brand: (Array.isArray(r.brands) ? r.brands[0]?.name : r.brands?.name) ?? null,
      weight_g: num(r.weight_g), face_material: r.face_material ?? null, core: r.core ?? null,
      notas: { potencia: num(ins?.power), controle: num(ins?.control), conforto: num(ins?.comfort) },
    }
  })
}

export const IDADE_MAXIMA_DIAS = 3
export const BLURBS_POR_CORRIDA = 10

export interface ResumoVitrine {
  porSecao: Record<SecaoVitrine, number>
  cortes: ResultadoVitrine['cortes']
  avaliados: number
  entraram: number
  sairam: number
  blurbs: { gerados: number; falhas: number; pendentes: number }
  cortesPorSecao: ResultadoVitrine['cortesPorSecao']
  exemplos: Array<{ secao: SecaoVitrine; rank: number; name: string; titulo: string; blurb: string | null; score: number; ficha_slug: string | null }>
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
  // Modo fixo (achadinhos.fixo): a vitrine é a lista escolhida à mão, sem ranking automático (lib/achadinhos-fixos.ts).
  const fixos = await haFixos(sb)
  // Ativos recentes (ou os fixos) + quem está na vitrine agora (mesmo velho/inativo: precisa sair).
  const { data: rows, error } = await sb.from('achadinhos').select('*').or(fixos
    ? 'fixo.eq.true,vitrine_secao.not.is.null'
    : `and(ativo.eq.true,last_seen_at.gte.${corte}),vitrine_secao.not.is.null`)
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
  const { data: marcasCat, error: me } = await sb.from('brands').select('name, slug')
  if (me) throw new Error(`brands: ${me.message}`)
  const matcher = criarMatcherMarcas(marcasCat ?? [])
  const catalogo = await carregarCatalogo(sb)
  const fichaDe = new Map<string, FichaCatalogo>()
  for (const r of linhas) {
    if (r.categoria !== 'raquete') continue
    const hit = jaNoCatalogo({ name: r.name, url: r.url ?? '', item_id: r.item_id, user_product_id: r.user_product_id ?? null }, catalogo)
    // Ano no título diferente do ano da ficha (ex.: anúncio "Jaws 2023" x ficha "Jaws Pro 2025"): não liga, seria outra versão.
    if (hit && fichaConfere(r.name as string, hit)) fichaDe.set(r.item_id as string, hit as FichaCatalogo)
  }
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
      fixo: r.fixo === true, fixo_rank: r.fixo_rank == null ? null : Number(r.fixo_rank),
      ...(r.categoria === 'raquete'
        ? { marca_catalogo: matcher.marcaDe(r.name, r.seller_name) !== null, ficha_slug: fichaDe.get(r.item_id as string)?.slug ?? null }
        : {}),
    }
  })

  const res = fixos ? montarVitrineFixa(items) : montarVitrine(items, marcas)

  // Fatos e títulos (código). Frases: só para quem entrou ou cujos fatos mudaram, máx. N por corrida, dentro do prazo.
  const precosCat = new Map<string, number[]>()
  for (const it of items) if (it.ativo) { if (!precosCat.has(it.categoria)) precosCat.set(it.categoria, []); precosCat.get(it.categoria)!.push(it.price) }
  const planos = res.vitrine.map(v => {
    const row = porId.get(v.item.item_id)!
    const titulo = tituloCurto(v.item.name, marcas, v.item.categoria)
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
    const ficha = fichaDe.get(v.item.item_id)
    if (v.secao === 'raquete' && ficha) {
      fatos.ficha_turaquete = { peso_g: ficha.weight_g, face: ficha.face_material, nucleo: ficha.core, notas_0_a_10: ficha.notas }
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
        ficha_slug: p.v.item.ficha_slug ?? null,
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
    porSecao: res.porSecao, cortes: res.cortes, cortesPorSecao: res.cortesPorSecao, avaliados: items.length,
    entraram: res.entraram.length, sairam: res.sairam.length, blurbs, dry: !!opts.dry,
    exemplos: planos.map(p => ({
      secao: p.v.secao, rank: p.v.rank, name: p.v.item.name, titulo: p.titulo, score: p.v.score, ficha_slug: p.v.item.ficha_slug ?? null,
      blurb: novosBlurbs.has(p.v.item.item_id) ? novosBlurbs.get(p.v.item.item_id)!.texto : p.blurb,
    })),
  }
}
