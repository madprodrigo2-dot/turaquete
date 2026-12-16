import { describe, test, expect } from 'vitest'
import {
  motivoCorte, descontoCrivel, pontuar, montarVitrine, mediana, noTercoMaisBarato, CUPOS, FOLGA_HISTERESE, POR_MARCA,
  type ItemCuradoria,
} from '../achadinhos-curadoria'
import { tituloCurto, palavrasNovas } from '../achadinhos-titulo'
import { validarBlurb, hashFatos, type FatosBlurb } from '../achadinhos-blurb'

let seq = 0
const item = (o: Partial<ItemCuradoria> = {}): ItemCuradoria => ({
  item_id: `MLB${++seq}`, categoria: 'bola', name: `Kit 3 Bolas Beach Tennis Marca${seq}`, price: 50, regular_price: 80,
  discount_pct: 38, seller_name: `VENDEDOR${seq}`, is_official_store: false, is_full: false, rating: 4.8, seen_count: 5, ativo: true,
  image_url: `https://img/${seq}.jpg`, image_hash: null, image_sig: null, n_reviews: 15, avg_rating: 4.8, cliques30d: 0,
  vitrine_secao: null, ...o,
})

describe('filtros da vitrine', () => {
  test('raquete fora do catálogo de marcas, inativo e visto uma vez só ficam fora (loja oficial: uma vez basta)', () => {
    expect(motivoCorte(item({ categoria: 'raquete', marca_catalogo: false }), 50)).toBe('raquete_fora_catalogo')
    expect(motivoCorte(item({ categoria: 'raquete', marca_catalogo: true }), 50)).toBeNull()
    expect(motivoCorte(item({ ativo: false }), 50)).toBe('inativo')
    expect(motivoCorte(item({ seen_count: 1 }), 50)).toBe('poucas_vezes')
    expect(motivoCorte(item({ seen_count: 1, is_official_store: true }), 50)).toBeNull()
    expect(motivoCorte(item(), 50)).toBeNull()
  })
  test('com opiniões: nota >= 4,0 com 2+ opiniões, ou loja oficial com >= 4,0', () => {
    expect(motivoCorte(item({ rating: 3.9, avg_rating: 3.9 }), 50)).toBe('nota')
    expect(motivoCorte(item({ rating: 4.0, n_reviews: 2 }), 50)).toBeNull()
    expect(motivoCorte(item({ n_reviews: 1 }), 50)).toBe('nota')
    expect(motivoCorte(item({ n_reviews: 1, is_official_store: true }), 50)).toBeNull()
    expect(motivoCorte(item({ rating: 3.9, is_official_store: true }), 50)).toBe('nota')
  })
  test('sem opiniões: entra se loja oficial, Full ou no terço mais barato (nota da busca, se houver, >= 4,0)', () => {
    const sem = { n_reviews: null, avg_rating: null }
    expect(motivoCorte(item({ ...sem, rating: null }), 50, 30)).toBe('sem_opinioes')
    expect(motivoCorte(item({ ...sem, rating: null, is_full: true }), 50, 30)).toBeNull()
    expect(motivoCorte(item({ ...sem, rating: null, is_official_store: true }), 50, 30)).toBeNull()
    expect(motivoCorte(item({ ...sem, rating: null, price: 25 }), 50, 30)).toBeNull()
    expect(motivoCorte(item({ ...sem, rating: 3.8, is_full: true }), 50, 30)).toBe('nota')
    // n_reviews 0 (o ML não tem opiniões) conta como sem opiniões
    expect(motivoCorte(item({ n_reviews: 0, avg_rating: null, rating: 4.8, is_full: true }), 50, 30)).toBeNull()
    // a nota da busca falta mas a média das opiniões lidas existe
    expect(motivoCorte(item({ rating: null, avg_rating: 4.9 }), 50)).toBeNull()
  })
  test('desconto crível: > 60% só de loja oficial; referência inflada em item barato cai', () => {
    expect(descontoCrivel({ price: 37, regular_price: 99.99, discount_pct: 63, is_official_store: false }, 43)).toBe('desconto_alto')
    expect(descontoCrivel({ price: 24, regular_price: 69.99, discount_pct: 65, is_official_store: true }, 57)).toBe('ok')
    // referência 2x a mediana num item que custa menos que a mediana
    expect(descontoCrivel({ price: 40, regular_price: 90, discount_pct: 55, is_official_store: false }, 43)).toBe('desconto_inflado')
    // mochila premium: referência alta, mas o preço também é alto (item caro de verdade)
    expect(descontoCrivel({ price: 1163, regular_price: 1999, discount_pct: 42, is_official_store: false }, 439)).toBe('ok')
  })
})

