import { describe, test, expect } from 'vitest'
import { lerFiltros, filtrosParaParams, aplicarFiltros, temFiltro, contarPorCategoria, FILTROS_PADRAO } from '../achadinhosFiltros'
import type { AchadinhoCategoria } from '../achadinhos'

const sp = (q: string) => new URLSearchParams(q)
const it = (name: string, categoria: AchadinhoCategoria, discount_pct: number, price: number, first_seen_at = '2026-12-01T00:00:00Z') =>
  ({ name, categoria, discount_pct, price, first_seen_at })

describe('lerFiltros / filtrosParaParams', () => {
  test('sem params = padrão; valores inválidos são ignorados', () => {
    expect(lerFiltros(null)).toEqual(FILTROS_PADRAO)
    expect(lerFiltros(sp(''))).toEqual(FILTROS_PADRAO)
    expect(lerFiltros(sp('cat=meias&ordem=xx&desc=99'))).toEqual(FILTROS_PADRAO)
  })
  test('valores válidos são lidos e voltam ao escrever', () => {
    const f = lerFiltros(sp('cat=overgrip&ordem=menor-preco&desc=40'))
    expect(f).toEqual({ categoria: 'overgrip', ordem: 'menor-preco', descontoMin: 40, lojaOficial: false, freteGratis: false, full: false })
    expect(filtrosParaParams(f)).toEqual({ cat: 'overgrip', ordem: 'menor-preco', desc: '40', oficial: null, frete: null, full: null })
    expect(filtrosParaParams(FILTROS_PADRAO)).toEqual({ cat: null, ordem: null, desc: null, oficial: null, frete: null, full: null })
    const g = lerFiltros(sp('oficial=1&frete=1&full=1'))
    expect(g).toMatchObject({ lojaOficial: true, freteGratis: true, full: true })
    expect(filtrosParaParams(g)).toMatchObject({ oficial: '1', frete: '1', full: '1' })
    expect(lerFiltros(sp('oficial=0&frete=sim'))).toEqual(FILTROS_PADRAO)
    expect(temFiltro(g)).toBe(true)
    // o agrupamento de parecidos é fixo: ?agrupar=0 (link antigo) é ignorado
    expect(lerFiltros(sp('agrupar=0'))).toEqual(FILTROS_PADRAO)
    expect(temFiltro(f)).toBe(true)
    expect(temFiltro(FILTROS_PADRAO)).toBe(false)
  })
})

describe('aplicarFiltros', () => {
  const lista = [
    it('A', 'raquete', 35, 500),
    it('B', 'bola', 60, 40, '2026-12-02T00:00:00Z'),
    it('C', 'raquete', 22, 300),
    it('D', 'overgrip', 45, 30),
  ]
  test('categoria e desconto mínimo', () => {
    expect(aplicarFiltros(lista, { ...FILTROS_PADRAO, categoria: 'raquete' }).map(i => i.name)).toEqual(['A', 'C'])
    expect(aplicarFiltros(lista, { ...FILTROS_PADRAO, descontoMin: 40 }).map(i => i.name)).toEqual(['B', 'D'])
  })
  test('ordenações', () => {
    expect(aplicarFiltros(lista, FILTROS_PADRAO).map(i => i.name)).toEqual(['B', 'D', 'A', 'C'])
    expect(aplicarFiltros(lista, { ...FILTROS_PADRAO, ordem: 'menor-preco' }).map(i => i.name)).toEqual(['D', 'B', 'C', 'A'])
    expect(aplicarFiltros(lista, { ...FILTROS_PADRAO, ordem: 'maior-preco' }).map(i => i.name)).toEqual(['A', 'C', 'B', 'D'])
    expect(aplicarFiltros(lista, { ...FILTROS_PADRAO, ordem: 'recentes' })[0].name).toBe('B')
  })
  test('não altera a lista original e conta por categoria', () => {
    const copia = [...lista]
    aplicarFiltros(lista, { ...FILTROS_PADRAO, ordem: 'menor-preco' })
    expect(lista).toEqual(copia)
    expect(contarPorCategoria(lista)).toEqual({ raquete: 2, overgrip: 1, bola: 1, raqueteira: 0 })
  })
})

describe('filtros de loja/envio (combináveis)', () => {
  const base = { categoria: 'raquete' as const, discount_pct: 30, price: 100, first_seen_at: '', name: 'x' }
  const lista = [
    { ...base, name: 'A', is_official_store: true, free_shipping: true, is_full: false },
    { ...base, name: 'B', is_official_store: true, free_shipping: false, is_full: true },
    { ...base, name: 'C', is_official_store: false, free_shipping: true, is_full: true },
  ]
  test('cada toggle filtra e eles se combinam (E)', () => {
    expect(aplicarFiltros(lista, { ...FILTROS_PADRAO, lojaOficial: true }).map(i => i.name).sort()).toEqual(['A', 'B'])
    expect(aplicarFiltros(lista, { ...FILTROS_PADRAO, freteGratis: true }).map(i => i.name).sort()).toEqual(['A', 'C'])
    expect(aplicarFiltros(lista, { ...FILTROS_PADRAO, full: true }).map(i => i.name).sort()).toEqual(['B', 'C'])
    expect(aplicarFiltros(lista, { ...FILTROS_PADRAO, lojaOficial: true, freteGratis: true }).map(i => i.name)).toEqual(['A'])
    expect(aplicarFiltros(lista, { ...FILTROS_PADRAO, lojaOficial: true, freteGratis: true, full: true })).toEqual([])
  })
})
