// Detecção de achadinhos "muito parecidos entre si" (mesmo produto anunciado mais de uma vez), para agrupar em
// /achadinhos e para não repetir no carrossel da home. Regras (mesma categoria sempre):
//   A. mesma foto exata: mesmo CONTEÚDO (image_hash, SHA-256 dos bytes) ou, se ainda não houver hash, a mesma URL.
//      (O ML publica a mesma foto com URLs diferentes; só comparar a URL como texto deixava passar duplicados.)
//   B. título quase igual (similaridade de palavras >= 0,8, sem palavras genéricas) E preço dentro de ±3%;
//   C. só acessórios (não raquetes): mesmo vendedor E preço dentro de ±1% (o vendedor republicou o produto com outro título/foto).
//   F. MODELO igual no título (sem ano/material/extras: "2022", "Fibra", "Carbono", "Capa"...) E preço dentro de ±5%
//      E foto parecida por diferença de pixels (assinatura 16x16 em cinza, image_sig). Só agrupa quando AS DUAS coincidem:
//      mesmo modelo com foto diferente (outro ângulo, outra cor) ou foto parecida de modelo diferente NÃO agrupa.

export interface ItemSimilar {
  categoria: string
  name: string
  price: number
  discount_pct: number
  image_url: string | null
  image_hash?: string | null
  image_sig?: string | null
  seller_name: string | null
}

const STOP = new Set(['de', 'da', 'do', 'para', 'com', 'e', 'o', 'a', 'em', 'beach', 'tennis', 'raquete', 'unidades', 'un', 'kit', 'novo', 'original', 'oficial'])

// Abreviações comuns nos títulos ("Fib. Vidro" = "Fibra Vidro"): sem isto, o mesmo produto com título abreviado não casava.
const ABREV: Record<string, string> = { fib: 'fibra', carb: 'carbono', carbon: 'carbono', vid: 'vidro', prof: 'profissional', profissional: 'profissional' }

function normalizar(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()
}

function tokens(s: string): Set<string> {
  return new Set(normalizar(s).split(' ').filter(t => t && !STOP.has(t)).map(t => ABREV[t] ?? t))
}

// Palavras que NÃO identificam o modelo: ano, material/construção, extras de venda e cores.
const NAO_MODELO = new Set([
  'fibra', 'vidro', 'carbono', 'kevlar', 'fiberglass', 'fiber', 'glass', 'eva', 'full', 'soft', 'hard', 'mm', 'g', 'tratamento',
  'capa', 'brinde', 'brindes', 'estojo', 'case', 'frete', 'gratis', 'envio', 'imediato', 'nova', 'lancamento', 'promocao', 'oferta',
  'leve', 'profissional', 'iniciante', 'competicao', 'alto', 'conforto', 'potencia', 'controle', 'performance',
  'preto', 'preta', 'branco', 'branca', 'azul', 'vermelho', 'vermelha', 'verde', 'rosa', 'laranja', 'amarelo', 'roxo', 'roxa', 'cinza', 'dourado', 'prata',
  'c', 'w',
])

// Palavras do título que identificam o MODELO (marca + nome): tira ano (1999-2099), "3k/12k/18k", peso ("335g"),
// material, extras de venda e cores. Ex.: "Raquete Beach Tennis Shark On Court 2022 + Capa" -> {shark, on, court}.
export function tokensModelo(name: string): Set<string> {
  const out = new Set<string>()
  for (const t0 of normalizar(name).split(' ')) {
    if (!t0 || STOP.has(t0)) continue
    const t = ABREV[t0] ?? t0
    if (NAO_MODELO.has(t)) continue
    if (/^(19|20)\d\d$/.test(t)) continue          // ano
    if (/^\d+k$/.test(t)) continue                 // 3k, 12k, 18k
    if (/^\d{2,3}g$/.test(t)) continue             // 335g
    out.add(t)
  }
  return out
}

function mesmoConjunto(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) return false
  for (const x of a) if (!b.has(x)) return false
  return true
}

// Assinatura da foto: 16x16 pixels em cinza (256 valores 0-255) em hex (512 caracteres). Ver lib/achadinhos-imagens.ts.
export const SIG_TAMANHO = 256
// Diferença média absoluta por pixel (0-255). Valores abaixo disto = mesma foto (recompressão/redimensionamento).
export const LIMIAR_FOTO = 10

export function diferencaFotos(a: string, b: string): number | null {
  if (a.length !== SIG_TAMANHO * 2 || b.length !== SIG_TAMANHO * 2) return null
  let soma = 0
  for (let i = 0; i < SIG_TAMANHO; i++) {
    soma += Math.abs(parseInt(a.slice(i * 2, i * 2 + 2), 16) - parseInt(b.slice(i * 2, i * 2 + 2), 16))
  }
  return soma / SIG_TAMANHO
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
  // F: mesmo modelo no título + preço ±5% + foto parecida (diferença de pixels): as duas precisam coincidir.
  if (dp <= 0.05 && a.image_sig && b.image_sig) {
    const ma = tokensModelo(a.name)
    const mb = tokensModelo(b.name)
    if (ma.size >= 2 && mesmoConjunto(ma, mb)) {
      const dif = diferencaFotos(a.image_sig, b.image_sig)
      if (dif !== null && dif <= LIMIAR_FOTO) return true
    }
  }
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
