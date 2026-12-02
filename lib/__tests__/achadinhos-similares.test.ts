import { describe, test, expect } from 'vitest'
import { saoParecidos, agruparSimilares, tokensModelo, type ItemSimilar } from '../achadinhos-similares'

const it = (o: Partial<ItemSimilar> & { name: string; price: number }): ItemSimilar => ({
  categoria: 'raquete', discount_pct: 30, image_url: null, seller_name: null, ...o,
})

describe('caso real: Shark On Court duplicada no carrossel', () => {
  // Mesma foto (bytes idênticos) publicada com URLs diferentes; títulos "Fibra" x "Fib." e preços 2,7% distantes.
  const a = it({ name: 'Raquete Beach Tennis Shark On Court - Fibra Vidro + Carbono', price: 332.63, seller_name: 'SHARK',
    image_url: 'https://http2.mlstatic.com/D_Q_NP_2X_677639-MLB92718454403_092025-E.webp' })
  const b = it({ name: 'Raquete Beach Tennis Shark On Court - Fib. Vidro + Carbono', price: 341.62, seller_name: 'SHARK',
    image_url: 'https://http2.mlstatic.com/D_Q_NP_2X_631766-MLB92711437394_092025-E.webp' })
  test('URLs diferentes mas mesmo hash de conteúdo => parecidos (mesmo com preço bem diferente)', () => {
    const longe = { ...b, price: 500 }
    expect(saoParecidos(a, longe)).toBe(false)                       // sem hash: URLs diferentes não bastam
    expect(saoParecidos({ ...a, image_hash: 'abc123' }, { ...longe, image_hash: 'abc123' })).toBe(true)
    expect(saoParecidos({ ...a, image_hash: 'abc123' }, { ...longe, image_hash: 'zzz999' })).toBe(false)
  })
  test('sem hash, a abreviação "Fib." = "Fibra" já junta os dois pelo título + preço', () => {
    expect(saoParecidos(a, b)).toBe(true)
    expect(agruparSimilares([a, b])).toHaveLength(1)
    expect(agruparSimilares([a, b])[0].principal.price).toBe(332.63)
  })
})

describe('F: modelo do título + foto parecida por pixels (as duas coincidem)', () => {
  const sig = (v: number, delta = 0) => Array.from({ length: 256 }, (_, i) => Math.max(0, Math.min(255, v + (i % 7) * 10 + delta)).toString(16).padStart(2, '0')).join('')
  const base = { name: 'Raquete De Beach Tennis Shark On Court 2022 Com Capa', seller_name: 'X', image_url: 'https://x/1.webp' }
  const a = it({ ...base, price: 332.63, image_sig: sig(100) })
  const b = it({ ...base, name: 'Raquete Beach Tennis Shark On Court - Fibra Vidro + Carbono', price: 339.99, image_url: 'https://x/2.webp', image_sig: sig(100, 3) })
  test('mesmo modelo (sem ano/material/capa) + preço ±5% + foto parecida => agrupa', () => {
    expect(saoParecidos(a, b)).toBe(true)
  })
  test('mesmo modelo e preço, mas foto diferente (outro ângulo) => NÃO agrupa (caso do terceiro On Court)', () => {
    const c = it({ ...base, name: 'Raquete Beach Tennis Shark On Court - Fibra Vidro + Carbono', price: 339.99, image_url: 'https://x/3.webp', image_sig: sig(100, 60) })
    expect(saoParecidos(a, c)).toBe(false)
  })
  test('foto parecida mas modelo diferente => NÃO agrupa', () => {
    const d = it({ name: 'Raquete Beach Tennis Shark Elite 2024', price: 335, seller_name: 'Y', image_url: 'https://x/4.webp', image_sig: sig(100, 1) })
    expect(saoParecidos(a, d)).toBe(false)
  })
  test('mesmo modelo e foto parecida, mas preço >5% => NÃO agrupa', () => {
    expect(saoParecidos(a, { ...b, price: 400 })).toBe(false)
  })
  test('sem assinatura da foto, F não se aplica', () => {
    expect(saoParecidos({ ...a, image_sig: null }, b)).toBe(false)
  })
  test('tokensModelo ignora ano, material e extras', () => {
    expect([...tokensModelo('Raquete Beach Tennis Shark On Court 2022 + Capa Fibra Vidro')].sort()).toEqual(['court', 'on', 'shark'])
  })
})

