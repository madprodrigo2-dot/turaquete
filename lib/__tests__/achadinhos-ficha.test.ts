/**
 * Verificação da ficha do anúncio: dados REAIS lidos do ML em 2026-12-03 (CVLITE/CWIN 4015 = pádel anunciado como beach tennis).
 */
import { describe, test, expect } from 'vitest'
import { avaliarFicha, extrairMedidas, ehMarcaConfiavel, ITEMS_BLOQUEADOS } from '../achadinhos-ficha'
import { classificar, normalizarItem } from '../achadinhos'

const P = (pairs: Array<[string, string]>, description = '') => ({ description, additionalProperties: pairs.map(([name, value]) => ({ name, value })) })

const CVLITE = P([['Marca', 'CVLITE'], ['Espessura do perfil', '3,8 cm'], ['Peso', '360 g'], ['Comprimento', '46,5 cm'], ['Es raquete de praia', 'Sim']],
  'ESPECIFICAÇÕES TÉCNICAS:\nEspessura: 3,8 cm\nPeso da Raquete: 360g (+/- 10g)')
const CAMEWIN = P([['Marca', 'Camewin'], ['Espessura do perfil', '2.2 cm'], ['Peso', '320 g - 325 g'], ['Comprimento', '50 cm']],
  'O padel é um esporte para todas as idades, não importa se você joga há anos.')   // SEO de beach tennis legítimo: não pode reprovar

describe('ficha do anúncio', () => {
  test('CVLITE 4015 (pádel): espessura, comprimento e peso o reprovam', () => {
    const a = avaliarFicha(CVLITE, 'Raquete Beach Tennis 100% Carbono Profissional 3K Kit Com Capa De Protecao Raquetes De Praia')
    expect(a.ok).toBe(false)
    expect(a.medidas).toMatchObject({ esp_mm: 38, peso_g: 360, comp_cm: 46.5, marca: 'CVLITE' })
    expect(a.motivo).toMatch(/espessura 38 mm/)
    expect(a.motivo).toMatch(/comprimento 46.5 cm/)
  })
  test('Camewin real (22 mm, 50 cm, 320-325 g) passa mesmo com "padel" na descrição', () => {
    const a = avaliarFicha(CAMEWIN, 'Raquete Beach Tennis Camewin 3K Carbono Profissional Azul + Capa')
    expect(a.ok).toBe(true)
    expect(a.medidas).toMatchObject({ esp_mm: 22, peso_g: 325, comp_cm: 50 })
  })
  test('peso >= 400 g reprova (Oasis OIF 7005: 3 cm, 460 g, 55 cm)', () => {
    const a = avaliarFicha(P([['Marca', 'Lelong'], ['Espessura do perfil', '3 cm'], ['Peso', '460 g'], ['Comprimento', '55 cm']]), 'Raquete Oasis Oif 7005 Beach Tennis')
    expect(a.ok).toBe(false)
    expect(a.motivo).toMatch(/peso 460 g/)
  })
  test('comprimento < 47 cm reprova (Alfa Kids 44 cm); kids/infantil/pádel no título ou na ficha também', () => {
    expect(avaliarFicha(P([['Comprimento', '44 cm'], ['Espessura do perfil', '2.2 cm'], ['Peso', '270 g - 280 g']]), 'Raquete Alfa').ok).toBe(false)
    expect(avaliarFicha(P([['Peso', '320 g']]), 'Raquete Beach Tennis Kids Carbono').ok).toBe(false)
    expect(avaliarFicha(P([['Esporte', 'Pádel']]), 'Raquete Beach Tennis Carbono').ok).toBe(false)
  })
  test('ficha sem medidas não reprova (não dá para julgar); comprimento absurdo ("486 cm") é ignorado', () => {
    expect(avaliarFicha(P([]), 'Raquete Beach Tennis Emit Thunder Carbono 3k').ok).toBe(true)
    expect(extrairMedidas(P([['Comprimento', '486 cm'], ['Espessura do perfil', '2 cm']])).comp_cm).toBeNull()
  })
  test('espessura vem da descrição quando falta na ficha; unidade mm e cm', () => {
    expect(extrairMedidas(P([], 'Espessura: 3,8 cm')).esp_mm).toBe(38)
    expect(extrairMedidas(P([['Espessura', '22mm']])).esp_mm).toBe(22)
  })
  test('marcas confiáveis dispensam a consulta; genéricas não', () => {
    expect(ehMarcaConfiavel('Raquete De Beach Tennis Shark Elite 2025 + Capa')).toBe(true)
    expect(ehMarcaConfiavel('Raquete Beach Tennis adidas Bt 3.0')).toBe(true)
    expect(ehMarcaConfiavel('Raquete Beach Tennis Camewin 3k Carbono')).toBe(false)
    expect(ehMarcaConfiavel('Raquete Beach Tennis 100% Carbono Profissional 3K Kit Com Capa De Protecao Raquetes De Praia')).toBe(false)
  })
  test('os dois CVLITE estão vetados e o normalizador os descarta', () => {
    expect(ITEMS_BLOQUEADOS.has('MLB7687077164') && ITEMS_BLOQUEADOS.has('MLB7686897668')).toBe(true)
    const it = { itemId: 'MLB7687077164', name: 'Raquete Beach Tennis 100% Carbono', domainId: 'MLB-PADDLE_TENNIS_RACKETS', price: 338.51, regularPrice: 573.75 }
    expect(normalizarItem(it)).toEqual({ descartado: 'fora_do_escopo' })
  })
})

describe('exclusões novas por título', () => {
  const R = 'MLB-PADDLE_TENNIS_RACKETS'
  test('kit "2 raquete" no singular, plástica e kids saem; raquete única continua', () => {
    expect(classificar({ name: 'Kit 2 Raquete Beach Tennis Plástica Btr 160 + Bola Sandever', domainId: R })).toBeNull()
    expect(classificar({ name: 'Raquete De Beach Tennis Alfa Kids +carbono 3k 2026', domainId: R })).toBeNull()
    expect(classificar({ name: 'Raquete Beach Tennis Camewin 3K Carbono Profissional Azul + Capa', domainId: R })).toBe('raquete')
    expect(classificar({ name: 'Raquete Beach Tennis Carbono 12k Total Pro Sunset + Capa', domainId: R })).toBe('raquete')
    // ano antes de "Raquete" não é a quantidade de um kit (regressão: "2023 Raquete" casava como "23 raquete")
    expect(classificar({ name: 'Camewin Beach Tennis 2023 Raquete de Tênis de Praia em Carbono 3K Profissional Cor Azul', domainId: R })).toBe('raquete')
    expect(classificar({ name: 'Raquete Beach Tennis 2026 Raquetes Zand', domainId: R })).toBe('raquete')
  })
})
