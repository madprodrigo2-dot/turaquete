import { describe, it, expect } from 'vitest'
import { elegivelQuiz, montarCartoesQuiz, QUIZ_ANO_MINIMO } from '../quiz-raquetes'
import type { RacketWithInsights } from '../recommend'

const ins = { power: 7, control: 8, comfort: 7, maneuverability: 6, stability: 7, spin: 5, forgiveness: 6 }
let nid = 1
function r(o: Partial<RacketWithInsights> = {}): RacketWithInsights & { match_score: number } {
  const id = nid++
  return {
    id, slug: `r${id}`, name: `R ${id}`, publicada: true, is_active: true, fora_de_linha: false, model_year: 2026,
    affiliate_url: 'https://meli.la/abc', price: 1000, last_sync_status: 'ok', image_url: null,
    brands: { name: `Marca ${id}`, slug: `m${id}` }, racket_insights: ins, match_score: 7,
    ...o,
  } as unknown as RacketWithInsights & { match_score: number }
}

describe('quiz: mesmas regras da recomendação', () => {
  it('aceita raquete elegível', () => expect(elegivelQuiz(r())).toBe(true))
  it.each([
    ['não publicada', { publicada: false }],
    ['inativa', { is_active: false }],
    ['fora de linha', { fora_de_linha: true }],
    ['ano antigo', { model_year: QUIZ_ANO_MINIMO - 1 }],
    ['sem ano', { model_year: null }],
    ['link montado (matt_)', { affiliate_url: 'https://www.mercadolivre.com.br/x/p/MLB1?matt_word=turaquete&matt_tool=1' }],
    ['sem link', { affiliate_url: null }],
    ['sem preço confirmado', { price: null }],
    ['sync com falha', { last_sync_status: 'error' }],
    ['sem notas do motor', { racket_insights: { ...ins, power: null } }],
  ])('recusa %s', (_n, o) => expect(elegivelQuiz(r(o as Partial<RacketWithInsights>))).toBe(false))

  it('montarCartoesQuiz nunca devolve inelegível e mantém 1 por marca, máx. 6', () => {
    const ruins = [r({ model_year: 2022 }), r({ affiliate_url: null }), r({ is_active: false }), r({ fora_de_linha: true })]
    const boas = Array.from({ length: 8 }, () => r())
    const mesmaMarca = r({ brands: boas[0].brands })
    const ranking = [...ruins, boas[0], mesmaMarca, ...boas.slice(1)]
    const cards = montarCartoesQuiz(ranking, x => x.name)
    expect(cards).toHaveLength(6)
    const slugsRuins = new Set([...ruins, mesmaMarca].map(x => x.slug))
    expect(cards.some(c => slugsRuins.has(c.slug))).toBe(false)
    expect(new Set(cards.map(c => c.marca)).size).toBe(6)
  })
})
