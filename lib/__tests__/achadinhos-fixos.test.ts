import { describe, it, expect } from 'vitest'
import { lerPdp, camposRefresco, precisaRefresco, montarVitrineFixa, FIXO_REFRESCO_HORAS } from '../achadinhos-fixos'
import type { ItemCuradoria } from '../achadinhos-curadoria'

const item = (o: Partial<ItemCuradoria>): ItemCuradoria => ({
  item_id: 'MLB1', categoria: 'bola', name: 'x', price: 30, regular_price: 40, discount_pct: 25, seller_name: null,
  is_official_store: false, is_full: false, rating: null, seen_count: 1, ativo: true, image_url: null, image_hash: null,
  image_sig: null, n_reviews: null, avg_rating: null, cliques30d: 0, vitrine_secao: null, ...o,
} as ItemCuradoria)

describe('lerPdp / camposRefresco', () => {
  it('lê price direto ou em data', () => {
    expect(lerPdp({ price: 10 }).price).toBe(10)
    expect(lerPdp({ data: { price: 20, regularPrice: 25 } })).toMatchObject({ price: 20, regularPrice: 25 })
    expect(lerPdp(null).price).toBeNull()
  })
  it('com preço: ativa e calcula desconto só se a referência for maior', () => {
    const c = camposRefresco({ price: 80, regularPrice: 100, availability: null }, 'T')
    expect(c).toMatchObject({ price: 80, regular_price: 100, discount_pct: 20, ativo: true, last_seen_at: 'T', fixo_sync_status: 'ok' })
    expect(camposRefresco({ price: 80, regularPrice: 70, availability: null }, 'T')).toMatchObject({ regular_price: 80, discount_pct: 0 })
  })
  it('sem preço: desativa sem mexer no preço', () => {
    const c = camposRefresco({ price: null, regularPrice: null, availability: null }, 'T')
    expect(c).toEqual({ ativo: false, fixo_sync_at: 'T', fixo_sync_status: 'sem_preco' })
  })
})

describe('precisaRefresco', () => {
  it('1x por janela', () => {
    const agora = Date.parse('2026-12-18T12:00:00Z')
    expect(precisaRefresco(null, agora)).toBe(true)
    expect(precisaRefresco(new Date(agora - 3_600_000).toISOString(), agora)).toBe(false)
    expect(precisaRefresco(new Date(agora - FIXO_REFRESCO_HORAS * 3_600_000).toISOString(), agora)).toBe(true)
  })
})

describe('montarVitrineFixa', () => {
  it('só fixos ativos, na ordem fixo_rank por seção; tira quem estava e não é mais', () => {
    const r = montarVitrineFixa([
      item({ item_id: 'B2', categoria: 'bola', fixo: true, fixo_rank: 2 }),
      item({ item_id: 'B1', categoria: 'bola', fixo: true, fixo_rank: 1, vitrine_secao: 'bola' }),
      item({ item_id: 'B3', categoria: 'bola', fixo: true, fixo_rank: 3, ativo: false, vitrine_secao: 'bola' }),
      item({ item_id: 'G1', categoria: 'overgrip', fixo: true, fixo_rank: 1 }),
      item({ item_id: 'X', categoria: 'bola', fixo: false, vitrine_secao: 'bola' }),
    ])
    expect(r.vitrine.map(v => `${v.secao}:${v.item.item_id}:${v.rank}`)).toEqual(['overgrip:G1:1', 'bola:B1:1', 'bola:B2:2'])
    expect(r.porSecao).toMatchObject({ bola: 2, overgrip: 1, raquete: 0, raqueteira: 0 })
    expect(r.cortes.inativo).toBe(1)
    expect(r.entraram.sort()).toEqual(['B2', 'G1'])
    expect(r.sairam.sort()).toEqual(['B3', 'X'])
  })
})
