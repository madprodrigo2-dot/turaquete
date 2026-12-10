/**
 * Opiniões do ML nos achadinhos: respostas REAIS do GeckoAPI (tipo review) lidas em 2026-12-10 (scripts/achadinhos-reviews-preview.ts).
 */
import { describe, test, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { selecionarReviews, precisaAtualizar, linhaDeResultado, MAX_COMENTARIO, type RespostaReviews } from '../achadinhos-reviews'

type Amostra = { item_id: string; review_status: number; review: RespostaReviews | null }
const AMOSTRAS: Amostra[] = JSON.parse(readFileSync(resolve(__dirname, 'fixtures/reviews-ml-2026-12-10.json'), 'utf8'))
const doItem = (id: string) => AMOSTRAS.find(a => a.item_id === id)!.review

describe('selecionarReviews', () => {
  test('anúncio com 15 opiniões e mais páginas: 5 escolhidas, as "úteis" primeiro, depois as mais recentes', () => {
    const s = selecionarReviews(doItem('MLB4223346396'))
    expect(s.n_reviews).toBe(15)
    expect(s.has_more).toBe(true)
    expect(s.reviews).toHaveLength(5)
    expect(s.reviews.slice(0, 2).map(r => r.helpful)).toEqual([1, 1])
    expect(s.reviews[0].date).toBe('2025-12-04')   // entre as duas com 1 "útil", a mais recente
    expect(s.reviews[2].date).toBe('2026-11-15')   // depois, as mais recentes com 0
    expect(s.reviews[3].date).toBe('2026-11-11')
    expect(s.avg_rating).toBeCloseTo((13 * 5 + 2 * 4) / 15, 2)
  })

  test('foto do comprador: a menor variação da primeira mídia com imagem (vídeos com url null são pulados)', () => {
    const s = selecionarReviews(doItem('MLB4223346396'))
    const r = s.reviews.find(x => x.date === '2026-11-15')!
    expect(r.photo).toBe('https://http2.mlstatic.com/D_Q_NP_929535-MLA119830716786_112026-G.jpg')   // 120x120
    expect(selecionarReviews(doItem('MLB6831121750')).reviews.every(x => x.photo === null)).toBe(true)
  })

  test('anúncio com 1 opinião, sem mais páginas', () => {
    const s = selecionarReviews(doItem('MLB3462130407'))
    expect(s).toMatchObject({ n_reviews: 1, has_more: false, avg_rating: 5 })
    expect(s.reviews[0].comment.length).toBeGreaterThan(0)
  })

  test('anúncio sem opiniões e resposta nula: vazio', () => {
    expect(selecionarReviews(doItem('MLB3946897049'))).toEqual({ reviews: [], n_reviews: 0, has_more: false, avg_rating: null })
    expect(selecionarReviews(null)).toEqual({ reviews: [], n_reviews: 0, has_more: false, avg_rating: null })
  })

  test('não filtra por nota; texto vazio vai para o fim; título substitui o comentário; corta em 400', () => {
    const s = selecionarReviews({
      hasNextPage: false,
      reviews: [
        { rating: 5, comment: '', title: '', helpfulCount: 9, reviewDateIso: '2026-12-01' },
        { rating: 1, comment: '  Quebrou na primeira semana.  ', helpfulCount: 0, reviewDateIso: '2026-11-01' },
        { rating: 3, comment: null, title: 'Boa', helpfulCount: 2, reviewDateIso: '2026-10-01' },
        { rating: 4, comment: 'x'.repeat(600), helpfulCount: 0, reviewDateIso: '2026-09-01' },
        { rating: 0, comment: 'nota inválida' },
      ],
    })
    expect(s.n_reviews).toBe(4)
    expect(s.reviews.map(r => r.rating)).toEqual([3, 1, 4, 5])
    expect(s.reviews[0].comment).toBe('Boa')
    expect(s.reviews[1].comment).toBe('Quebrou na primeira semana.')
    expect(s.reviews[2].comment.length).toBe(MAX_COMENTARIO)
    expect(s.avg_rating).toBe(3.25)
  })
})

describe('precisaAtualizar', () => {
  const agora = new Date('2026-12-20T12:00:00Z')
  test('sem linha: sim', () => expect(precisaAtualizar(null, agora)).toBe(true))
  test('ok/vazio: só após 15 dias', () => {
    expect(precisaAtualizar({ status: 'ok', fetched_at: '2026-12-10T12:00:00Z' }, agora)).toBe(false)
    expect(precisaAtualizar({ status: 'vazio', fetched_at: '2026-12-06T12:00:01Z' }, agora)).toBe(false)
    expect(precisaAtualizar({ status: 'ok', fetched_at: '2026-12-05T12:00:00Z' }, agora)).toBe(true)
  })
  test('erro: após 1 dia', () => {
    expect(precisaAtualizar({ status: 'erro', fetched_at: '2026-12-20T00:00:00Z' }, agora)).toBe(false)
    expect(precisaAtualizar({ status: 'erro', fetched_at: '2026-12-19T11:00:00Z' }, agora)).toBe(true)
  })
})

describe('linhaDeResultado', () => {
  const quando = '2026-12-10T10:00:00Z'
  test('erro de refresco mantém as opiniões anteriores', () => {
    const ant = { n_reviews: 3, has_more: false, avg_rating: 4.5, reviews: [{ rating: 5, date: null, helpful: 0, comment: 'ok', photo: null }] }
    expect(linhaDeResultado('MLB1', { ok: false, motivo: 'http 502', chamadas: 1 }, quando, ant)).toMatchObject({ status: 'erro', n_reviews: 3, avg_rating: 4.5 })
    expect(linhaDeResultado('MLB1', { ok: false, motivo: 'http 502', chamadas: 1 }, quando, null)).toMatchObject({ status: 'erro', n_reviews: 0, reviews: [] })
  })
  test('ok e vazio', () => {
    expect(linhaDeResultado('MLB3462130407', { ok: true, data: doItem('MLB3462130407'), chamadas: 1 }, quando).status).toBe('ok')
    expect(linhaDeResultado('MLBX', { ok: true, data: null, chamadas: 1 }, quando).status).toBe('vazio')
  })
})
