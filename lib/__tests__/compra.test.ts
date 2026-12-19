import { describe, test, expect } from 'vitest'
import { destinoCompraRaquete, destinoCompraAchadinho } from '../compra'

const montado = 'https://www.mercadolivre.com.br/x/p/MLB1?matt_word=turaquete&matt_tool=94105833'
const base = { slug: 'r', name: 'R', affiliate_url: null as string | null, ml_url: null as string | null, source_url: null, is_active: true, fora_de_linha: false, brands: { name: 'B' } }

describe('destinoCompraRaquete (botão direto, sem /ir)', () => {
  test('link oficial + ativa: humano = meli.la como está; limpo = ml_url sem tag', () => {
    const d = destinoCompraRaquete({ ...base, affiliate_url: 'https://meli.la/abc', ml_url: 'https://www.mercadolivre.com.br/r/p/MLB9?matt_word=x&matt_tool=1&pdp_filters=a' })!
    expect(d.tipo).toBe('afiliado')
    expect(d.humano).toBe('https://meli.la/abc')
    expect(d.limpo).not.toMatch(/matt_|meli\.la/)
    expect(d.limpo).toContain('pdp_filters=a')
  })
  test('link oficial sem ml_url: limpo leva à ficha', () => {
    expect(destinoCompraRaquete({ ...base, affiliate_url: 'https://meli.la/abc' })!.limpo).toBe('/raquetes/r')
  })
  test('sem link oficial (montado): anúncio limpo para todos, nunca o montado', () => {
    const d = destinoCompraRaquete({ ...base, affiliate_url: montado })!
    expect(d.tipo).toBe('oficial')
    expect(d.humano).toBe(d.limpo)
    expect(d.humano).not.toMatch(/matt_/)
  })
  test('fora de linha ou inativa: busca do ML sem tag, mesmo com link oficial', () => {
    for (const extra of [{ fora_de_linha: true }, { is_active: false }]) {
      const d = destinoCompraRaquete({ ...base, affiliate_url: 'https://meli.la/abc', ...extra })!
      expect(d.tipo).toBe('busca')
      expect(d.humano).toBe(d.limpo)
      expect(d.humano).toContain('lista.mercadolivre.com.br')
      expect(d.humano).not.toMatch(/matt_|meli\.la/)
    }
  })
})

describe('destinoCompraAchadinho', () => {
  test('com link oficial: humano = link oficial; limpo = anúncio sem matt_', () => {
    const d = destinoCompraAchadinho({ url: 'https://www.mercadolivre.com.br/a/p/MLB1?matt_tool=1&pdp_filters=x', link_oficial: 'https://meli.la/zz' })!
    expect(d.humano).toBe('https://meli.la/zz')
    expect(d.limpo).toBe('https://www.mercadolivre.com.br/a/p/MLB1?pdp_filters=x')
  })
  test('link_oficial inválido (montado) é ignorado; anúncio fora do ML => null', () => {
    const d = destinoCompraAchadinho({ url: 'https://www.mercadolivre.com.br/a/p/MLB1', link_oficial: montado })!
    expect(d.humano).toBe(d.limpo)
    expect(destinoCompraAchadinho({ url: 'https://evil.example.com/x', link_oficial: 'https://meli.la/zz' })).toBeNull()
  })
})
