// Achadinhos de RAQUETES só de marcas que o Turaquete tem no catálogo (decisão do Rodrigo; bolas, overgrips e raqueteiras
// NÃO passam por este filtro). A lista de marcas vem da tabela `brands` (nada hardcoded): ao cadastrar uma marca nova, as raquetes
// dela passam a entrar no achadinhos na corrida seguinte. Aqui só ficam APELIDOS de grafia, para não perder anúncios por matching.

export interface MarcaCatalogo { name: string; slug: string }

// Grafias que aparecem nos títulos do ML além do nome cadastrado (títulos truncados, marca sem o sobrenome, linhas conhecidas).
// Chave = slug da marca no catálogo. Só entra aqui o que foi visto em anúncios reais.
const APELIDOS: Record<string, string[]> = {
  'ama-sports': ['ama sport', 'ama sports', 'amasport', 'ama', 'raptor bee', 'poison bee', 'kronos'],
  'alma-genius': ['alma genius', 'alma geniu', 'alma'],
  'drop-shot': ['drop shot', 'dropshot'],
  'heroes': ['heroes', 'heroe s', 'heroe'],
  'flow-beach-tennis': ['flow beach tennis', 'flow'],
  'sexy-brand': ['sexy brand', 'sexy'],
}

function norm(s: string): string {
  // minúsculas, sem acento, apóstrofo some ("Heroe's" -> "heroes"), o resto vira espaço (palavras inteiras)
  return ' ' + s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/['’`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim() + ' '
}

export interface MatcherMarcas {
  // Devolve o slug da marca do catálogo achada no título (ou, se o título não traz marca, no nome do vendedor); null se nenhuma.
  marcaDe(titulo: string, vendedor?: string | null): string | null
  total: number
}

export function criarMatcherMarcas(marcas: MarcaCatalogo[]): MatcherMarcas {
  const chaves = marcas.map(m => ({
    slug: m.slug,
    keys: [...new Set([m.name, ...(APELIDOS[m.slug] ?? [])].map(k => norm(k)).filter(k => k.trim().length >= 3))],
  }))
  const acha = (texto: string) => {
    const t = norm(texto)
    return chaves.find(c => c.keys.some(k => t.includes(k)))?.slug ?? null
  }
  return {
    total: marcas.length,
    marcaDe: (titulo, vendedor) => acha(titulo) ?? (vendedor ? acha(vendedor) : null),
  }
}

// Só raquetes passam pelo filtro de marca.
export function passaFiltroMarca(
  c: { categoria: string; name: string; seller_name?: string | null },
  matcher: MatcherMarcas,
): boolean {
  return c.categoria !== 'raquete' || matcher.marcaDe(c.name, c.seller_name) !== null
}
