// Frase da Tury para cada achadinho da vitrine (1-2 frases, pt-BR). Regra de ouro: código calcula, modelo narra, modelo
// nunca gera dado. O código monta os FATOS (JSON); o modelo só escreve a partir deles; o validador rejeita qualquer número
// ou marca que não esteja nos fatos e as palavras proibidas da copy de achadinhos. Falhou duas vezes: fica sem frase (null).
import { createHash } from 'crypto'
import type Anthropic from '@anthropic-ai/sdk'

export interface FatosBlurb {
  categoria: 'raquete' | 'raqueteira' | 'overgrip' | 'bola'
  produto: string                 // título curto (só palavras do título original)
  marca: string | null
  quantidade: number | null
  nota_ml: number | null          // nota no Mercado Livre (1 casa)
  opinioes_ml: number | null      // opiniões lidas (página 0 do ML)
  opinioes_ml_mais: boolean       // o ML tem mais opiniões do que as lidas ("15+")
  preco_no_terco_mais_barato: boolean   // entre os achadinhos ativos da mesma categoria
  loja_oficial: boolean
  envio_full: boolean
  // Só para raquete que casa com uma ficha PUBLICADA do catálogo: dados da ficha (copiados do fabricante) e notas do motor (0-10).
  ficha_turaquete?: {
    peso_g: number | null
    face: string | null
    nucleo: string | null
    notas_0_a_10: { potencia: number | null; controle: number | null; conforto: number | null }
  }
}

export function hashFatos(f: FatosBlurb): string {
  const ordenado = Object.fromEntries(Object.entries(f).sort(([a], [b]) => a.localeCompare(b)))
  return createHash('sha256').update(JSON.stringify(ordenado)).digest('hex').slice(0, 32)
}

