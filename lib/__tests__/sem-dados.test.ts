/**
 * Raquete sem dados técnicos (ficha recém-criada, scores em null): o motor não pode inventar o perfil plano
 * 5/5/5 e o ranking por perfil não pode incluí-la.
 */
import { describe, test, expect } from 'vitest'
import { calcularMotor, temSpecsParaMotor } from '../motor'
import { temAlgumScore } from '../recommend'
import { scoreRacket } from '../scorer'

describe('temSpecsParaMotor', () => {
  test('sem nenhuma spec de material/núcleo/formato/balance → false', () => {
    expect(temSpecsParaMotor({})).toBe(false)
    expect(temSpecsParaMotor({ face_material: null, core: null, format: null, balance: null })).toBe(false)
    expect(temSpecsParaMotor({ face_material: '  ', core: '', format: undefined, balance: null })).toBe(false)
  })
  test('basta UMA spec preenchida → true', () => {
    expect(temSpecsParaMotor({ face_material: 'Carbono 3K' })).toBe(true)
    expect(temSpecsParaMotor({ core: 'EVA Soft' })).toBe(true)
    expect(temSpecsParaMotor({ format: 'redonda' })).toBe(true)
    expect(temSpecsParaMotor({ balance: 'médio' })).toBe(true)
  })
  test('documenta o motivo do guard: o motor sem dados devolve o perfil plano', () => {
    const r = calcularMotor({})
    expect([r.power, r.control, r.comfort, r.stability, r.spin, r.forgiveness]).toEqual([5, 5, 5, 5, 5, 5])
  })
})

describe('temAlgumScore', () => {
  const nulos = { power: null, control: null, comfort: null, maneuverability: null, stability: null, spin: null, forgiveness: null }
  test('todos null ou sem row → false', () => {
    expect(temAlgumScore(null)).toBe(false)
    expect(temAlgumScore(undefined)).toBe(false)
    expect(temAlgumScore(nulos as never)).toBe(false)
  })
  test('qualquer score preenchido → true (inclusive 0)', () => {
    expect(temAlgumScore({ ...nulos, power: 7 } as never)).toBe(true)
    expect(temAlgumScore({ ...nulos, spin: 0 } as never)).toBe(true)
  })
  test('scorer dá 0 para scores null (nunca um perfil inventado)', () => {
    expect(scoreRacket({ racket_insights: nulos, specs_extra: null }, { nivel: 'intermediario' })).toBe(0)
  })
})
