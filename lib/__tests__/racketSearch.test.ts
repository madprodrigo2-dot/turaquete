import { describe, it, expect } from 'vitest'
import { athletesFromSpecs, racketMatchesQuery, matchedAthlete } from '../racketSearch'

describe('racketSearch', () => {
  const r = { name: 'BT Enterprise 2.0', brand: 'Babolat', nome_base: 'BT Enterprise', model_year: 2025, atletas: ['Federico Galeazzi'] }

  it('lê atleta como string ou lista', () => {
    expect(athletesFromSpecs({ atleta: 'A' })).toEqual(['A'])
    expect(athletesFromSpecs({ atleta: ['A', '', 'B'] })).toEqual(['A', 'B'])
    expect(athletesFromSpecs(null)).toEqual([])
  })

  it('acha por nome, marca e atleta, sem acento/maiúscula', () => {
    expect(racketMatchesQuery(r, 'enterprise')).toBe(true)
    expect(racketMatchesQuery(r, 'babolat')).toBe(true)
    expect(racketMatchesQuery(r, 'galeazzi')).toBe(true)
    expect(racketMatchesQuery(r, 'FEDÉRICO')).toBe(true)
    expect(racketMatchesQuery(r, 'spotto')).toBe(false)
  })

  it('tolera letra dobrada a mais ou a menos (a partir de 4 letras)', () => {
    const rebel = { name: 'Rebel 25', brand: "Heroe's", atletas: ['Mattia Spoto'] }
    expect(racketMatchesQuery(rebel, 'spotto')).toBe(true)
    expect(matchedAthlete(rebel, 'spotto')).toBe('Mattia Spoto')
    expect(racketMatchesQuery(r, 'galeazi')).toBe(true)
    expect(racketMatchesQuery(r, 'galleazzi')).toBe(true)
  })

  it('aponta o atleta só quando o nome não explica o resultado', () => {
    expect(matchedAthlete(r, 'galeazzi')).toBe('Federico Galeazzi')
    expect(matchedAthlete({ ...r, name: 'BT Enterprise - Federico Galeazzi' }, 'galeazzi')).toBeNull()
  })
})
