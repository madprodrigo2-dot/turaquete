// Vitrine curada dos achadinhos: o CÓDIGO escolhe o que aparece em /achadinhos e no carrossel da home, sem revisão manual.
// Puro (sem IO): o cron lê as linhas, chama montarVitrine() e grava vitrine_* (ver lib/achadinhos-vitrine.ts).
//
//   1. Filtros (gates): nota boa no ML (com opiniões) OU, sem opiniões ainda, loja oficial / Full / preço no terço mais barato
//      (com nota da busca >= 4,0 se houver); visto em 2+ corridas (loja oficial: 1 basta); desconto crível. Raquetes só de marcas
//      do catálogo (tabela brands); a que já tem ficha no Turaquete ganha um bônus e o cartão leva à ficha (2026-12-16).
//      Itens sem opiniões levam uma penalidade na pontuação: os com opiniões vêm primeiro.
//   2. Pontuação: nota ajustada pelo nº de opiniões (bayesiana) + preço vs. mediana REAL da categoria (não vs. a referência
//      do ML) + confiança (loja oficial, Full) + cliques próprios dos últimos 30 dias.
//   3. Seções e cupos: 12 raqueteiras, 9 grips/overgrips, 9 bolas; máx. 3 por marca em cada seção; anúncios muito parecidos
//      colapsados (fica o mais barato).
//   4. Histerese: quem já está na vitrine fica enquanto estiver entre os (cupo + 3) primeiros da seção e passar nos filtros.
//      Assim a vitrine não "pisca" de uma corrida para a outra.
import { agruparSimilares } from './achadinhos-similares'
import { chaveMarca } from './achadinhos-ranking'
import type { AchadinhoCategoria } from './achadinhos'

export type SecaoVitrine = 'raquete' | 'raqueteira' | 'overgrip' | 'bola'
export const SECOES: SecaoVitrine[] = ['raquete', 'raqueteira', 'overgrip', 'bola']
// 2026-12-14: 6/4/4 e 2 por marca deixavam a vitrine com 14 itens, pouco (pedido do Rodrigo: ~30)
// 2026-12-16: raquetes de volta (pedido do Rodrigo), 6 com no máx. 2 por marca.
export const CUPOS: Record<SecaoVitrine, number> = { raquete: 6, raqueteira: 12, overgrip: 9, bola: 9 }
export const POR_MARCA_SECAO: Record<SecaoVitrine, number> = { raquete: 2, raqueteira: 3, overgrip: 3, bola: 3 }
export const POR_MARCA = 3   // acessórios (ver POR_MARCA_SECAO)
export const FOLGA_HISTERESE = 3

// Filtros
export const NOTA_MIN = 4.0
export const OPINIOES_MIN = 2
export const NOTA_MIN_OFICIAL = 4.0
export const VISTO_MIN = 2
export const REF_MAX_VS_MEDIANA = 1.8      // referência > 1,8x a mediana de preço da categoria = referência inflada...
export const DESCONTO_MAX_NAO_OFICIAL = 60 // ...e acima de 60% de desconto fora de loja oficial também não é crível
export const DESCONTO_BADGE_MIN = 30       // a tela só mostra o selo de desconto a partir disto (e só se passou nos filtros)

// Pontuação (soma dos pesos = 1)
export const PESOS = { nota: 0.45, preco: 0.2, confianca: 0.15, cliques: 0.2 }
export const BAYES_M = 5        // "opiniões fantasmas" com a nota a priori: poucas opiniões puxam para a média
export const BAYES_PRIOR = 4.5
export const PENALIDADE_SEM_OPINIOES = 0.25   // sem opiniões lidas: entra (se passar nos filtros), mas atrás dos avaliados
export const CLIQUES_SATURA = 10
export const BONUS_CATALOGO = 0.05   // raquete que já tem ficha publicada no Turaquete (o cartão leva à nossa análise)

