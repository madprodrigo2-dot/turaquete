import { describe, test, expect } from 'vitest'
import sharp from 'sharp'
import { analisarFotosDosCandidatos, assinaturaFoto } from '../achadinhos-imagens'
import { diferencaFotos } from '../achadinhos-similares'

describe('analisarFotosDosCandidatos', () => {
  test('reaproveita hash e assinatura já gravados quando a URL da foto não mudou (sem baixar nada)', async () => {
    const conhecidas = new Map([['MLB1', { image_url: 'https://x/a.webp', image_hash: 'h1', image_sig: 's1' }]])
    const r = await analisarFotosDosCandidatos([{ item_id: 'MLB1', image_url: 'https://x/a.webp' }], conhecidas)
    expect(r.get('MLB1')).toEqual({ hash: 'h1', sig: 's1' })
  })
  test('anúncio sem foto fica com nulls (sem baixar nada)', async () => {
    const r = await analisarFotosDosCandidatos([{ item_id: 'MLB2', image_url: null }], new Map())
    expect(r.get('MLB2')).toEqual({ hash: null, sig: null })
  })
})

describe('assinaturaFoto / diferencaFotos', () => {
  const imagem = (cor: string, largura: number) =>
    sharp({ create: { width: largura, height: largura, channels: 3, background: '#ffffff' } })
      .composite([{ input: { create: { width: Math.round(largura / 3), height: Math.round(largura / 2), channels: 3, background: cor } }, left: Math.round(largura / 3), top: Math.round(largura / 4) }])
      .png().toBuffer()

  test('a mesma foto em outro tamanho dá diferença pequena; outra imagem dá diferença grande', async () => {
    const a = await assinaturaFoto(await imagem('#cc0000', 560))
    const aMenor = await assinaturaFoto(await imagem('#cc0000', 300))
    const outra = await assinaturaFoto(await sharp({ create: { width: 560, height: 560, channels: 3, background: '#111111' } }).png().toBuffer())
    expect(a).toHaveLength(512)
    expect(diferencaFotos(a!, aMenor!)!).toBeLessThan(10)
    expect(diferencaFotos(a!, outra!)!).toBeGreaterThan(40)
    expect(diferencaFotos(a!, 'curta')).toBeNull()
  })
})
