import { describe, test, expect } from 'vitest'
import { SCRIPT_VOLTAR_NO_SITE } from '../navStack'

// Executa o script do <head> contra um "navegador" falso e devolve se ele marcou html[data-nav-back].
function roda(o: { hist: number; navType?: string; referrer?: string; stack?: unknown; pathname: string; origin?: string }): boolean {
  const attrs: Record<string, string> = {}
  const origin = o.origin ?? 'https://www.turaquete.com.br'
  const env = {
    history: { length: o.hist },
    performance: { getEntriesByType: () => (o.navType ? [{ type: o.navType }] : []) },
    document: { referrer: o.referrer ?? '', documentElement: { setAttribute: (k: string, v: string) => { attrs[k] = v } } },
    location: { pathname: o.pathname, origin },
    sessionStorage: { getItem: () => (o.stack === undefined ? null : JSON.stringify(o.stack)) },
    URL,
  }
  new Function(...Object.keys(env), SCRIPT_VOLTAR_NO_SITE)(...Object.values(env))
  return 'data-nav-back' in attrs
}

const SITE = 'https://www.turaquete.com.br/'
describe('script do <head> do BackButton (mesma regra do NavTracker)', () => {
  test('chegada do Google (referrer externo), mesmo com pilha velha na aba: sem "Voltar"', () => {
    expect(roda({ hist: 5, navType: 'navigate', referrer: 'https://www.google.com/', stack: ['/', '/raquetes/x'], pathname: '/raquetes/x' })).toBe(false)
  })
  test('acesso direto (sem referrer): sem "Voltar"', () => {
    expect(roda({ hist: 3, navType: 'navigate', referrer: '', stack: ['/', '/raquetes/x'], pathname: '/raquetes/x' })).toBe(false)
  })
  test('aba nova (history.length 1): sem "Voltar"', () => {
    expect(roda({ hist: 1, navType: 'navigate', stack: ['/', '/raquetes/x'], pathname: '/raquetes/x' })).toBe(false)
  })
  test('recarregar uma ficha a que se chegou navegando pelo site (pilha com 2): "Voltar"', () => {
    expect(roda({ hist: 4, navType: 'reload', stack: ['/', '/raquetes/x'], pathname: '/raquetes/x' })).toBe(true)
  })
  test('recarregar quando a pilha só tem a própria página (chegou do Google antes): sem "Voltar"', () => {
    expect(roda({ hist: 4, navType: 'reload', stack: ['/raquetes/x'], pathname: '/raquetes/x' })).toBe(false)
  })
  test('recarregar sem pilha (sessionStorage vazio/bloqueado): sem "Voltar"', () => {
    expect(roda({ hist: 4, navType: 'reload', pathname: '/raquetes/x' })).toBe(false)
    expect(roda({ hist: 4, navType: 'reload', stack: 'lixo', pathname: '/raquetes/x' })).toBe(false)
  })
  test('carga completa vinda de outra página do site (referrer do mesmo site): "Voltar", e conta a rota atual que ainda não está no topo', () => {
    expect(roda({ hist: 4, navType: 'navigate', referrer: SITE + 'busca', stack: ['/busca'], pathname: '/raquetes/x' })).toBe(true)
    expect(roda({ hist: 4, navType: 'navigate', referrer: SITE + 'busca', stack: ['/busca', '/raquetes/x'], pathname: '/raquetes/x' })).toBe(true)
  })
  test('voltar/avançar do navegador preserva a pilha', () => {
    expect(roda({ hist: 6, navType: 'back_forward', stack: ['/', '/busca', '/raquetes/x'], pathname: '/raquetes/x' })).toBe(true)
  })
})
