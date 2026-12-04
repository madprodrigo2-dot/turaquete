// Verificação da FICHA do anúncio (GeckoAPI tipo pdp) para raquetes de marca não confiável.
// Por quê: o título da busca não basta. Há raquetes de PÁDEL anunciadas como "Raquete Beach Tennis ..." (ex.: CVLITE/CWIN
// 4015: espessura 3,8 cm, 360 g, 46,5 cm, na categoria de brinquedos de praia). O que as entrega é a ficha técnica.
// Uma consulta (1 crédito) por anúncio novo; o resultado fica guardado na tabela (ficha_*), não se repete.

// Marcas/linhas do beach tennis que não precisam de verificação (catálogo do Turaquete e marcas de rede grande).
// Camewin, Compass, Pichau, Xcalante, Aluí, Yangfit etc. SÃO verificadas (são genéricas e também vendem pádel).
const MARCAS_CONFIAVEIS = /\b(kona|shark|heroes|heroe'?s|zand|alma genius|mormaii|ama sports?|amasport|nox|quicksand|vision|drop ?shot|turquoise|fobel|zeiq|minimalist|oxy|adidas|wilson|head|total|burst|husky|raptor|alien|skagen|matira)\b/

export function ehMarcaConfiavel(name: string): boolean {
  return MARCAS_CONFIAVEIS.test(name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase())
}

export interface FichaMedidas { esp_mm: number | null; peso_g: number | null; comp_cm: number | null; marca: string | null }

export interface PdpFicha {
  name?: string | null
  description?: string | null
  additionalProperties?: Array<{ name?: string | null; value?: string | null }> | null
}

// Limites (aprovados): beach tennis ~21-22 mm, 310-360 g, ~50 cm. Pádel ~38 mm, 360+ g, 45-46 cm.
export const LIMITE = { espMm: 30, pesoG: 400, compCm: 47 }

function numeros(s: string): number[] {
  return [...s.matchAll(/\d+(?:[.,]\d+)?/g)].map(m => parseFloat(m[0].replace(',', '.')))
}

function emMm(valor: string): number | null {
  const m = valor.toLowerCase().match(/(\d+(?:[.,]\d+)?)\s*(mm|cm)\b/)
  if (!m) return null
  const n = parseFloat(m[1].replace(',', '.'))
  return m[2] === 'cm' ? Math.round(n * 10) : Math.round(n)
}

export function extrairMedidas(p: PdpFicha): FichaMedidas {
  const props = (p.additionalProperties ?? []).filter(x => x?.name && x?.value) as Array<{ name: string; value: string }>
  const prop = (re: RegExp) => props.find(x => re.test(x.name))?.value ?? null

  // Espessura: propriedade "Espessura..." (com unidade) ou, na falta, a linha "Espessura: 3,8 cm" da descrição.
  let esp: number | null = null
  for (const x of props.filter(x => /espessura/i.test(x.name))) { esp = emMm(x.value); if (esp != null) break }
  if (esp == null) {
    const m = (p.description ?? '').match(/espessura[^0-9\n]{0,20}(\d+(?:[.,]\d+)?\s*(?:mm|cm))/i)
    if (m) esp = emMm(m[1])
  }

  // Peso: pode vir como faixa ("310 g - 330 g"); vale o MAIOR valor.
  const pesoTxt = prop(/^peso/i)
  const pesos = pesoTxt && /g\b/i.test(pesoTxt) ? numeros(pesoTxt).filter(n => n >= 100 && n <= 1500) : []
  const peso = pesos.length ? Math.max(...pesos) : null

  // Comprimento total (não o do cabo). Valores absurdos (ex.: "486 cm") são ignorados.
  const compTxt = prop(/^comprimento$/i)
  let comp: number | null = null
  if (compTxt) {
    const n = numeros(compTxt)[0]
    const cm = /mm/i.test(compTxt) ? n / 10 : n
    comp = cm >= 30 && cm <= 80 ? cm : null
  }
  return { esp_mm: esp, peso_g: peso, comp_cm: comp, marca: prop(/^marca$/i) }
}

export interface AvaliacaoFicha { ok: boolean; motivo: string | null }

// "pádel"/"paddle" só conta no TÍTULO ou numa propriedade da ficha (esporte/tipo/modelo), NUNCA na descrição:
// descrições legítimas de beach tennis citam "o padel é um esporte para todas as idades" como texto de SEO.
const OUTRO_ESPORTE_FICHA = /\b(p[aá]d[eu]l|paddle|kids?|infantil|infantis)\b/i

export function avaliarFicha(p: PdpFicha, nome: string): AvaliacaoFicha & { medidas: FichaMedidas } {
  const medidas = extrairMedidas(p)
  const textoCurto = [nome, p.name ?? '', ...(p.additionalProperties ?? []).map(x => `${x?.name ?? ''} ${x?.value ?? ''}`)].join(' | ')
  const motivos: string[] = []
  if (medidas.esp_mm != null && medidas.esp_mm >= LIMITE.espMm) motivos.push(`espessura ${medidas.esp_mm} mm`)
  if (medidas.peso_g != null && medidas.peso_g >= LIMITE.pesoG) motivos.push(`peso ${medidas.peso_g} g`)
  if (medidas.comp_cm != null && medidas.comp_cm < LIMITE.compCm) motivos.push(`comprimento ${medidas.comp_cm} cm`)
  const t = textoCurto.match(OUTRO_ESPORTE_FICHA)
  if (t) motivos.push(`texto "${t[1].toLowerCase()}"`)
  return { ok: motivos.length === 0, motivo: motivos.length ? motivos.join('; ') : null, medidas }
}

// Anúncios revisados à mão e vetados (qualquer filtro novo vem depois deste): o cron nunca os reativa.
export const ITEMS_BLOQUEADOS = new Set<string>([
  'MLB7687077164',   // CVLITE/CWIN 4015: raquete de pádel (3,8 cm, 360 g, 46,5 cm) anunciada como beach tennis
  'MLB7686897668',   // idem, versão preta e branca
])

const GECKO_URL = 'https://api.geckoapi.com.br/v1/extract'

// Consulta a ficha (1 crédito). Devolve null se a consulta falhar (o chamador decide; o cron deixa passar e tenta de novo).
export async function buscarFicha(url: string, geckoKey: string): Promise<PdpFicha | null> {
  const clean = url.split('?')[0]
  for (let t = 0; t < 2; t++) {
    const ac = new AbortController()
    const to = setTimeout(() => ac.abort(), 30_000)
    try {
      const res = await fetch(GECKO_URL, {
        signal: ac.signal, method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${geckoKey}` },
        body: JSON.stringify({ target: 'mercadolivre.com.br', type: 'pdp', url: clean }),
      })
      clearTimeout(to)
      if (res.status === 429) { await new Promise(r => setTimeout(r, 2000 * (t + 1))); continue }
      if (!res.ok) return null
      const body = await res.json() as { data?: PdpFicha }
      return body.data ?? null
    } catch {
      clearTimeout(to)
    }
  }
  return null
}

export interface ResultadoFicha { ok: boolean; motivo: string | null; esp_mm: number | null; peso_g: number | null; comp_cm: number | null }

// Verifica as raquetes candidatas de marca não confiável que ainda não têm ficha guardada. `jaVerificadas`: item_id -> ficha_ok
// já gravado (true/false). Devolve só os resultados NOVOS; `limite` = máx. de consultas por execução (o resto fica para a próxima).
export async function verificarFichas(
  candidatos: Array<{ item_id: string; categoria: string; name: string; url: string }>,
  jaVerificadas: Map<string, boolean | null>,
  geckoKey: string,
  opts: { limite?: number; pausaMs?: number; hasta?: number } = {},
): Promise<{ novos: Map<string, ResultadoFicha>; pendentes: string[]; falhas: number }> {
  const novos = new Map<string, ResultadoFicha>()
  const pendentes: string[] = []
  let falhas = 0
  const limite = opts.limite ?? 25
  const alvo = candidatos.filter(c => c.categoria === 'raquete' && !ehMarcaConfiavel(c.name) && jaVerificadas.get(c.item_id) == null)
  for (const c of alvo) {
    // `hasta` (epoch ms): orçamento de tempo da função. Passou do prazo, o resto fica para a próxima corrida (não estoura o timeout).
    if (novos.size + falhas >= limite || (opts.hasta && Date.now() > opts.hasta)) { pendentes.push(c.item_id); continue }
    const ficha = await buscarFicha(c.url, geckoKey)
    if (!ficha) { falhas++; continue }
    const a = avaliarFicha(ficha, c.name)
    novos.set(c.item_id, { ok: a.ok, motivo: a.motivo, esp_mm: a.medidas.esp_mm, peso_g: a.medidas.peso_g, comp_cm: a.medidas.comp_cm })
    await new Promise(r => setTimeout(r, opts.pausaMs ?? 1000))
  }
  return { novos, pendentes, falhas }
}