function norm(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/['’`]/g, '')
}

// Palavras proibidas (copy honesta dos achadinhos + estilo da casa).
const PROIBIDAS: Array<[RegExp, string]> = [
  [/\bmelhor(es)?\b/, 'melhor'],
  [/\bpromoc/, 'promoção'],
  [/\bmenor preco\b/, 'menor preço'],
  [/\bgarantid/, 'garantido'],
  [/\bimperdivel\b/, 'imperdível'],
  [/\boferta\b/, 'oferta'],
  [/\bdesconto\b/, 'desconto'],
  [/\bpala\b/, 'pala'],
  [/\bbarganha\b/, 'barganha'],
  [/\bqueima\b/, 'queima'],
]

// Marcas que também são palavras comuns em português: não contam como "marca citada".
const MARCAS_AMBIGUAS = new Set(['total', 'flow', 'alma', 'ama', 'vision', 'pro', 'wave', 'sexy', 'head', 'emit', 'oxy', 'joog'])

export function numerosPermitidos(f: FatosBlurb): number[] {
  // + números do próprio nome do produto ("Stage 2", "2026"), que vêm do título original
  const doProduto = [...f.produto.matchAll(/\d+(?:[.,]\d+)?/g)].map(m => Number(m[0].replace(',', '.')))
  const ficha = f.ficha_turaquete
  const daFicha = ficha
    ? [ficha.peso_g, ficha.notas_0_a_10.potencia, ficha.notas_0_a_10.controle, ficha.notas_0_a_10.conforto, 10,
      ...[ficha.face ?? '', ficha.nucleo ?? ''].flatMap(t => [...t.matchAll(/\d+(?:[.,]\d+)?/g)].map(m => Number(m[0].replace(',', '.'))))]
    : []
  return [f.quantidade, f.nota_ml, f.opinioes_ml, ...doProduto, ...daFicha].filter((x): x is number => typeof x === 'number' && Number.isFinite(x))
}

export function validarBlurb(texto: string, f: FatosBlurb, marcas: string[]): { ok: true } | { ok: false; motivo: string } {
  const t = texto.trim()
  if (t.length < 20) return { ok: false, motivo: 'curto demais' }
  if (t.length > 260) return { ok: false, motivo: 'longo demais' }
  if (/[—–]/.test(t)) return { ok: false, motivo: 'travessão' }
  if (/R\$|%/.test(t)) return { ok: false, motivo: 'preço ou porcentagem' }
  const n = norm(t)
  for (const [re, nome] of PROIBIDAS) if (re.test(n)) return { ok: false, motivo: `palavra proibida: ${nome}` }
  const permitidos = numerosPermitidos(f)
  for (const m of t.matchAll(/\d+(?:[.,]\d+)?/g)) {
    const v = Number(m[0].replace(',', '.'))
    if (!permitidos.some(p => Math.abs(p - v) < 1e-9)) return { ok: false, motivo: `número fora dos fatos: ${m[0]}` }
  }
  const marcaFato = f.marca ? norm(f.marca).replace(/[^a-z0-9]+/g, ' ').trim() : null
  const produto = ' ' + norm(f.produto).replace(/[^a-z0-9]+/g, ' ').trim() + ' '
  const textoN = ' ' + n.replace(/[^a-z0-9]+/g, ' ').trim() + ' '
  for (const m of marcas) {
    const k = norm(m).replace(/[^a-z0-9]+/g, ' ').trim()
    if (!k || k.length < 3 || MARCAS_AMBIGUAS.has(k)) continue
    if (!textoN.includes(` ${k} `)) continue
    if (k === marcaFato || produto.includes(` ${k} `)) continue
    return { ok: false, motivo: `marca fora dos fatos: ${m}` }
  }
  return { ok: true }
}

const SISTEMA = `Você é a Tury, a voz do Turaquete (site brasileiro de raquetes de beach tennis). Escreva para um cartão da vitrine de achadinhos do Mercado Livre.
Regras:
- 1 ou 2 frases curtas em português do Brasil, no máximo 30 palavras no total. Tom caloroso e direto, de quem joga beach tennis.
- Use SOMENTE os fatos do JSON. Não invente características, materiais, medidas, cores, usos nem comparações.
- Não fale de preço em reais, porcentagem, desconto nem promoção. Se "preco_no_terco_mais_barato" for true, pode dizer que o preço está entre os mais em conta da vitrine; se for false, não fale de preço.
- Só cite números que estejam no JSON (nota, número de opiniões, quantidade). Se "opinioes_ml_mais" for true, diga "mais de N opiniões".
- Escreva a nota com vírgula (4,8). Nota e opiniões são "no Mercado Livre".
- Não repita o nome inteiro do produto (ele já está no título do cartão). Se "envio_full" for true, pode dizer "envio Full"; não fale de prazo nem velocidade de entrega. Nunca use: melhor, promoção, menor preço, garantido, imperdível, oferta, desconto, travessão.
- Não cite nenhuma marca além da que está em "marca".
- Se houver "ficha_turaquete", a raquete tem análise no Turaquete: pode citar o peso, a face, o núcleo e uma ou duas notas do Turaquete (ex.: "controle 8 de 10 no Turaquete"). Não deduza nível de jogador nem perfil a partir disso.
Responda só com o texto, sem aspas.`

export async function gerarBlurb(
  client: Pick<Anthropic, 'messages'>, model: string, f: FatosBlurb, marcas: string[], opts: { timeoutMs?: number } = {},
): Promise<{ texto: string | null; tentativas: number; motivo: string | null }> {
  let motivo: string | null = null
  for (let tentativa = 1; tentativa <= 2; tentativa++) {
    const conteudo = `Fatos: ${JSON.stringify(f)}` + (motivo ? `\n\nSua resposta anterior foi rejeitada (${motivo}). Reescreva seguindo as regras.` : '')
    try {
      const r = await client.messages.create({
        model, max_tokens: 160, temperature: 0.4, system: SISTEMA,
        messages: [{ role: 'user', content: conteudo }],
      }, { timeout: opts.timeoutMs ?? 15_000, maxRetries: 0 })
      const texto = r.content.map(c => (c.type === 'text' ? c.text : '')).join('').trim().replace(/^["“]|["”]$/g, '')
      const v = validarBlurb(texto, f, marcas)
      if (v.ok) return { texto, tentativas: tentativa, motivo: null }
      motivo = v.motivo
    } catch (e) {
      motivo = e instanceof Error ? e.message.slice(0, 80) : 'erro'
    }
  }
  return { texto: null, tentativas: 2, motivo }
}
