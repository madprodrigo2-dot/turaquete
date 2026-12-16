import { describe, test, expect } from 'vitest'
import { anoConflita, fichaConfere } from '../achadinhos-vitrine'
import { alvoDeReviews } from '../achadinhos-home'

describe('ligação com a ficha', () => {
  test('ano diferente no anúncio e na ficha não liga', () => {
    expect(anoConflita('Raquete Shark Jaws 2023 Capa', 'Shark Jaws Pro 2025 shark-jaws-pro-2025')).toBe(true)
    expect(anoConflita('Raquete Shark Jaws Pro 2025', 'Shark Jaws Pro 2025 shark-jaws-pro-2025')).toBe(false)
    expect(anoConflita('Raquete Shark Jaws Pro', 'Shark Jaws Pro 2025 shark-jaws-pro-2025')).toBe(false)
  })
})

describe('fichaConfere', () => {
  const ficha = (name: string, slug: string, brand: string) => ({ name, nome_base: null, slug, brand })
  test('modelo inteiro na ficha liga; palavra de modelo a mais não liga', () => {
    expect(fichaConfere('Raquete Beach Tennis Carbono Total Fun + Capa Brinde Leve (320g) e Equilibrada', ficha('Total Fun', 'total-fun', 'Total'))).toBe(true)
    expect(fichaConfere('Raquete Beach Tennis Shark Jaws Tour Nf Carbono', ficha('Shark Tour', 'shark-tour', 'Shark'))).toBe(false)
    expect(fichaConfere('Raquete Shark Jaws 2023', ficha('Shark Jaws 2025', 'shark-jaws-2025', 'Shark'))).toBe(false)
  })
})

describe('prioridade das opiniões do ML', () => {
  test('vitrine > acessórios > raquetes perto de entrar', () => {
    const vit = alvoDeReviews({ categoria: 'bola', discount_pct: 30, vitrine_secao: 'bola' }).prioridade
    const ac = alvoDeReviews({ categoria: 'bola', discount_pct: 30 }).prioridade
    const raqOf = alvoDeReviews({ categoria: 'raquete', discount_pct: 25, is_official_store: true, seen_count: 3 }).prioridade
    const raq = alvoDeReviews({ categoria: 'raquete', discount_pct: 45, seen_count: 1 }).prioridade
    expect(vit).toBeGreaterThan(ac)
    expect(ac).toBeGreaterThan(raqOf)
    expect(raqOf).toBeGreaterThan(raq)
    expect(alvoDeReviews({ categoria: 'raquete', discount_pct: 21 }).entra).toBe(true)
  })
})
