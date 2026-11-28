import { describe, test, expect } from 'vitest'
import { parseCatalogParams, parseFaixa, parseOrdem, applyFilterParams, catalogToParams, SORT_KEYS } from '../urlFilters'

const sp = (q: string) => new URLSearchParams(q)

describe('urlFilters', () => {
  test('sem params (ou fallback null) = sem filtros', () => {
    expect(parseCatalogParams(null).cores).toEqual([])
    expect(parseCatalogParams(sp('')).nivel).toBeNull()
    expect(parseFaixa(sp(''))).toBe('todas')
    expect(parseOrdem(sp(''), SORT_KEYS, 'lancamentos')).toBe('lancamentos')
  })
  test('valores válidos são lidos', () => {
    const s = parseCatalogParams(sp('nivel=iniciante&cor=preto,azul&nucleo=SOFT'))
    expect(s.nivel).toBe('iniciante')
    expect(s.cores).toEqual(['preto', 'azul'])
    expect(s.nucleo).toBe('SOFT')
    expect(parseFaixa(sp('faixa=' + encodeURIComponent('Até R$500')))).toBe('Até R$500')
    expect(parseOrdem(sp('ordem=menor-preco'), SORT_KEYS, 'lancamentos')).toBe('menor-preco')
  })
  test('valores desconhecidos são ignorados (link velho/errado não zera a lista)', () => {
    const s = parseCatalogParams(sp('nivel=mestre&cor=xyz,preto&peso=999'))
    expect(s.nivel).toBeNull()
    expect(s.cores).toEqual(['preto'])
    expect(s.peso).toBeNull()
    expect(parseFaixa(sp('faixa=barato'))).toBe('todas')
    expect(parseOrdem(sp('ordem=zzz'), SORT_KEYS, 'potencia')).toBe('potencia')
  })
  test('applyFilterParams preserva params alheios e remove os nulos', () => {
    expect(applyFilterParams('?utm_source=x&nivel=iniciante', { nivel: null, cor: 'preto' })).toBe('utm_source=x&cor=preto')
    expect(applyFilterParams('', { q: null, marca: null })).toBe('')
  })
  test('ida e volta: catalogToParams -> parse', () => {
    const state = { ...parseCatalogParams(null), cores: ['preto', 'rosa'], nivel: 'avancado', balance: null }
    const qs = applyFilterParams('', catalogToParams(state))
    expect(parseCatalogParams(sp(qs))).toMatchObject({ cores: ['preto', 'rosa'], nivel: 'avancado' })
    expect(catalogToParams(state, ['nivel']).nivel).toBeUndefined()
  })
})