export interface ItemCuradoria {
  fixo?: boolean              // achadinho fixo (lista escolhida à mão, lib/achadinhos-fixos.ts)
  fixo_rank?: number | null
  item_id: string
  categoria: AchadinhoCategoria
  name: string
  price: number
  regular_price: number
  discount_pct: number
  seller_name: string | null
  is_official_store: boolean
  is_full: boolean
  rating: number | null        // nota da busca do ML (achadinhos.rating)
  seen_count: number
  ativo: boolean
  image_url: string | null
  image_hash?: string | null
  image_sig?: string | null
  n_reviews: number | null     // opiniões lidas em achadinho_reviews; null = ainda sem linha (não consultado)
  avg_rating: number | null    // média das opiniões lidas
  cliques30d: number
  vitrine_secao: string | null // seção atual (antes desta corrida)
  marca_catalogo?: boolean     // raquete: a marca está na tabela brands (false = fora)
  ficha_slug?: string | null   // raquete: slug da ficha publicada no Turaquete que casa com o anúncio
}

export type MotivoCorte =
  | 'raquete_fora_catalogo' | 'inativo' | 'poucas_vezes' | 'desconto_alto' | 'desconto_inflado' | 'sem_opinioes' | 'nota'

export const MOTIVOS: MotivoCorte[] = ['raquete_fora_catalogo', 'inativo', 'poucas_vezes', 'desconto_alto', 'desconto_inflado', 'sem_opinioes', 'nota']

export function notaDe(it: Pick<ItemCuradoria, 'rating' | 'avg_rating'>): number | null {
  return it.rating ?? it.avg_rating ?? null
}

export function mediana(xs: number[]): number | null {
  const v = xs.filter(x => Number.isFinite(x)).sort((a, b) => a - b)
  if (v.length === 0) return null
  const m = Math.floor(v.length / 2)
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2
}

// Mediana do preço ATUAL dos itens ativos de cada categoria.
export function medianasPorCategoria(items: Array<Pick<ItemCuradoria, 'categoria' | 'price' | 'ativo'>>): Partial<Record<AchadinhoCategoria, number>> {
  const por = new Map<AchadinhoCategoria, number[]>()
  for (const it of items) {
    if (!it.ativo) continue
    if (!por.has(it.categoria)) por.set(it.categoria, [])
    por.get(it.categoria)!.push(it.price)
  }
  const out: Partial<Record<AchadinhoCategoria, number>> = {}
  for (const [c, xs] of por) { const m = mediana(xs); if (m != null) out[c] = m }
  return out
}

// Desconto crível? Referência inflada = referência acima de 1,8x a mediana da categoria num item que custa até a mediana
// (item barato com "preço cheio" de item caro). Um item caro de verdade (mochila premium) tem referência alta e preço alto:
// não cai aqui. E desconto acima de 60% só vale de loja oficial.
export function descontoCrivel(
  it: Pick<ItemCuradoria, 'price' | 'regular_price' | 'discount_pct' | 'is_official_store'>,
  medianaCat: number | null | undefined,
): 'ok' | 'desconto_alto' | 'desconto_inflado' {
  if (!it.is_official_store && it.discount_pct > DESCONTO_MAX_NAO_OFICIAL) return 'desconto_alto'
  if (medianaCat && it.regular_price > REF_MAX_VS_MEDIANA * medianaCat && it.price <= medianaCat) return 'desconto_inflado'
  return 'ok'
}

export function semOpinioes(it: Pick<ItemCuradoria, 'n_reviews'>): boolean {
  return it.n_reviews == null || it.n_reviews === 0
}

// Primeiro filtro que o item não passa (null = passa em todos). `tercoCat` = preço-limite do terço mais barato da categoria.
export function motivoCorte(it: ItemCuradoria, medianaCat: number | null | undefined, tercoCat?: number | null): MotivoCorte | null {
  if (it.categoria === 'raquete' && it.marca_catalogo === false) return 'raquete_fora_catalogo'
  if (!it.ativo) return 'inativo'
  if (it.seen_count < VISTO_MIN && !it.is_official_store) return 'poucas_vezes'
  const d = descontoCrivel(it, medianaCat)
  if (d !== 'ok') return d
  const nota = notaDe(it)
  if (!semOpinioes(it)) {
    const n = it.n_reviews ?? 0
    const boaNota = nota != null && nota >= NOTA_MIN && n >= OPINIOES_MIN
    const oficial = it.is_official_store && nota != null && nota >= NOTA_MIN_OFICIAL
    return boaNota || oficial ? null : 'nota'
  }
  // Sem opiniões lidas: a nota da busca do ML (se houver) precisa ser >= 4,0, e algum sinal de confiança ou de preço.
  if (nota != null && nota < NOTA_MIN) return 'nota'
  const barato = tercoCat != null && it.price <= tercoCat
  return it.is_official_store || it.is_full || barato ? null : 'sem_opinioes'
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x))

