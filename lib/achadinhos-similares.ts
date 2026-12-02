// Detecção de achadinhos "muito parecidos entre si" (mesmo produto anunciado mais de uma vez), para agrupar em
// /achadinhos e para não repetir no carrossel da home. Regras (mesma categoria sempre):
//   A. mesma foto exata: mesmo CONTEÚDO (image_hash, SHA-256 dos bytes) ou, se ainda não houver hash, a mesma URL.
//      (O ML publica a mesma foto com URLs diferentes; só comparar a URL como texto deixava passar duplicados.)
//   B. título quase igual (similaridade de palavras >= 0,8, sem palavras genéricas) E preço dentro de ±3%;
//   C. só acessórios (não raquetes): mesmo vendedor E preço dentro de ±1% (o vendedor republicou o produto com outro título/foto).
// A comparação visual das fotos (hash perceptual) ficou para depois, por decisão do Rodrigo.

export interface ItemSimilar {
  categoria: string
  name: string
  price: number
  discount_pct: number
  image_url: string | null
  image_hash?: string | null
  seller_name: string | null
}

const STOP = new Set(['de', 'da', 'do', 'para', 'com', 'e', 'o', 'a', 'em', 'beach', 'tennis', 'raquete', 'unidades', 'un', 'kit', 'novo', 'original', 'oficial'])

// Abreviações comuns nos títulos ("Fib. Vidro" = "Fibra Vidro"): sem isto, o mesmo produto com título abreviado não casava.
const ABREV: Record<string, string> = { fib: 'fibra', carb: 'carbono', carbon: 'carbono', vid: 'vidro', prof: 'profissional', profissional: 'profissional' }

function tokens(s: string): Set<string> {
  const n = s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()
  return new Set(n.split(' ').filter(t => t && !STOP.has(t)).map(t => ABREV[t] ?? t))
}

function jaccard(a: Set<string>, b: Set<string>): number {
  let inter = 0
  a.forEach(x => { if (b.has(x)) inter++ })
  return inter / (a.size + b.size - inter || 1)
}

export function saoParecidos(a: ItemSimilar, b: ItemSimilar, ta?: Set<string>, tb?: Set<string>): boolean {
  if (a.categoria !== b.categoria) return false
  if (a.image_hash && a.image_hash === b.image_hash) return true
  if (a.image_url && a.image_url === b.image_url) return true
  const dp = Math.abs(a.price - b.price) / Math.max(Math.min(a.price, b.price), 0.01)
  if (dp <= 0.03 && jaccard(ta ?? tokens(a.name), tb ?? tokens(b.name)) >= 0.8) return true
  if (a.categoria !== 'raquete' && a.seller_name && a.seller_name === b.seller_name && dp <= 0.01) return true
  return false
}

export interface GrupoSimilar<T> {
  principal: T        // o de menor preço (empate: maior desconto)
  similares: T[]      // os demais, do menor para o maior preço
}

// Agrupa por componentes conexos (se A~B e B~C, os três ficam juntos). A ordem dos grupos segue a do primeiro membro
// de cada grupo na lista de entrada; quem não tem parecido vira grupo de 1.
export function agruparSimilares<T extends ItemSimilar>(items: T[]): GrupoSimilar<T>[] {
  const pai = items.map((_, i) => i)
  const raiz = (i: number): number => (pai[i] === i ? i : (pai[i] = raiz(pai[i])))
  const toks = items.map(i => tokens(i.name))
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      if (raiz(i) !== raiz(j) && saoParecidos(items[i], items[j], toks[i], toks[j])) pai[raiz(i)] = raiz(j)
    }
  }
  const ordem: number[] = []
  const grupos = new Map<number, T[]>()
  items.forEach((it, i) => {
    const r = raiz(i)
    if (!grupos.has(r)) { grupos.set(r, []); ordem.push(r) }
    grupos.get(r)!.push(it)
  })
  return ordem.map(r => {
    const membros = [...grupos.get(r)!].sort((a, b) => a.price - b.price || b.discount_pct - a.discount_pct)
    return { principal: membros[0], similares: membros.slice(1) }
  })
}
