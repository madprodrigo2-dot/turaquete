import { describe, it, expect } from 'vitest'
import { precoExibivel, linkAfiliadoPermitido, PRECO_MAX_DIAS } from '../preco'

const AGORA = new Date('2026-12-18T12:00:00Z').getTime()
const diasAtras = (d: number) => new Date(AGORA - d * 24 * 60 * 60 * 1000).toISOString()
const base = { price: 899, price_updated_at: diasAtras(1), last_sync_status: 'ok', is_active: true, fora_de_linha: false }

describe('precoExibivel', () => {
  it('mostra preço sincronizado recentemente', () => {
    expect(precoExibivel(base, AGORA)).toBe(true)
    expect(precoExibivel({ ...base, price_updated_at: diasAtras(PRECO_MAX_DIAS) }, AGORA)).toBe(true)
  })
  it('esconde preço com mais de 10 dias ou sem data', () => {
    expect(precoExibivel({ ...base, price_updated_at: diasAtras(PRECO_MAX_DIAS + 0.1) }, AGORA)).toBe(false)
    expect(precoExibivel({ ...base, price_updated_at: null }, AGORA)).toBe(false)
  })
  it('esconde se o último sync falhou (null conta como ok)', () => {
    expect(precoExibivel({ ...base, last_sync_status: 'no_price' }, AGORA)).toBe(false)
    expect(precoExibivel({ ...base, last_sync_status: null }, AGORA)).toBe(true)
  })
  it('esconde em raquete inativa ou fora de linha, e preço nulo/zero', () => {
    expect(precoExibivel({ ...base, is_active: false }, AGORA)).toBe(false)
    expect(precoExibivel({ ...base, fora_de_linha: true }, AGORA)).toBe(false)
    expect(precoExibivel({ ...base, price: null }, AGORA)).toBe(false)
    expect(precoExibivel({ ...base, price: 0 }, AGORA)).toBe(false)
  })
})

describe('linkAfiliadoPermitido', () => {
  const url = 'https://meli.la/abc'
  it('nunca para link montado à mão', () => {
    expect(linkAfiliadoPermitido({ affiliate_url: 'https://www.mercadolivre.com.br/x/p/MLB1?matt_word=t&matt_tool=1' })).toBe(false)
    expect(linkAfiliadoPermitido({ affiliate_url: 'https://www.mercadolivre.com.br/x/p/MLB1' })).toBe(false)
  })
  it('só para raquete ativa e em linha com link', () => {
    expect(linkAfiliadoPermitido({ affiliate_url: url, is_active: true, fora_de_linha: false })).toBe(true)
    expect(linkAfiliadoPermitido({ affiliate_url: url, is_active: null })).toBe(true)
    expect(linkAfiliadoPermitido({ affiliate_url: url, is_active: false })).toBe(false)
    expect(linkAfiliadoPermitido({ affiliate_url: url, fora_de_linha: true })).toBe(false)
    expect(linkAfiliadoPermitido({ affiliate_url: null })).toBe(false)
  })
})
