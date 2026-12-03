// Análise da foto de um anúncio, feita UMA vez ao baixá-la (no cron):
//  - hash: SHA-256 dos bytes. O ML publica a mesma foto com URLs diferentes (ids de imagem distintos), então comparar a URL
//    como texto não pega "a mesma foto exata". Só bytes idênticos casam (zero falso positivo).
//  - sig: assinatura de 16x16 pixels em cinza (256 valores em hex, 512 caracteres). Permite comparar fotos por diferença de
//    pixels (recompressão/redimensionamento da mesma foto), ver diferencaFotos em achadinhos-similares.ts.

const TIMEOUT_MS = 8_000
const MAX_BYTES = 3_000_000

export interface AnaliseFoto { hash: string | null; sig: string | null }

export async function assinaturaFoto(buf: Buffer): Promise<string | null> {
  try {
    // Foto com fundo transparente vira branco (mesmo critério de achatar do restante do site) antes de reduzir.
    // Import tardio: se o binário nativo do sharp não carregar no servidor, só a assinatura da foto falha (sig null) e o cron segue.
    const sharp = (await import('sharp')).default
    const { data } = await sharp(buf).flatten({ background: '#ffffff' }).greyscale().resize(16, 16, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true })
    if (data.length !== 256) return null
    return Array.from(data).map(b => b.toString(16).padStart(2, '0')).join('')
  } catch {
    return null
  }
}

export async function analisarImagem(url: string): Promise<AnaliseFoto> {
  const ac = new AbortController()
  const t = setTimeout(() => ac.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(url, { signal: ac.signal })
    if (!res.ok) return { hash: null, sig: null }
    const ab = await res.arrayBuffer()
    if (ab.byteLength === 0 || ab.byteLength > MAX_BYTES) return { hash: null, sig: null }
    const digest = await crypto.subtle.digest('SHA-256', ab)
    const hash = Array.from(new Uint8Array(digest)).slice(0, 16).map(b => b.toString(16).padStart(2, '0')).join('')
    return { hash, sig: await assinaturaFoto(Buffer.from(ab)) }
  } catch {
    return { hash: null, sig: null }
  } finally {
    clearTimeout(t)
  }
}

export interface ImagemConhecida { image_url: string | null; image_hash: string | null; image_sig: string | null }

// Analisa a foto de cada candidato que ainda não tem hash E assinatura (ou cuja URL de imagem mudou), com concorrência
// limitada. `conhecidas`: item_id -> o que já está gravado na tabela. `limite`: máx. de downloads por execução (o resto
// fica para a próxima corrida). Falha de download = nulls (o anúncio só não entra nas regras por foto).
export async function analisarFotosDosCandidatos(
  candidatos: Array<{ item_id: string; image_url: string | null }>,
  conhecidas: Map<string, ImagemConhecida>,
  opts: { concorrencia?: number; limite?: number } = {},
): Promise<Map<string, AnaliseFoto>> {
  const out = new Map<string, AnaliseFoto>()
  const pendentes: Array<{ item_id: string; image_url: string }> = []
  for (const c of candidatos) {
    const k = conhecidas.get(c.item_id)
    if (k && k.image_hash && k.image_sig && k.image_url === c.image_url) { out.set(c.item_id, { hash: k.image_hash, sig: k.image_sig }); continue }
    if (!c.image_url) { out.set(c.item_id, { hash: null, sig: null }); continue }
    pendentes.push({ item_id: c.item_id, image_url: c.image_url })
  }
  const lote = pendentes.slice(0, opts.limite ?? 200)
  const conc = opts.concorrencia ?? 8
  let i = 0
  await Promise.all(Array.from({ length: Math.min(conc, lote.length) }, async () => {
    while (i < lote.length) {
      const p = lote[i++]
      out.set(p.item_id, await analisarImagem(p.image_url))
    }
  }))
  return out
}