describe('pontuação', () => {
  test('sem opiniões leva penalidade: fica atrás de um avaliado parecido', () => {
    expect(pontuar(item({ n_reviews: null, avg_rating: null, is_full: true }), 50).total)
      .toBeLessThan(pontuar(item({ n_reviews: 5, is_full: true }), 50).total)
  })
  test('mais opiniões com a mesma nota pesam mais (bayesiana)', () => {
    expect(pontuar(item({ rating: 5, n_reviews: 15 }), 50).nota).toBeGreaterThan(pontuar(item({ rating: 5, n_reviews: 3 }), 50).nota)
  })
  test('preço abaixo da mediana real da categoria, loja oficial, Full e cliques somam', () => {
    const base = pontuar(item(), 50).total
    expect(pontuar(item({ price: 25 }), 50).total).toBeGreaterThan(base)
    expect(pontuar(item({ is_official_store: true, is_full: true }), 50).total).toBeGreaterThan(base)
    expect(pontuar(item({ cliques30d: 8 }), 50).total).toBeGreaterThan(base)
  })
  test('mediana e terço mais barato', () => {
    expect(mediana([3, 1, 2])).toBe(2)
    expect(mediana([1, 2, 3, 4])).toBe(2.5)
    expect(noTercoMaisBarato(10, [10, 20, 30, 40, 50, 60])).toBe(true)
    expect(noTercoMaisBarato(40, [10, 20, 30, 40, 50, 60])).toBe(false)
  })
})

