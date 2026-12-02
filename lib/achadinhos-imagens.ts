// Hash do CONTEÚDO da foto de um anúncio (SHA-256 dos bytes). O ML publica a mesma foto com URLs diferentes (ids de
// imagem distintos), então comparar a URL como texto não pega "a mesma foto exata". Só bytes idênticos casam (zero falso
// positivo); a comparação "visual" de fotos parecidas (hash perceptual) continua fora do escopo.

const TIMEOUT_MS = 8_000
const MAX_BYTES = 3_000_000

export async function hashImagem(url: string): Promise<string | null> {
  const ac = new AbortController()
  const t = setTimeout(() => ac.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(url, { signal: ac.signal })
    if (!res.ok) return null
    const buf = await res.arrayBuffer()
    if (buf.byteLength === 0 || buf.byteLength > MAX_BYTES) return null
    const digest = await crypto.subtle.digest('SHA-256', buf)
    return Array.from(new Uint8Array(digest)).slice(0, 16).map(b => b.toString(16).padStart(2, '0')).join('')
  } catch {
    return null
  } finally {
    clearTimeout(t)
  }
}

export interface ImagemConhecida { image_url: string | null; image_hash: string | null }

// Calcula o hash de cada candidato que ainda não tem (ou cuja URL de imagem mudou), com concorrência limitada.
// `conhecidas`: item_id -> {image_url, image_hash} já gravados na tabela. `limite`: máx. de downloads por execução
// (o resto fica para a próxima corrida). Falha de download = null (o anúncio só não entra na regra por conteúdo).
export async function hashesParaCandidatos(
  candidatos: Array<{ item_id: string; image_url: string | null }>,
  conhecidas: Map<string, ImagemConhecida>,
  opts: { concorrencia?: number; limite?: number } = {},
): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>()
  const pendentes: Array<{ item_id: string; image_url: string }> = []
  for (const c of candidatos) {
    const k = conhecidas.get(c.item_id)
    if (k && k.image_hash && k.image_url === c.image_url) { out.set(c.item_id, k.image_hash); continue }
    if (!c.image_url) { out.set(c.item_id, null); continue }
    pendentes.push({ item_id: c.item_id, image_url: c.image_url })
  }
  const lote = pendentes.slice(0, opts.limite ?? 200)
  const conc = opts.concorrencia ?? 8
  let i = 0
  await Promise.all(Array.from({ length: Math.min(conc, lote.length) }, async () => {
    while (i < lote.length) {
      const p = lote[i++]
      out.set(p.item_id, await hashImagem(p.image_url))
    }
  }))
  return out
}
