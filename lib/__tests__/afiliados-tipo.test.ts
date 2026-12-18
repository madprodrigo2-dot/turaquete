import { describe, test, expect } from 'vitest'
import { tipoAfiliado } from '../afiliados-tipo'

const montado = 'https://www.mercadolivre.com.br/x/p/MLB1?matt_word=turaquete&matt_tool=94105833'
const base = { is_active: true, fora_de_linha: false, affiliate_url: null, source_url: null, price_updated_at: '2026-12-18' }

describe('tipoAfiliado (/admin/afiliados)', () => {
  test('ativa e em linha sem link oficial: refazer', () => {
    expect(tipoAfiliado({ ...base, affiliate_url: montado })).toBe('montado')
  })
  test('fora de linha ou inativa sem link oficial: não precisa refazer', () => {
    expect(tipoAfiliado({ ...base, affiliate_url: montado, fora_de_linha: true })).toBe('fora_linha')
    expect(tipoAfiliado({ ...base, affiliate_url: montado, is_active: false })).toBe('fora_linha')
  })
  test('link oficial: afiliado; inativa com link oficial continua em inativos', () => {
    expect(tipoAfiliado({ ...base, affiliate_url: 'https://meli.la/abc' })).toBe('afiliado')
    expect(tipoAfiliado({ ...base, affiliate_url: 'https://meli.la/abc', is_active: false })).toBe('inativos')
    expect(tipoAfiliado({ ...base, affiliate_url: 'https://meli.la/abc', price_updated_at: null })).toBe('sem_preco')
  })
})