describe('montarVitrine: cupos, marca e histerese', () => {
  test('cupos por seção; raquete de marca fora do catálogo não entra', () => {
    const its = [
      ...Array.from({ length: CUPOS.bola + 4 }, () => item({ categoria: 'bola' })),
      ...Array.from({ length: CUPOS.raqueteira + 3 }, () => item({ categoria: 'raqueteira', name: `Raqueteira X${seq}`, price: 300, regular_price: 450 })),
      item({ categoria: 'raquete', marca_catalogo: false }),
    ]
    const r = montarVitrine(its, [])
    expect(r.porSecao.bola).toBe(CUPOS.bola)
    expect(r.porSecao.raqueteira).toBe(CUPOS.raqueteira)
    expect(r.cortes.raquete_fora_catalogo).toBe(1)
    expect(r.cortesPorSecao.raquete.raquete_fora_catalogo).toBe(1)
    expect(r.vitrine.filter(v => v.secao === 'bola').map(v => v.rank)).toEqual(Array.from({ length: CUPOS.bola }, (_, i) => i + 1))
  })
  test('máx. 3 por marca na seção', () => {
    const its = Array.from({ length: 6 }, (_, i) => item({ name: `Kit ${i + 2} Bolas Penalty Modelo${i}`, price: 40 + i * 7 }))
    const r = montarVitrine(its, ['Penalty'])
    expect(r.porSecao.bola).toBe(POR_MARCA)
    expect(r.cortes.marca).toBe(6 - POR_MARCA)
  })
  test('parecidos colapsam (mesma foto): fica um', () => {
    const r = montarVitrine([item({ image_url: 'https://img/igual.jpg' }), item({ image_url: 'https://img/igual.jpg', price: 55 })], [])
    expect(r.porSecao.bola).toBe(1)
    expect(r.cortes.similar).toBe(1)
  })
  test('histerese: quem já está fica enquanto estiver no top cupo+3; abaixo disso sai', () => {
    // cupo itens melhores (Full + oficial) e um incumbente pior
    const melhores = Array.from({ length: CUPOS.bola }, () => item({ is_full: true, is_official_store: true }))
    const incumbente = item({ vitrine_secao: 'bola' })
    const r = montarVitrine([...melhores, incumbente], [])
    expect(r.vitrine.map(v => v.item.item_id)).toContain(incumbente.item_id)
    expect(r.porSecao.bola).toBe(CUPOS.bola)
    // agora com cupo + 3 itens melhores: o incumbente fica na posição cupo+3 (fora da folga) e sai
    const muitos = Array.from({ length: CUPOS.bola + FOLGA_HISTERESE }, () => item({ is_full: true, is_official_store: true }))
    const inc2 = item({ vitrine_secao: 'bola' })
    const r2 = montarVitrine([...muitos, inc2], [])
    expect(r2.vitrine.map(v => v.item.item_id)).not.toContain(inc2.item_id)
    expect(r2.sairam).toContain(inc2.item_id)
  })
  test('quem reprova nos filtros sai da vitrine', () => {
    const inc = item({ vitrine_secao: 'bola', ativo: false })
    const r = montarVitrine([inc, item()], [])
    expect(r.sairam).toEqual([inc.item_id])
    expect(r.entraram.length).toBe(1)
  })
})

describe('título curto', () => {
  const marcas = ['Shark', 'Penalty', 'Wilson', 'Odissey', 'Zarsia', "Heroe's", 'Zand', 'Robin Soderling', 'Alma Genius']
  const casos: Array<[string, string]> = [
    ['Kit 5 Un Overgrip Raquete Beach Furado Wilson - Env Imediato', 'Wilson · Overgrip Furado (5 un.)'],
    ['Kit 3 Bolas De Beach Tennis - Penalty Bolinhas Stage 2 Areia', 'Penalty · Bolas Stage 2 Areia (3 un.)'],
    ['Bola Estágio 2 Beach Tennis Odissey 60 Unidades Amarelo Laranja', 'Odissey · Bola Estágio 2 Amarelo Laranja (60 un.)'],
    ['10 Zarsia Power Overgrip Liso Pegajoso Raquete Beach Padel', 'Zarsia · Overgrip Power Liso Pegajoso (10 un.)'],
    ['Raqueteira Zand Jump Pro 2026 Para Beach Tennis', 'Zand · Raqueteira Jump Pro 2026'],
    ['Capa Para Raquete De Beach Tennis Robin Söderling', 'Robin Söderling · Capa'],
    ['Raqueteira De Beach Tennis Shark Térmica Com Nota Brindes Original Promoção', 'Shark · Raqueteira Térmica'],
    ['Overgrip Kit 60 Unidades Raquete Beach Tennis Tênis Padel Cor Branco', 'Overgrip Branco (60 un.)'],
  ]
  test.each(casos)('%s', (orig, esperado) => {
    expect(tituloCurto(orig, marcas)).toBe(esperado)
  })
  test('nunca acrescenta palavra que não está no título (só "un.")', () => {
    for (const [orig] of casos) expect(palavrasNovas(tituloCurto(orig, marcas), orig)).toEqual([])
    // vendedor não entra: marca só se está no título
    expect(tituloCurto('Kit 3 Bolinhas Beach Tennis Areia', ['Shark'])).toBe('Bolinhas Areia (3 un.)')
  })
})

