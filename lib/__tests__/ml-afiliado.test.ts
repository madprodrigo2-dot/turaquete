import { describe, test, expect } from 'vitest'
import { isLinkOficialMl, validarLinkOficial, normalizarUrlProdutoMl, semParametrosMatt, idsAnuncioMl } from '../ml-afiliado'

describe('isLinkOficialMl', () => {
  test('aceita os links curtos do Gerador oficial', () => {
    expect(isLinkOficialMl('https://mercadolivre.com/sec/2abcXYZ')).toBe(true)
    expect(isLinkOficialMl('https://www.mercadolivre.com.br/social/turaquete')).toBe(true)
    expect(isLinkOficialMl('https://meli.la/1AbCdEf')).toBe(true)
  })
  test('recusa link montado com matt_word/matt_tool e URL de produto', () => {
    expect(isLinkOficialMl('https://www.mercadolivre.com.br/x/p/MLB123456?matt_word=turaquete&matt_tool=94105833')).toBe(false)
    expect(isLinkOficialMl('https://www.mercadolivre.com.br/x/p/MLB123456')).toBe(false)
    expect(isLinkOficialMl('https://mercadolivre.com/sec/abc?matt_tool=1')).toBe(false)
    expect(isLinkOficialMl('https://meli.la/')).toBe(false)
    expect(isLinkOficialMl('https://evil.com/sec/abc')).toBe(false)
    expect(isLinkOficialMl(null)).toBe(false)
  })
  test('validarLinkOficial: vazio é ok (apaga), montado dá mensagem', () => {
    expect(validarLinkOficial('')).toBeNull()
    expect(validarLinkOficial('https://meli.la/1AbC')).toBeNull()
    expect(validarLinkOficial('https://www.mercadolivre.com.br/x/p/MLB1?matt_word=t')).toMatch(/Gerador de link oficial/)
  })
})

describe('URL do produto (ml_url)', () => {
  test('tira matt_* e mantém pdp_filters', () => {
    expect(semParametrosMatt('https://www.mercadolivre.com.br/x/p/MLB74843844?pdp_filters=item_id%3AMLB7079080698&matt_word=turaquete&matt_tool=94105833'))
      .toBe('https://www.mercadolivre.com.br/x/p/MLB74843844?pdp_filters=item_id%3AMLB7079080698')
    expect(semParametrosMatt('https://www.mercadolivre.com.br/x/up/MLBU1?matt_word=t&matt_tool=9')).toBe('https://www.mercadolivre.com.br/x/up/MLBU1')
  })
  test('normalizarUrlProdutoMl valida host e recusa link curto', () => {
    expect(normalizarUrlProdutoMl('')).toEqual({ ok: true, url: null })
    expect(normalizarUrlProdutoMl('https://produto.mercadolivre.com.br/MLB-123456-x-_JM?matt_word=t')).toEqual({ ok: true, url: 'https://produto.mercadolivre.com.br/MLB-123456-x-_JM' })
    expect(normalizarUrlProdutoMl('https://meli.la/abc').ok).toBe(false)
    expect(normalizarUrlProdutoMl('https://www.mercadolivre.com.br/social/turaquete').ok).toBe(false)
    expect(normalizarUrlProdutoMl('https://amazon.com.br/x').ok).toBe(false)
  })
  test('idsAnuncioMl normaliza MLB-123', () => {
    expect([...idsAnuncioMl('https://produto.mercadolivre.com.br/MLB-7999340086-x')]).toEqual(['MLB7999340086'])
    expect(idsAnuncioMl('/p/MLB52902321?pdp_filters=item_id:MLB5113140531').size).toBe(2)
  })
})
