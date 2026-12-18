// Ranking final dos achadinhos: tira o que já está no catálogo (para não mostrar dois preços da "mesma" raquete em
// lugares diferentes do site), limita por marca/vendedor e fica com os de maior desconto CALCULADO (não o declarado).
import type { AchadinhoCandidato } from './achadinhos'
import { agruparSimilares } from './achadinhos-similares'

export interface CatalogoRaquete {
  name: string
  nome_base: string | null
  slug: string
  affiliate_url: string | null
  ml_url?: string | null   // URL limpa do anúncio (o affiliate_url pode ser link curto oficial, sem id MLB)
  brand: string | null
}

function norm(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

// Palavras que não identificam o modelo (tipo de produto, material, especificação).
const PALAVRAS_GENERICAS = new Set([
  'raquete', 'raquetes', 'de', 'da', 'do', 'para', 'com', 'e', 'beach', 'tennis', 'tenis', 'carbono', 'carbon', 'fibra',
  'full', 'eva', 'kit', 'capa', 'brinde', 'brindes', 'pro', 'profissional', 'leve', '3k', '6k', '12k', '16k', '18k', '24k',
  'soft', 'hard', 'mm', 'cor', 'preto', 'preta', 'branco', 'azul', 'vermelho', 'verde', 'rosa', 'roxa', 'amarelo', 'laranja',
])

// Ids de anúncio/produto do ML (MLB123..., MLBU123...) presentes numa URL ou texto.
export function idsMl(texto: string | null | undefined): Set<string> {
  return new Set((texto ?? '').match(/MLBU?\d{6,}/g) ?? [])
}

function tokensModelo(c: CatalogoRaquete): string[] {
  const base = norm(c.nome_base || c.name)
  const marca = norm(c.brand ?? '')
  return base
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter(t => t && !/^(19|20)\d\d$/.test(t) && !PALAVRAS_GENERICAS.has(t) && !marca.split(' ').includes(t))
}

function temPalavra(titulo: string, palavra: string): boolean {
  return new RegExp(`(^|[^a-z0-9])${palavra.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`).test(titulo)
}

// A raquete do ML é a mesma do catálogo? (1) algum id de ML em comum com o ml_url/affiliate_url, ou
// (2) a marca aparece no título e TODAS as palavras que identificam o modelo também. Não olha o ano: a regra de
// negócio é conservadora (qualquer versão da raquete que já temos fica de fora).
export function jaNoCatalogo(cand: Pick<AchadinhoCandidato, 'name' | 'url' | 'item_id' | 'user_product_id'>, catalogo: CatalogoRaquete[]): CatalogoRaquete | null {
  const titulo = norm(cand.name)
  const idsCand = new Set<string>([...idsMl(cand.url), cand.item_id, ...(cand.user_product_id ? [cand.user_product_id] : [])])
  for (const r of catalogo) {
    const idsCat = new Set([...idsMl(r.ml_url), ...idsMl(r.affiliate_url)])
    if ([...idsCat].some(i => idsCand.has(i))) return r
    const marca = norm(r.brand ?? '')
    if (!marca || !temPalavra(titulo, marca)) continue
    const tokens = tokensModelo(r)
    if (tokens.length === 0) continue
    if (tokens.every(t => temPalavra(titulo, t))) return r
  }
  return null
}

// Marca/vendedor para o limite "máx. N por marca": a marca do catálogo que aparece no título; senão o vendedor.
export function chaveMarca(cand: Pick<AchadinhoCandidato, 'name' | 'seller_name'>, marcas: string[]): string {
  const titulo = norm(cand.name)
  const achada = marcas.map(norm).filter(m => m && temPalavra(titulo, m)).sort((a, b) => b.length - a.length)[0]
  if (achada) return achada
  if (cand.seller_name) return norm(cand.seller_name)
  return 'outros'
}

export interface ItemRanking extends AchadinhoCandidato { chave: string }

export function montarRanking(
  candidatos: AchadinhoCandidato[],
  catalogo: CatalogoRaquete[],
  marcas: string[],
  opts: { top?: number; porMarca?: number; colapsarSimilares?: boolean } = {},
): { ranking: ItemRanking[]; excluidosCatalogo: Array<{ cand: AchadinhoCandidato; catalogo: CatalogoRaquete }>; cortadosPorMarca: ItemRanking[] } {
  const top = opts.top ?? 20
  const porMarca = opts.porMarca ?? 2
  const excluidosCatalogo: Array<{ cand: AchadinhoCandidato; catalogo: CatalogoRaquete }> = []
  const elegiveis: ItemRanking[] = []
  for (const c of candidatos) {
    // O catálogo só tem raquetes: a regra de "já temos" vale para a categoria raquete.
    if (c.categoria === 'raquete') {
      const hit = jaNoCatalogo(c, catalogo)
      if (hit) { excluidosCatalogo.push({ cand: c, catalogo: hit }); continue }
    }
    elegiveis.push({ ...c, chave: chaveMarca(c, marcas) })
  }
  elegiveis.sort((a, b) => b.discount_pct - a.discount_pct || a.price - b.price)
  // Mesmo produto anunciado duas vezes (mesmo vendedor, preço e referência): fica só o primeiro.
  const vistos = new Set<string>()
  const semRepetidos = elegiveis.filter(e => {
    if (!e.seller_name) return true
    const k = `${norm(e.seller_name)}|${e.categoria}|${e.price}|${e.regular_price}`
    if (vistos.has(k)) return false
    vistos.add(k)
    return true
  })
  elegiveis.length = 0
  elegiveis.push(...semRepetidos)
  // Carrossel da home: um anúncio por grupo de "muito parecidos" (o de menor preço). Na página /achadinhos não colapsa
  // aqui: lá os parecidos aparecem agrupados e desdobráveis (ver AchadinhosLista).
  if (opts.colapsarSimilares) {
    const principais = agruparSimilares(elegiveis).map(g => g.principal)
    elegiveis.length = 0
    elegiveis.push(...principais)
    elegiveis.sort((a, b) => b.discount_pct - a.discount_pct || a.price - b.price)
  }
  const usados = new Map<string, number>()
  const ranking: ItemRanking[] = []
  const cortadosPorMarca: ItemRanking[] = []
  for (const e of elegiveis) {
    const n = usados.get(e.chave) ?? 0
    if (n >= porMarca) { cortadosPorMarca.push(e); continue }
    if (ranking.length >= top) continue
    usados.set(e.chave, n + 1)
    ranking.push(e)
  }
  return { ranking, excluidosCatalogo, cortadosPorMarca }
}