describe('validador da frase da Tury', () => {
  const f: FatosBlurb = {
    categoria: 'bola', produto: 'Bolas Stage 2 Areia', marca: 'Penalty', quantidade: 3, nota_ml: 4.8, opinioes_ml: 15,
    opinioes_ml_mais: true, preco_no_terco_mais_barato: true, loja_oficial: true, envio_full: false,
  }
  const marcas = ['Penalty', 'Wilson', 'Shark', 'Total']
  test('aceita frase só com fatos', () => {
    expect(validarBlurb('Kit com 3 bolas Penalty de loja oficial, nota 4,8 em mais de 15 opiniões no Mercado Livre.', f, marcas).ok).toBe(true)
    // "total" é marca ambígua (palavra comum): não reprova
    expect(validarBlurb('Conforto total para treinar: nota 4,8 no Mercado Livre e preço entre os mais em conta da vitrine.', f, marcas).ok).toBe(true)
  })
  test('rejeita número fora dos fatos, outra marca, palavras proibidas, preço e travessão', () => {
    expect(validarBlurb('Kit com 6 bolas Penalty, nota 4,8 no Mercado Livre e boa durabilidade.', f, marcas)).toMatchObject({ ok: false })
    expect(validarBlurb('Bolas Penalty com nota 4,8 no Mercado Livre, parecidas com as da Wilson.', f, marcas)).toMatchObject({ ok: false })
    expect(validarBlurb('A melhor escolha para o seu treino na areia, nota 4,8 no Mercado Livre.', f, marcas)).toMatchObject({ ok: false })
    expect(validarBlurb('Uma promoção real para quem treina na areia com bolas Penalty.', f, marcas)).toMatchObject({ ok: false })
    expect(validarBlurb('Bolas Penalty por R$ 24 com nota 4,8 no Mercado Livre, boas para treino.', f, marcas)).toMatchObject({ ok: false })
    expect(validarBlurb('Bolas Penalty — nota 4,8 no Mercado Livre, ótimas para treinar na areia.', f, marcas)).toMatchObject({ ok: false })
    expect(validarBlurb('Menor preço garantido em bolas Penalty, nota 4,8 no Mercado Livre.', f, marcas)).toMatchObject({ ok: false })
  })
  test('hash dos fatos muda quando um fato muda e não depende da ordem', () => {
    expect(hashFatos(f)).toBe(hashFatos({ ...f }))
    expect(hashFatos(f)).not.toBe(hashFatos({ ...f, opinioes_ml: 14 }))
  })
})

describe('título curto: conectores', () => {
  test('conector some quando o vizinho do título original foi removido', () => {
    expect(tituloCurto('Raqueteira Bolsa Capa Proteção Mochila De Beach Tennis Alma Preto', ['Alma Genius', 'Alma'])).toBe('Alma · Raqueteira Proteção Preto')
    expect(tituloCurto('Raqueteira De Beach Tennis Shark Térmica Forte Com Alça', ['Shark'])).toBe('Shark · Raqueteira Térmica Forte Com Alça')
  })
})

describe('validador: números do nome do produto', () => {
  test('"Stage 2" do título pode ser citado; outro número não', () => {
    const f: FatosBlurb = {
      categoria: 'bola', produto: 'Bolas Stage 2', marca: null, quantidade: 3, nota_ml: 4.9, opinioes_ml: 15,
      opinioes_ml_mais: false, preco_no_terco_mais_barato: false, loja_oficial: true, envio_full: true,
    }
    expect(validarBlurb('Bolas Stage 2 com nota 4,9 no Mercado Livre e 15 opiniões, de loja oficial.', f, []).ok).toBe(true)
    expect(validarBlurb('Bolas Stage 7 com nota 4,9 no Mercado Livre e 15 opiniões, de loja oficial.', f, []).ok).toBe(false)
  })
})

