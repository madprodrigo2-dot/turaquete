// Título curto dos achadinhos da vitrine: "Marca · Tipo modelo/cor (N un.)", a partir do título cru do ML.
// Regra: só REMOVE e reordena palavras do título original (o único acréscimo é a abreviação "un."). Nunca inventa marca,
// modelo nem quantidade: o que não está no título não entra.

const L = '\\p{L}\\p{N}'
const palavra = (re: string) => new RegExp(`(?<![${L}])(?:${re})(?![${L}])`, 'giu')

// Lixo de anúncio (removido antes de tudo). Sem acento e com acento.
const LIXO = palavra([
  'env(?:io)?\\.?\\s+imediato', 'pronta\\s+entrega', 'envio\\s+r[aá]pido', 'frete\\s+gr[aá]tis', 'mais\\s+vendid[oa]s?',
  'com\\s+nota(?:\\s+fiscal)?', 'nota\\s+fiscal', 'nf-?e', 'nfc', 'nf', 'original', 'originais', 'promo[cç][aã]o', 'oferta', 'brindes?',
  'lan[cç]amento', 'premium', 'super', 'top', 'imperd[ií]vel', 'novo', 'nova',
].join('|'))

function norm(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/['’`]/g, '')
}

// Palavras genéricas que somem do título curto (o contexto da página já diz "beach tennis").
const GENERICAS = new Set([
  'beach', 'tennis', 'tenis', 'praia', 'raquete', 'raquetes', 'para', 'p', 'kit', 'profissional', 'profissionais', 'unidades',
  'unidade', 'un', 'unid', 'und', 'pack', 'pac', 'esporte', 'esportes', 'padel', 'pickleball', 'cor', 'jogo', 'quadra', 'competicao',
  'oficial', 'qualidade', 'alta', 'treino',
])
const CONECTORES = new Set(['de', 'da', 'do', 'das', 'dos', 'com', 'e', 'a', 'o', 'em', 'c'])
const CONECTORES_PONTA = new Set(['de', 'da', 'do', 'das', 'dos', 'com', 'e', 'a', 'o', 'em', 'c'])

// Tipo do produto (o primeiro que aparecer no título, multi-palavra antes). Sinônimos da mesma família somem do resto.
const TIPOS: Array<{ k: string[]; familia: string }> = [
  { k: ['mochila', 'raqueteira'], familia: 'bolsa' },
  { k: ['bolsa', 'raqueteira'], familia: 'bolsa' },
  { k: ['sacola', 'raqueteira'], familia: 'bolsa' },
  { k: ['bolsa', 'lateral', 'raqueteira'], familia: 'bolsa' },
  { k: ['raqueteira'], familia: 'bolsa' },
  { k: ['capa'], familia: 'bolsa' },
  { k: ['mochila'], familia: 'bolsa' },
  { k: ['bolsa'], familia: 'bolsa' },
  { k: ['cushion', 'grip'], familia: 'grip' },
  { k: ['undergrip'], familia: 'grip' },
  { k: ['overgrips'], familia: 'grip' },
  { k: ['overgrip'], familia: 'grip' },
  { k: ['grips'], familia: 'grip' },
  { k: ['grip'], familia: 'grip' },
  { k: ['bolas'], familia: 'bola' },
  { k: ['bolinhas'], familia: 'bola' },
  { k: ['bola'], familia: 'bola' },
  { k: ['bolinha'], familia: 'bola' },
  { k: ['raquete'], familia: 'raquete' },   // por último: "Capa para raquete" é capa, "Overgrip raquete" é overgrip
]
const FAMILIA: Record<string, Set<string>> = {
  bolsa: new Set(['raqueteira', 'porta', 'bolsa', 'mochila', 'sacola', 'capa']),
  grip: new Set(['overgrip', 'overgrips', 'grip', 'grips', 'undergrip']),
  bola: new Set(['bola', 'bolas', 'bolinha', 'bolinhas']),
  raquete: new Set(['raquete', 'raquetes']),
}

interface Tok { orig: string; n: string; usado: boolean }

function tokenizar(s: string): Tok[] {
  return s.split(/[\s\-–—|/,+()[\]:;!]+/u).filter(Boolean).map(orig => ({ orig, n: norm(orig).replace(/[^a-z0-9]/g, ''), usado: false })).filter(t => t.n)
}

function acharSeq(toks: Tok[], seq: string[]): number {
  for (let i = 0; i + seq.length <= toks.length; i++) {
    if (seq.every((w, j) => !toks[i + j].usado && toks[i + j].n === w)) return i
  }
  return -1
}

const QTD_DEPOIS = new Set(['un', 'unid', 'und', 'unidades', 'unidade', 'bolas', 'bolinhas', 'overgrips', 'overgrip', 'grips', 'raquetes'])

// Quantidade: "Kit 3", "Kit com 10", "Pack com 3", "60 Unidades", "Kit 5 Un", "10 Wilson Profile..." (número no início).
function extrairQtd(toks: Tok[]): number | null {
  const num = (t: Tok | undefined) => (t && /^\d{1,3}$/.test(t.n) ? Number(t.n) : null)
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i]
    if ((t.n === 'kit' || t.n === 'pack' || t.n === 'pac') ) {
      let j = i + 1
      if (toks[j]?.n === 'com' || toks[j]?.n === 'c') j++
      const q = num(toks[j])
      if (q != null && q > 0) { t.usado = true; toks[j].usado = true; if (j > i + 1) toks[i + 1].usado = true; return q }
    }
  }
  for (let i = 0; i < toks.length; i++) {
    const q = num(toks[i])
    if (q != null && q > 1 && QTD_DEPOIS.has(toks[i + 1]?.n ?? '')) {
      toks[i].usado = true
      if (/^(un|unid|und|unidades|unidade)$/.test(toks[i + 1].n)) toks[i + 1].usado = true
      if (toks[i - 1]?.n === 'com') toks[i - 1].usado = true
      return q
    }
  }
  const q0 = num(toks[0])
  if (q0 != null && q0 > 1) { toks[0].usado = true; return q0 }
  return null
}