export function pontuar(it: ItemCuradoria, medianaCat: number | null | undefined): { total: number; nota: number; preco: number; confianca: number; cliques: number } {
  const nota = notaDe(it) ?? BAYES_PRIOR
  const n = it.n_reviews ?? 0
  const ajustada = (n * nota + BAYES_M * BAYES_PRIOR) / (n + BAYES_M)
  const sNota = clamp01((ajustada - 4) / 1)
  // metade da mediana -> 1; a mediana -> 0,5; o dobro -> 0
  const sPreco = medianaCat ? clamp01(0.5 - 0.5 * Math.log2(it.price / medianaCat)) : 0.5
  const sConf = (it.is_official_store ? 0.6 : 0) + (it.is_full ? 0.4 : 0)
  const sCliques = clamp01(Math.log1p(Math.max(0, it.cliques30d)) / Math.log1p(CLIQUES_SATURA))
  const total = PESOS.nota * sNota + PESOS.preco * sPreco + PESOS.confianca * sConf + PESOS.cliques * sCliques
    - (semOpinioes(it) ? PENALIDADE_SEM_OPINIOES : 0) + (it.ficha_slug ? BONUS_CATALOGO : 0)
  return { total: Math.round(total * 10000) / 10000, nota: sNota, preco: sPreco, confianca: sConf, cliques: sCliques }
}

export interface ItemVitrine { item: ItemCuradoria; secao: SecaoVitrine; rank: number; score: number }

export interface ResultadoVitrine {
  vitrine: ItemVitrine[]
  porSecao: Record<SecaoVitrine, number>
  cortes: Record<MotivoCorte | 'similar' | 'marca' | 'fora_do_cupo', number>
  cortesPorSecao: Record<SecaoVitrine, Partial<Record<MotivoCorte | 'similar' | 'marca' | 'fora_do_cupo', number>>>
  entraram: string[]
  sairam: string[]
  medianas: Partial<Record<AchadinhoCategoria, number>>
}

