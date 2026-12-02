import { describe, test, expect } from 'vitest'
import { hashesParaCandidatos } from '../achadinhos-imagens'

describe('hashesParaCandidatos', () => {
  test('reaproveita o hash já gravado quando a URL da foto não mudou (sem baixar nada)', async () => {
    const conhecidas = new Map([['MLB1', { image_url: 'https://x/a.webp', image_hash: 'h1' }]])
    const r = await hashesParaCandidatos([{ item_id: 'MLB1', image_url: 'https://x/a.webp' }], conhecidas)
    expect(r.get('MLB1')).toBe('h1')
  })
  test('anúncio sem foto fica com hash null (sem baixar nada)', async () => {
    const r = await hashesParaCandidatos([{ item_id: 'MLB2', image_url: null }], new Map())
    expect(r.get('MLB2')).toBeNull()
  })
})
