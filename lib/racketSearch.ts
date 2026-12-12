// Busca textual do catálogo (barra do topo, /busca e comparador).
// Um termo bate se aparecer no nome, na marca, no nome_base (com ou sem ano)
// ou no nome de um atleta que usa a raquete (specs_extra.atleta, string ou lista).
// Comparação sem acento e sem maiúsculas, tolerante a letra dobrada
// ("spotto" acha "Spoto", "mingozi" acha "Mingozzi") a partir de 4 letras.

export function normalizeSearch(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

// Junta letras repetidas em sequência: "spotto" -> "spoto".
function collapseRepeats(s: string): string {
  return s.replace(/(.)\1+/g, '$1')
}

function fieldMatches(field: string, q: string): boolean {
  const f = normalizeSearch(field)
  if (f.includes(q)) return true
  return q.length >= 4 && collapseRepeats(f).includes(collapseRepeats(q))
}

export function athletesFromSpecs(specsExtra: Record<string, unknown> | null | undefined): string[] {
  const raw = specsExtra?.atleta
  if (Array.isArray(raw)) return raw.filter((a): a is string => typeof a === 'string' && a.trim() !== '')
  if (typeof raw === 'string' && raw.trim()) return [raw]
  return []
}

export type SearchableRacket = {
  name: string
  brand?: string | null
  nome_base?: string | null
  model_year?: number | null
  atletas?: string[]
}

export function racketMatchesQuery(r: SearchableRacket, query: string): boolean {
  const q = normalizeSearch(query.trim())
  if (!q) return true
  const fields = [
    r.name,
    r.brand ?? '',
    r.nome_base ?? '',
    r.nome_base && r.model_year ? `${r.nome_base} ${r.model_year}` : '',
    ...(r.atletas ?? []),
  ]
  return fields.some(f => f && fieldMatches(f, q))
}

// Devolve o atleta que bateu com a busca, para mostrar no resultado
// quando o nome da raquete sozinho não explica por que ela apareceu.
export function matchedAthlete(r: SearchableRacket, query: string): string | null {
  const q = normalizeSearch(query.trim())
  if (!q || fieldMatches(r.name, q)) return null
  return (r.atletas ?? []).find(a => fieldMatches(a, q)) ?? null
}
