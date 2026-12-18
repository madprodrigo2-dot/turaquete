
export const SEARCH_FALLBACK_UNCOVERED = true

function slugify(s: string): string {
  return s
    .normalize('NFD')
    .replace(/̀-ͯ/g, '')
    .toLowerCase()
    .replace(/\b20\d{2}\b/g, '')
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
}

export function buildMlSearchUrl(racket: {
  name: string
  brands?: { name: string; slug?: string } | null
}): string {
  const brand = racket.brands?.name ?? ''
  // Skip brand prefix if the racket name already starts with it
  const nameNorm = racket.name.toLowerCase()
  const brandNorm = brand.toLowerCase()
  const racketPart = brandNorm && nameNorm.startsWith(brandNorm)
    ? racket.name.slice(brand.length).trim()
    : racket.name
  const term = slugify(`raquete beach tennis ${brand} ${racketPart}`)
  // Sem tag de afiliado: o programa ML só aceita links gerados nas ferramentas oficiais (aviso de 2026-12-18).
  return `https://lista.mercadolivre.com.br/${term}`
}