// `categoria` = 'raquete': o tipo é sempre "Raquete" ("Raquete X + Capa" é raquete, não capa).
export function tituloCurto(name: string, marcas: string[], categoria?: string): string {
  const limpo = name.replace(LIXO, ' ')
  const toks = tokenizar(limpo)
  if (toks.length === 0) return name.trim()

  // Marca: a mais longa da lista que aparece como sequência de palavras; mantém a grafia do anúncio.
  let marca: string | null = null
  const candidatas = [...new Set(marcas)].map(m => tokenizar(m).map(t => t.n)).filter(m => m.length > 0).sort((a, b) => b.join(' ').length - a.join(' ').length)
  for (const seq of candidatas) {
    const i = acharSeq(toks, seq)
    if (i >= 0) {
      marca = toks.slice(i, i + seq.length).map(t => t.orig).join(' ')
      for (let j = i; j < i + seq.length; j++) toks[j].usado = true
      break
    }
  }

  const qtd = extrairQtd(toks)

  let tipo: string | null = null
  let familia: Set<string> | null = null
  for (const t of categoria === 'raquete' ? TIPOS.filter(x => x.familia === 'raquete') : TIPOS) {
    const i = acharSeq(toks, t.k)
    if (i >= 0) {
      tipo = toks.slice(i, i + t.k.length).map(x => cap(x.orig)).join(' ')
      for (let j = i; j < i + t.k.length; j++) toks[j].usado = true
      familia = FAMILIA[t.familia]
      break
    }
  }
  for (const t of toks) {
    if (t.usado) continue
    if (GENERICAS.has(t.n) || familia?.has(t.n)) t.usado = true
    else if (marca && norm(t.orig).replace(/[^a-z0-9]/g, '') === norm(marca).replace(/[^a-z0-9]/g, '')) t.usado = true
  }
  // "Porta Raquete": "raquete" já saiu; "porta" sozinho não diz nada.
  // Conector ("de", "com", "e"...) só fica se as duas palavras vizinhas NO TÍTULO ORIGINAL também ficaram
  // ("Térmica Forte Com Alça" fica; "Proteção [Mochila] De [Alma] Preto" perde o "De").
  const fica = (t: Tok | undefined) => !!t && !t.usado && !CONECTORES.has(t.n)
  toks.forEach((t, i) => { if (!t.usado && CONECTORES.has(t.n) && !(fica(toks[i - 1]) && fica(toks[i + 1]))) t.usado = true })
  let resto = toks.filter(t => !t.usado)
  while (resto.length && CONECTORES_PONTA.has(resto[0].n)) resto.shift()
  while (resto.length && CONECTORES_PONTA.has(resto[resto.length - 1].n)) resto.pop()
  resto = resto.slice(0, 6)
  while (resto.length && CONECTORES_PONTA.has(resto[resto.length - 1].n)) resto.pop()

  const corpo = [tipo, ...resto.map(t => t.orig)].filter(Boolean).join(' ')
  const sufixo = qtd ? ` (${qtd} un.)` : ''
  if (!corpo && !marca) return name.trim()
  if (!corpo) return `${marca}${sufixo}`
  return marca ? `${marca} · ${corpo}${sufixo}` : `${cap(corpo)}${sufixo}`
}

function cap(s: string): string {
  return s.charAt(0).toLocaleUpperCase('pt-BR') + s.slice(1)
}

// Palavras (letras) do título curto que NÃO estão no original. Deve ser sempre vazio (exceto "un").
export function palavrasNovas(curto: string, original: string): string[] {
  const orig = new Set(tokenizar(original).map(t => t.n))
  return tokenizar(curto).map(t => t.n).filter(w => !/^\d+$/.test(w) && w !== 'un' && !orig.has(w))
}
