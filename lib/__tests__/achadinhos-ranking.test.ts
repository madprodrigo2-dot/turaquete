import { describe, test, expect } from 'vitest'
import { jaNoCatalogo, chaveMarca, montarRanking, idsMl, type CatalogoRaquete } from '../achadinhos-ranking'
import { classificar, type AchadinhoCandidato } from '../achadinhos'

const cat = (o: Partial<CatalogoRaquete>): CatalogoRaquete => ({ name: 'X', nome_base: null, slug: 'x', affiliate_url: null, brand: null, ...o })
const cand = (o: Partial<AchadinhoCandidato>): AchadinhoCandidato => ({
  item_id: 'MLB1', user_product_id: null, categoria: 'raquete', name: 'Raquete Beach Tennis', url: 'https://x/p/MLB1',
  image_url: null, price: 100, regular_price: 200, discount_pct: 50, seller_name: null, is_official_store: false,
  free_shipping: false, is_full: false, rating: null, promotion_type: null, installment_text: null, ...o,
})

describe('jaNoCatalogo', () => {
  test('marca + modelo no título = já temos (qualquer ano)', () => {
    const catalogo = [cat({ name: 'Shark Attack', nome_base: 'Attack', brand: 'Shark', slug: 'shark-attack' })]
    expect(jaNoCatalogo(cand({ name: 'Raquete De Beach Tennis Shark Attack 2024' }), catalogo)?.slug).toBe('shark-attack')
  })
  test('mesma marca mas outro modelo: não casa', () => {
    const catalogo = [cat({ name: 'Shark Attack', nome_base: 'Attack', brand: 'Shark' })]
    expect(jaNoCatalogo(cand({ name: 'Raquete De Beach Tennis Shark On Court 2022' }), catalogo)).toBeNull()
  })
  test('id de ML em comum com o affiliate_url do catálogo casa mesmo com título diferente', () => {
    const catalogo = [cat({ nome_base: 'Zzz', brand: 'Foo', affiliate_url: 'https://www.mercadolivre.com.br/x/up/MLBU123456789?matt_word=t' })]
    expect(jaNoCatalogo(cand({ name: 'Algo totalmente diferente', url: 'https://www.mercadolivre.com.br/y/up/MLBU123456789' }), catalogo)).not.toBeNull()
    expect([...idsMl('https://a/up/MLBU123456789?pdp_filters=item_id%3AMLB6984135136')].sort()).toEqual(['MLB6984135136', 'MLBU123456789'])
  })
})

describe('montarRanking', () => {
  const marcas = ['Shark', 'Pichau']
  test('ordena pelo % calculado, limita a N por marca e corta no top', () => {
    const cs = [
      cand({ item_id: 'a', name: 'Raquete Beach Tennis Shark A', discount_pct: 60, price: 10 }),
      cand({ item_id: 'b', name: 'Raquete Beach Tennis Shark B', discount_pct: 50, price: 11 }),
      cand({ item_id: 'c', name: 'Raquete Beach Tennis Shark C', discount_pct: 40, price: 12 }),
      cand({ item_id: 'd', name: 'Raquete Beach Tennis Foo D', discount_pct: 30, price: 13, seller_name: 'Loja' }),
    ]
    const r = montarRanking(cs, [], marcas, { top: 3, porMarca: 2 })
    expect(r.ranking.map(x => x.item_id)).toEqual(['a', 'b', 'd'])
    expect(r.cortadosPorMarca.map(x => x.item_id)).toEqual(['c'])
  })
  test('exclui raquetes do catálogo, mas não overgrips/bolas', () => {
    const catalogo = [cat({ name: 'Shark Attack', nome_base: 'Attack', brand: 'Shark' })]
    const cs = [
      cand({ item_id: 'r', name: 'Raquete Beach Tennis Shark Attack 2024' }),
      cand({ item_id: 'o', categoria: 'overgrip', name: 'Overgrip Beach Tennis Shark Attack' }),
    ]
    const r = montarRanking(cs, catalogo, marcas)
    expect(r.excluidosCatalogo.map(x => x.cand.item_id)).toEqual(['r'])
    expect(r.ranking.map(x => x.item_id)).toEqual(['o'])
  })
  test('anúncio repetido (mesmo vendedor, preço e referência) entra uma vez só', () => {
    const cs = [
      cand({ item_id: 'a', categoria: 'overgrip', name: 'Overgrip Beach Tennis Odissey 60', seller_name: 'ODISSEY', price: 282.9, regular_price: 449, discount_pct: 37 }),
      cand({ item_id: 'b', categoria: 'overgrip', name: 'Overgrip Odissey Premium Beach Tennis 60', seller_name: 'ODISSEY', price: 282.9, regular_price: 449, discount_pct: 37 }),
    ]
    expect(montarRanking(cs, [], marcas).ranking).toHaveLength(1)
  })
})

describe('chaveMarca e bolsas multiuso', () => {
  test('usa a marca do título e cai para o vendedor', () => {
    expect(chaveMarca({ name: 'Raquete Beach Tennis Pichau Malibu', seller_name: 'Loja X' }, ['Pichau'])).toBe('pichau')
    expect(chaveMarca({ name: 'Raquete Beach Tennis Foo', seller_name: 'Loja X' }, ['Pichau'])).toBe('loja x')
  })
  test('mochila multiuso (tênis/pádel/badminton) não é raqueteira de beach tennis', () => {
    expect(classificar({ name: 'Mochila Raqueteira Beach Tennis, Bolsa De Tênis, Bolsa De Padel Grande Badminton', domainId: 'MLB-TENNIS_BAGS' })).toBeNull()
    expect(classificar({ name: 'Raqueteira Beach Tennis Minimalist Blanc Bolsa', domainId: 'MLB-TENNIS_BAGS' })).toBe('raqueteira')
  })
})
