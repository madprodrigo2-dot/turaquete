// Filtros das listagens (categorias, /busca, grade da marca) espelhados na URL (?faixa=&marca=&ordem=&q=&cor=&nivel=...).
// Assim "Voltar" / botão atrás do navegador restauram os filtros e o link filtrado pode ser compartilhado.
// Estado vive em useState (digitar não pode depender de ida e volta pela URL); a URL é só escrita (replaceState)
// e lida na montagem. Valores desconhecidos na URL são ignorados (nunca geram lista vazia por link velho/errado).
import {
  COR_SWATCHES, NIVEL_OPCOES, NUCLEO_OPCOES, FACE_OPCOES, ESPESSURA_OPCOES, PESO_OPCOES, BALANCE_OPCOES,
  EMPTY_CATALOG_FILTERS, type CatalogFilterState, type AdvancedKey, type Opcao,
} from './catalogFilters'
import { PRECO_BUCKETS } from './agent/preco-buckets'

export interface ParamsLike { get(name: string): string | null }

const ADV_OPCOES: Record<AdvancedKey, Opcao[]> = {
  nivel: NIVEL_OPCOES, nucleo: NUCLEO_OPCOES, face: FACE_OPCOES,
  espessura: ESPESSURA_OPCOES, peso: PESO_OPCOES, balance: BALANCE_OPCOES,
}
const ADV_KEYS = Object.keys(ADV_OPCOES) as AdvancedKey[]

export const SORT_KEYS = [
  'lancamentos', 'menor-preco', 'maior-preco', 'potencia', 'controle', 'conforto', 'manuseio', 'estabilidade',
] as const

export function parseCatalogParams(sp: ParamsLike | null): CatalogFilterState {
  if (!sp) return EMPTY_CATALOG_FILTERS
  const next: CatalogFilterState = { ...EMPTY_CATALOG_FILTERS, cores: [] }
  const validCores = new Set<string>(COR_SWATCHES.map(c => c.key))
  next.cores = (sp.get('cor') ?? '').split(',').filter(c => validCores.has(c))
  for (const k of ADV_KEYS) {
    const v = sp.get(k)
    next[k] = v && ADV_OPCOES[k].some(o => o.key === v) ? v : null
  }
  return next
}

export function parseFaixa(sp: ParamsLike | null): string {
  const v = sp?.get('faixa')
  return v && PRECO_BUCKETS.some(b => b.label === v) ? v : 'todas'
}

export function parseOrdem<T extends string>(sp: ParamsLike | null, allowed: readonly T[], fallback: T): T {
  const v = sp?.get('ordem')
  return v && (allowed as readonly string[]).includes(v) ? (v as T) : fallback
}

// Escreve na URL só as chaves de filtro (preserva utm, s= e quaisquer outros params). Valor igual ao padrão sai da URL.
export function applyFilterParams(search: string, values: Record<string, string | null | undefined>): string {
  const p = new URLSearchParams(search)
  for (const [k, v] of Object.entries(values)) {
    if (v == null || v === '') p.delete(k)
    else p.set(k, v)
  }
  return p.toString()
}

export function catalogToParams(s: CatalogFilterState, omit: AdvancedKey[] = []): Record<string, string | null> {
  const out: Record<string, string | null> = { cor: s.cores.length ? s.cores.join(',') : null }
  for (const k of ADV_KEYS) if (!omit.includes(k)) out[k] = s[k]
  return out
}

// Atualiza a barra de endereço sem navegar (sem nova entrada de histórico, sem refetch do servidor, sem scroll).
// Next 15 integra window.history.replaceState ao useSearchParams.
export function replaceUrlParams(values: Record<string, string | null | undefined>): void {
  if (typeof window === 'undefined') return
  const qs = applyFilterParams(window.location.search, values)
  const url = window.location.pathname + (qs ? `?${qs}` : '') + window.location.hash
  if (url === window.location.pathname + window.location.search + window.location.hash) return
  window.history.replaceState(null, '', url)
}
