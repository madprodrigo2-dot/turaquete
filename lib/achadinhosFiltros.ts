// Filtros da página /achadinhos, espelhados na URL (?cat=&ordem=&desc=). Mesmo padrão de lib/urlFilters.ts (catálogo):
// valores desconhecidos são ignorados, e o valor padrão sai da URL.
import type { AchadinhoCategoria } from './achadinhos'
import type { ParamsLike } from './urlFilters'

export const CATEGORIAS = ['raquete', 'overgrip', 'bola', 'raqueteira'] as const
export const ORDENS = ['desconto', 'menor-preco', 'maior-preco', 'recentes'] as const
export const DESCONTOS_MIN = [20, 30, 40, 50] as const

export type Ordem = (typeof ORDENS)[number]

export const ORDEM_LABEL: Record<Ordem, string> = {
  desconto: 'Maior desconto',
  'menor-preco': 'Menor preço',
  'maior-preco': 'Maior preço',
  recentes: 'Vistos há pouco',
}
export const CATEGORIA_LABEL_PLURAL: Record<AchadinhoCategoria, string> = {
  raquete: 'Raquetes', overgrip: 'Overgrips', bola: 'Bolas', raqueteira: 'Raqueteiras',
}

export interface FiltrosAchadinhos {
  categoria: AchadinhoCategoria | null
  ordem: Ordem
  descontoMin: number          // 0 = sem mínimo extra (a lista já parte de 30%: critério base)
  lojaOficial: boolean
  freteGratis: boolean
  full: boolean
}

export const FILTROS_PADRAO: FiltrosAchadinhos = { categoria: null, ordem: 'desconto', descontoMin: 0, lojaOficial: false, freteGratis: false, full: false }

export function lerFiltros(sp: ParamsLike | null): FiltrosAchadinhos {
  if (!sp) return FILTROS_PADRAO
  const cat = sp.get('cat')
  const ordem = sp.get('ordem')
  const desc = Number(sp.get('desc'))
  return {
    categoria: (CATEGORIAS as readonly string[]).includes(cat ?? '') ? (cat as AchadinhoCategoria) : null,
    ordem: (ORDENS as readonly string[]).includes(ordem ?? '') ? (ordem as Ordem) : 'desconto',
    descontoMin: (DESCONTOS_MIN as readonly number[]).includes(desc) ? desc : 0,
    lojaOficial: sp.get('oficial') === '1',
    freteGratis: sp.get('frete') === '1',
    full: sp.get('full') === '1',
  }
}

// Valores para escrever na URL (null = sai da URL), no formato de replaceUrlParams.
export function filtrosParaParams(f: FiltrosAchadinhos): Record<string, string | null> {
  return {
    cat: f.categoria,
    ordem: f.ordem !== 'desconto' ? f.ordem : null,
    desc: f.descontoMin > 0 ? String(f.descontoMin) : null,
    oficial: f.lojaOficial ? '1' : null,
    frete: f.freteGratis ? '1' : null,
    full: f.full ? '1' : null,
  }
}

export function temFiltro(f: FiltrosAchadinhos): boolean {
  return f.categoria !== null || f.ordem !== 'desconto' || f.descontoMin > 0 || f.lojaOficial || f.freteGratis || f.full
}

interface ItemFiltravel {
  categoria: AchadinhoCategoria
  discount_pct: number
  price: number
  first_seen_at: string
  name: string
  is_official_store?: boolean
  free_shipping?: boolean
  is_full?: boolean
}

export function aplicarFiltros<T extends ItemFiltravel>(items: T[], f: FiltrosAchadinhos): T[] {
  let out = items.filter(i => (f.categoria ? i.categoria === f.categoria : true) && i.discount_pct >= f.descontoMin
    && (!f.lojaOficial || i.is_official_store === true) && (!f.freteGratis || i.free_shipping === true) && (!f.full || i.is_full === true))
  out = [...out]
  const porDesconto = (a: T, b: T) => b.discount_pct - a.discount_pct || a.price - b.price
  if (f.ordem === 'menor-preco') out.sort((a, b) => a.price - b.price || b.discount_pct - a.discount_pct)
  else if (f.ordem === 'maior-preco') out.sort((a, b) => b.price - a.price || b.discount_pct - a.discount_pct)
  else if (f.ordem === 'recentes') out.sort((a, b) => (b.first_seen_at || '').localeCompare(a.first_seen_at || '') || porDesconto(a, b))
  else out.sort(porDesconto)
  return out
}

export function contarPorCategoria(items: Array<{ categoria: AchadinhoCategoria }>): Record<AchadinhoCategoria, number> {
  const c: Record<AchadinhoCategoria, number> = { raquete: 0, overgrip: 0, bola: 0, raqueteira: 0 }
  for (const i of items) c[i.categoria]++
  return c
}