describe('estabilidade com parecidos', () => {
  test('num grupo de parecidos, o que já está na vitrine segue como representante', () => {
    const a = item({ image_url: 'https://img/mesma.jpg', price: 27.9, regular_price: 40 })
    const b = item({ image_url: 'https://img/mesma.jpg', price: 27.9, regular_price: 40, vitrine_secao: 'bola' })
    for (const ordem of [[a, b], [b, a]]) {
      const r = montarVitrine(ordem, [])
      expect(r.vitrine.map(v => v.item.item_id)).toEqual([b.item_id])
      expect(r.sairam).toEqual([])
    }
  })
})

describe('seção de raquetes', () => {
  const raq = (o: Partial<ItemCuradoria> = {}) => item({ categoria: 'raquete', name: `Raquete Beach Tennis Modelo${seq}`, price: 900, regular_price: 1300, marca_catalogo: true, ...o })
  test('cupo 6 e no máx. 2 por marca', () => {
    const its = [
      ...Array.from({ length: 4 }, (_, i) => raq({ name: `Raquete Shark Modelo${i}x`, price: 800 + i * 60 })),
      ...Array.from({ length: 8 }, (_, i) => raq({ name: `Raquete Zand Linha${i}y Beach`, seller_name: `LOJA${i}`, price: 850 + i * 55 })),
    ]
    const r = montarVitrine(its, ['Shark', 'Zand'])
    const sec = r.vitrine.filter(v => v.secao === 'raquete')
    expect(sec.filter(v => v.item.name.includes('Shark'))).toHaveLength(2)
    expect(sec.filter(v => v.item.name.includes('Zand'))).toHaveLength(2)
    expect(r.porSecao.raquete).toBe(4)
  })
  test('raquete com ficha no catálogo ganha bônus na pontuação', () => {
    expect(pontuar(raq({ ficha_slug: 'shark-x' }), 900).total).toBeGreaterThan(pontuar(raq(), 900).total)
  })
  test('título curto de raquete', () => {
    expect(tituloCurto('Raquete Beach Tennis Shark Attack 2024 Carbono 3K Envio Imediato', ['Shark'], 'raquete')).toBe('Shark · Raquete Attack 2024 Carbono 3K')
  })
  test('frase pode citar números da ficha do Turaquete', () => {
    const f: FatosBlurb = {
      categoria: 'raquete', produto: 'Raquete Attack 2024', marca: 'Shark', quantidade: null, nota_ml: 4.8, opinioes_ml: 12,
      opinioes_ml_mais: false, preco_no_terco_mais_barato: false, loja_oficial: false, envio_full: true,
      ficha_turaquete: { peso_g: 325, face: 'Carbono 12K', nucleo: 'EVA Soft', notas_0_a_10: { potencia: 7, controle: 8, conforto: 5 } },
    }
    expect(validarBlurb('Raquete Shark de 325 g com face Carbono 12K e controle 8 de 10 no Turaquete. Nota 4,8 no Mercado Livre.', f, ['Shark']).ok).toBe(true)
    expect(validarBlurb('Raquete Shark de 330 g, nota 4,8 no Mercado Livre e envio Full.', f, ['Shark']).ok).toBe(false)
  })
})

describe('raquetes: ficha única e título', () => {
  test('duas raquetes com a mesma ficha: fica uma', () => {
    const a = item({ categoria: 'raquete', name: 'Raquete Shark Jaws Pro Azul', price: 900, regular_price: 1300, marca_catalogo: true, ficha_slug: 'shark-jaws' })
    const b = item({ categoria: 'raquete', name: 'Raquete Shark Jaws Pro Rosa', price: 1000, regular_price: 1400, marca_catalogo: true, ficha_slug: 'shark-jaws' })
    const r = montarVitrine([a, b], ['Shark'])
    expect(r.porSecao.raquete).toBe(1)
  })
  test('raquete com capa: o tipo é Raquete', () => {
    expect(tituloCurto('Raquete Beach Tennis Shark On Court 2022 + Capa', ['Shark'], 'raquete')).toBe('Shark · Raquete On Court 2022 Capa')
  })
})