export function montarVitrine(items: ItemCuradoria[], marcas: string[]): ResultadoVitrine {
  const medianas = medianasPorCategoria(items)
  const tercos = tercosPorCategoria(items)
  const cortes = Object.fromEntries([...MOTIVOS, 'similar', 'marca', 'fora_do_cupo'].map(m => [m, 0])) as ResultadoVitrine['cortes']
  const aprovados = new Map<SecaoVitrine, ItemCuradoria[]>(SECOES.map(s => [s, []]))
  const cortesPorSecao = Object.fromEntries(SECOES.map(s => [s, {}])) as ResultadoVitrine['cortesPorSecao']
  const conta = (s: SecaoVitrine, m: keyof ResultadoVitrine['cortes'], n = 1) => {
    if (n <= 0) return
    cortes[m] += n
    cortesPorSecao[s][m] = (cortesPorSecao[s][m] ?? 0) + n
  }
  for (const it of items) {
    const m = motivoCorte(it, medianas[it.categoria], tercos[it.categoria])
    if (m) { conta(it.categoria as SecaoVitrine, m); continue }
    aprovados.get(it.categoria as SecaoVitrine)!.push(it)
  }

  const vitrine: ItemVitrine[] = []
  const porSecao = { raquete: 0, raqueteira: 0, overgrip: 0, bola: 0 } as Record<SecaoVitrine, number>
  for (const secao of SECOES) {
    // Ordem estável (o banco não garante ordem) e, num grupo de parecidos, quem já está na vitrine continua sendo o representante:
    // sem isso, dois anúncios iguais de mesmo preço se revezavam a cada corrida.
    const grupos = agruparSimilares([...aprovados.get(secao)!].sort((x, y) => x.item_id.localeCompare(y.item_id)))
      .map(g => {
        const inc = [g.principal, ...g.similares].find(m => m.vitrine_secao === secao)
        return inc ? { principal: inc, similares: [g.principal, ...g.similares].filter(m => m !== inc) } : g
      })
    conta(secao, 'similar', grupos.reduce((s, g) => s + g.similares.length, 0))
    const pontuados = grupos.map(g => ({ it: g.principal, score: pontuar(g.principal, medianas[secao]).total, chave: chaveMarca(g.principal, marcas) }))
      .sort((a, b) => b.score - a.score || a.it.price - b.it.price || a.it.item_id.localeCompare(b.it.item_id))
    // Lista com o limite de marca aplicado: as posições desta lista são o "rank" usado pela histerese.
    const usados = new Map<string, number>()
    const fichasUsadas = new Set<string>()
    const lista: typeof pontuados = []
    for (const p of pontuados) {
      // duas raquetes que levam à MESMA ficha do Turaquete: fica só a melhor
      if (p.it.ficha_slug) {
        if (fichasUsadas.has(p.it.ficha_slug)) { conta(secao, 'similar'); continue }
        fichasUsadas.add(p.it.ficha_slug)
      }
      const n = usados.get(p.chave) ?? 0
      if (n >= POR_MARCA_SECAO[secao]) { conta(secao, 'marca'); continue }
      usados.set(p.chave, n + 1)
      lista.push(p)
    }
    const cupo = CUPOS[secao]
    const escolhidos = new Set<string>()
    // 1) quem já estava na vitrine e segue entre os (cupo + folga) primeiros
    lista.forEach((p, i) => {
      if (escolhidos.size < cupo && p.it.vitrine_secao === secao && i < cupo + FOLGA_HISTERESE) escolhidos.add(p.it.item_id)
    })
    // 2) completa com os melhores
    for (const p of lista) { if (escolhidos.size >= cupo) break; escolhidos.add(p.it.item_id) }
    conta(secao, 'fora_do_cupo', lista.length - escolhidos.size)
    const finais = lista.filter(p => escolhidos.has(p.it.item_id))
    finais.forEach((p, i) => vitrine.push({ item: p.it, secao, rank: i + 1, score: p.score }))
    porSecao[secao] = finais.length
  }

  const naVitrine = new Set(vitrine.map(v => v.item.item_id))
  return {
    vitrine,
    porSecao,
    cortes,
    cortesPorSecao,
    entraram: vitrine.filter(v => v.item.vitrine_secao !== v.secao).map(v => v.item.item_id),
    sairam: items.filter(i => i.vitrine_secao && !naVitrine.has(i.item_id)).map(i => i.item_id),
    medianas,
  }
}

// Preço-limite do terço mais barato de uma lista de preços (null com menos de 3 preços).
export function limiteTerco(precos: number[]): number | null {
  const v = [...precos].sort((a, b) => a - b)
  return v.length < 3 ? null : v[Math.floor((v.length - 1) / 3)]
}

export function tercosPorCategoria(items: Array<Pick<ItemCuradoria, 'categoria' | 'price' | 'ativo'>>): Partial<Record<AchadinhoCategoria, number>> {
  const por = new Map<AchadinhoCategoria, number[]>()
  for (const it of items) if (it.ativo) { if (!por.has(it.categoria)) por.set(it.categoria, []); por.get(it.categoria)!.push(it.price) }
  const out: Partial<Record<AchadinhoCategoria, number>> = {}
  for (const [c, xs] of por) { const t = limiteTerco(xs); if (t != null) out[c] = t }
  return out
}

// Preço no terço mais barato da categoria (entre os ativos)? Usado como fato para a frase da Tury e como filtro.
export function noTercoMaisBarato(price: number, precosCategoria: number[]): boolean {
  const t = limiteTerco(precosCategoria)
  return t != null && price <= t
}