describe('saoParecidos', () => {
  test('A: mesma imagem exata', () => {
    const a = it({ name: 'Raquete Zand Z Fiber C/ Brinde', price: 257.57, image_url: 'https://x/a.webp', seller_name: 'ZAND' })
    const b = it({ name: 'Raquete Beach Tennis Zand Z Fiber + Brinde', price: 269.55, image_url: 'https://x/a.webp', seller_name: 'ZAND' })
    expect(saoParecidos(a, b)).toBe(true)
  })
  test('B: título quase igual e preço dentro de 3%', () => {
    const a = it({ name: 'Raquete De Beach Tennis Shark Elite 2024', price: 689.93 })
    const b = it({ name: 'Raquete de beach tennis Shark Elite 2024', price: 689.99 })
    expect(saoParecidos(a, b)).toBe(true)
  })
  test('B: modelos diferentes da mesma marca com preço igual NÃO são parecidos', () => {
    const a = it({ name: 'Raquete Beach Tennis Pichau Hawaiian Waves, Carbono 3K, EVA 15', price: 399.99, seller_name: 'Pichau' })
    const b = it({ name: 'Raquete Beach Tennis Pichau Midnight Miami, Carbono 18K, EVA 15', price: 399.99, seller_name: 'Pichau' })
    expect(saoParecidos(a, b)).toBe(false)
  })
  test('B: mesmo título mas preço muito diferente não agrupa (material/versão distinta)', () => {
    const a = it({ name: 'Raquete Beach Tennis Pichau Hawaiian Waves Carbono', price: 373.24 })
    const b = it({ name: 'Raquete Beach Tennis Pichau Hawaiian Waves Carbono', price: 399.99 })
    expect(saoParecidos(a, b)).toBe(false)
  })
  test('C: acessório do mesmo vendedor com preço dentro de 1% (caso das raqueteiras BBS)', () => {
    const a = it({ categoria: 'raqueteira', name: 'Raqueteira De Beach Tennis Mochila Para Jogo De Beach Tennis', price: 83.37, seller_name: 'BBS' })
    const b = it({ categoria: 'raqueteira', name: 'Raqueteira Para Beach Tennis De Alto Padrão Super Versátil', price: 83.68, seller_name: 'BBS' })
    expect(saoParecidos(a, b)).toBe(true)
  })
  test('C não vale para raquetes, nem entre vendedores diferentes, nem entre categorias diferentes', () => {
    const r1 = it({ name: 'Raquete Alfa Modelo X', price: 400, seller_name: 'Loja' })
    const r2 = it({ name: 'Raquete Beta Modelo Y', price: 401, seller_name: 'Loja' })
    expect(saoParecidos(r1, r2)).toBe(false)
    const a = it({ categoria: 'bola', name: 'Bola A', price: 50, seller_name: 'X' })
    expect(saoParecidos(a, { ...a, name: 'Bola B', seller_name: 'Y' })).toBe(false)
    expect(saoParecidos(a, { ...a, name: 'Bola B', categoria: 'overgrip' })).toBe(false)
  })
})

describe('agruparSimilares', () => {
  test('o de menor preço é o principal e os outros ficam como similares', () => {
    const lista = [
      it({ name: 'Overgrip Odissey Premium Pro 3 Unidades Roxo', categoria: 'overgrip', price: 27.9, seller_name: 'ODISSEY' }),
      it({ name: 'Overgrip Odissey Premium Pro Rosa Kit 3 Unid', categoria: 'overgrip', price: 27.8, seller_name: 'ODISSEY' }),
      it({ name: 'Raquete Beach Tennis Foo X', price: 900 }),
    ]
    const g = agruparSimilares(lista)
    expect(g).toHaveLength(2)
    expect(g[0].principal.price).toBe(27.8)
    expect(g[0].similares).toHaveLength(1)
    expect(g[1].similares).toHaveLength(0)
  })
  test('transitividade: A~B e B~C juntam os três; entrada vazia dá lista vazia', () => {
    const a = it({ categoria: 'bola', name: 'Bola A', price: 50, seller_name: 'S' })
    const b = it({ categoria: 'bola', name: 'Bola B outra', price: 50.3, seller_name: 'S' })
    const c = it({ categoria: 'bola', name: 'Bola C diferente', price: 50.6, seller_name: 'S' })
    expect(agruparSimilares([a, b, c])).toHaveLength(1)
    expect(agruparSimilares([])).toEqual([])
  })
})
