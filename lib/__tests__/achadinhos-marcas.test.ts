/**
 * Filtro "raquetes só de marcas do catálogo". Fixture REAL: os 222 achadinhos ativos em 2026-12-03 e as 31 marcas do catálogo naquela data.
 */
import { describe, test, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'
import { criarMatcherMarcas, passaFiltroMarca, type MarcaCatalogo } from '../achadinhos-marcas'

interface Item { item_id: string; categoria: string; name: string; seller_name: string | null }
const fx = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'achadinhos-ativos-2026-12-03.json'), 'utf8')) as { marcas: MarcaCatalogo[]; itens: Item[] }
const matcher = criarMatcherMarcas(fx.marcas)
const fora = fx.itens.filter(i => !passaFiltroMarca(i, matcher))
const porId = (id: string) => fx.itens.find(i => i.item_id === id)!

describe('222 achadinhos reais', () => {
  test('o fixture tem 222 itens e 31 marcas', () => {
    expect(fx.itens).toHaveLength(222)
    expect(fx.marcas).toHaveLength(31)
  })
  test('saem 21 e ficam 201; só raquetes são filtradas (bolas, overgrips e raqueteiras: 0 baixas)', () => {
    expect(fora).toHaveLength(21)
    expect(fx.itens.length - fora.length).toBe(201)
    expect(fora.every(i => i.categoria === 'raquete')).toBe(true)
    for (const cat of ['bola', 'overgrip', 'raqueteira']) {
      const doCat = fx.itens.filter(i => i.categoria === cat)
      expect(doCat.length).toBeGreaterThan(0)
      expect(doCat.every(i => passaFiltroMarca(i, matcher))).toBe(true)
    }
  })
  test('as 21 que saem: Camewin (9), Aluí (2), Xcalante, Yangfit, Emit, Burst, Alfa e 5 sem marca identificável', () => {
    const nomes = fora.map(i => i.name.toLowerCase())
    expect(nomes.filter(n => n.includes('camewin'))).toHaveLength(9)
    expect(nomes.filter(n => n.includes('alui'))).toHaveLength(2)
    for (const marca of ['xcalante', 'yangfit', 'emit', 'burst', 'alfa orion']) expect(nomes.some(n => n.includes(marca))).toBe(true)
    expect(nomes.filter(n => !/camewin|alui|xcalante|yangfit|emit|burst|alfa/.test(n))).toHaveLength(5)
  })
  test('apelidos: "Alma Geniu" truncado, "Ama Kronos" sem Sport, "Heroe\'s", Drop Shot e vendedor entram', () => {
    expect(passaFiltroMarca(porId('MLB7678868122'), matcher)).toBe(true)   // Matira ... Alma Geniu
    expect(passaFiltroMarca(porId('MLB5169311927'), matcher)).toBe(true)   // Ama Kronos 6ª Geração
    expect(passaFiltroMarca(porId('MLB8077608584'), matcher)).toBe(true)   // Heroe's Rebel
    expect(passaFiltroMarca(porId('MLB8041316780'), matcher)).toBe(true)   // Drop Shot Quantum
    expect(matcher.marcaDe('Raquete Beach Tennis Poison Bee 2026')).toBe('ama-sports')
    expect(matcher.marcaDe('Raquete Beach Tennis Carbono', 'SHARK por ESPORTESELECT')).toBe('shark')   // marca só no vendedor
  })
  test('contagem por marca das raquetes que ficam (conferida)', () => {
    const por: Record<string, number> = {}
    for (const i of fx.itens.filter(i => i.categoria === 'raquete')) { const s = matcher.marcaDe(i.name, i.seller_name); if (s) por[s] = (por[s] ?? 0) + 1 }
    expect(por.shark).toBe(25); expect(por.pichau).toBe(25); expect(por.heroes).toBe(10); expect(por['ama-sports']).toBe(9)
    expect(Object.values(por).reduce((a, b) => a + b, 0)).toBe(fx.itens.filter(i => i.categoria === 'raquete').length - 21)
  })
})

describe('a lista de marcas vem do catálogo (se atualiza sozinha)', () => {
  test('cadastrar a marca Camewin faz as 9 Camewin voltarem; sem ela continuam fora', () => {
    const camewin = fora.filter(i => /camewin/i.test(i.name))
    expect(camewin.every(i => !passaFiltroMarca(i, matcher))).toBe(true)
    const novo = criarMatcherMarcas([...fx.marcas, { name: 'Camewin', slug: 'camewin' }])
    expect(camewin.every(i => passaFiltroMarca(i, novo))).toBe(true)
  })
  test('palavras inteiras: "head" não casa dentro de outra palavra; nomes curtos demais são ignorados', () => {
    const m = criarMatcherMarcas([{ name: 'Head', slug: 'head' }, { name: 'XY', slug: 'xy' }])
    expect(m.marcaDe('Raquete Ahead Beach Tennis')).toBeNull()
    expect(m.marcaDe('Raquete Head Gravity')).toBe('head')
    expect(m.marcaDe('Raquete xy')).toBeNull()
  })
})
