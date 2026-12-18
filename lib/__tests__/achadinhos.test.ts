/**
 * Filtro de achadinhos: só raquetes/overgrips/bolas/raqueteiras de beach tennis. Nomes reais vistos no PLP do ML.
 */
import { describe, test, expect } from 'vitest'
import { classificar, normalizarItem, linkAnuncioMl } from '../achadinhos'

const R = 'MLB-PADDLE_TENNIS_RACKETS'
const G = 'MLB-GRIPS_AND_OVERGRIPS'
const B = 'MLB-TENNIS_BALLS'
const T = 'MLB-TENNIS_BAGS'
const c = (name: string, domainId: string) => classificar({ name, domainId })

describe('classificar', () => {
  test('raquetes de beach tennis entram (inclusive com capa/brinde e sem a palavra "beach" se a marca é de BT)', () => {
    expect(c('Raquete Beach Tennis Pichau Hawaiian Waves, Carbono 3k', R)).toBe('raquete')
    expect(c('Raquete De Beach Tennis Shark On Court 2022 + Capa', R)).toBe('raquete')
    expect(c('Raquete Mormaii Vitória Marchezini Ii Beach Tennis + Brindes', R)).toBe('raquete')
    expect(c('Raquete André Baran Kona Gladiator 2025 Eva Soft Carbono 3k', R)).toBe('raquete')
  })
  test('kits de várias raquetes, infantil, pádel e acessórios de raquete ficam fora', () => {
    expect(c('Kit 2 Raquetes De Beach Tennis Com Bolinha Original Praia', R)).toBeNull()
    expect(c('Kit Com 2 Raquetes Beach Tennis Pichau Midnight + Kit Bolas', R)).toBeNull()
    expect(c('Raquete Infantil Alfa Kids Beach Tennis Leve 280g+ Carbon3k', R)).toBeNull()
    expect(c('Raquete De Pádel Shark Boost Pro 2025', R)).toBeNull()
    expect(c('Protetor De Cabeça De Raquete Ama Sports 2027 Beach Tennis', R)).toBeNull()
    expect(c('2 Fitas Protetora Cabeça De Raquete Tennis Beach Tennis', R)).toBeNull()
  })
  test('roupa, calçado, óculos, redes, limpeza e relógios ficam fora', () => {
    for (const n of [
      'Conjunto Fitness Vestido Short Beach Tennis Academia Kit Top',
      'Tornozeleira De Strass Estilo Tennis Feminina Prateado 32 Cm',
      'Meia Calçado Bota Neoprene Beach Tennis Esportes Areia Praia',
      'Óculos Esportivo De Sol Ciclismo Corrida Beach Tennis Uv400',
      'Rede De Beach Tennis Oficial Azul',
      'Escova Limpeza Areia Dos Pés Beach Tennis Frescobol Voleibol',
      'Smartwatch Wearzone Dune Gps Beach Tennis Amoled 5atm',
    ]) expect(c(n, R)).toBeNull()
  })
  test('overgrips, bolas e raqueteiras de beach tennis entram; sacos de bolas e itens sem "beach" não', () => {
    expect(c('Kit 5 Un Overgrip Raquete Beach Furado Wilson - Env Imediato', G)).toBe('overgrip')
    expect(c('Bola De Beach Tennis Ama Sport Pink Pac Com 3 Unidades', B)).toBe('bola')
    expect(c('Raqueteira Beach Tennis Minimalist Blanc Bolsa', T)).toBe('raqueteira')
    expect(c('Capa Para Raquete De Beach Tennis Robin Söderling', T)).toBe('raqueteira')
    expect(c('Saco Para 20 Bolas De Beach Tennis Ou Tênis, Porta Bolas', B)).toBeNull()
    expect(c('Kit 6 Overgrip Fita Pu Antiderrapante Raquete Tennis Padel', G)).toBe('nao_beach')
  })
})

describe('normalizarItem', () => {
  const base = { name: 'Raquete Beach Tennis Pichau Malibu, Carbono 3K', domainId: R, itemId: 'MLB1', url: 'https://x/p/MLB1', price: 400, regularPrice: 1000, isSponsored: false }
  test('calcula o % por nós (não usa só o declarado) e exige >= 20%', () => {
    const ok = normalizarItem({ ...base, discountPercentage: 99 })
    expect('ok' in ok && ok.ok.discount_pct).toBe(60)
    expect(normalizarItem({ ...base, price: 900 })).toEqual({ descartado: 'desconto_baixo' })
  })
  test('sem preço de referência, patrocinado ou sem item_id: descarta', () => {
    expect(normalizarItem({ ...base, regularPrice: null })).toEqual({ descartado: 'sem_preco_ou_desconto' })
    expect(normalizarItem({ ...base, isSponsored: true })).toEqual({ descartado: 'patrocinado' })
    expect(normalizarItem({ ...base, itemId: null })).toEqual({ descartado: 'sem_item_id' })
  })
})

describe('linkAnuncioMl', () => {
  test('nunca acrescenta tag de afiliado (regras do programa ML)', () => {
    expect(linkAnuncioMl('https://a.com/b')).toBe('https://a.com/b')
    expect(linkAnuncioMl('https://a.com/b?pdp_filters=item_id%3AMLB1')).toBe('https://a.com/b?pdp_filters=item_id%3AMLB1')
  })
  test('remove matt_* que já venha na URL', () => {
    expect(linkAnuncioMl('https://a.com/b?x=1&matt_word=t&matt_tool=9')).toBe('https://a.com/b?x=1')
  })
})
