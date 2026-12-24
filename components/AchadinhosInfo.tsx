'use client'

import { Info } from '@phosphor-icons/react'
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'

// Aviso legal dos achadinhos num ⓘ ao lado do título: hover (desktop) ou toque/clique (mobile) abre o popover.
export default function AchadinhosInfo({ incluiCatalogo = false, curada = false, claro = false }: { incluiCatalogo?: boolean; curada?: boolean; claro?: boolean }) {
  const [aberto, setAberto] = useState(false)
  const ref = useRef<HTMLSpanElement>(null)
  const botao = useRef<HTMLButtonElement>(null)
  const [pos, setPos] = useState<CSSProperties>({})
  const mouse = useRef(false)   // hover só vale para mouse; no toque (e no teclado) o clique alterna

  // Popover em position:fixed, posicionado pelo botão e limitado à tela: em mobile o ⓘ pode ficar na borda direita (ou numa
  // segunda linha do título) e um popover ancorado nele sairia da tela ou seria cortado por um overflow do pai.
  const posicionar = useCallback(() => {
    const b = botao.current
    if (!b) return
    const r = b.getBoundingClientRect()
    const largura = Math.min(288, window.innerWidth - 24)
    const left = Math.max(12, Math.min(r.left, window.innerWidth - largura - 12))
    setPos({ position: 'fixed', top: r.bottom + 8, left, width: largura })
  }, [])

  useEffect(() => {
    if (!aberto) return
    posicionar()
    window.addEventListener('resize', posicionar)
    window.addEventListener('scroll', posicionar, true)
    const fora = (e: Event) => { if (ref.current && !ref.current.contains(e.target as Node)) setAberto(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAberto(false) }
    document.addEventListener('pointerdown', fora)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', fora); document.removeEventListener('keydown', esc); window.removeEventListener('resize', posicionar); window.removeEventListener('scroll', posicionar, true) }
  }, [aberto, posicionar])

  return (
    <span ref={ref} className="relative inline-flex shrink-0 align-middle ml-2" onPointerEnter={e => { mouse.current = e.pointerType === 'mouse'; if (mouse.current) setAberto(true) }} onPointerLeave={e => { if (e.pointerType === 'mouse') setAberto(false) }}>
      <button
        ref={botao}
        type="button"
        aria-label="Sobre os percentuais e preços dos achadinhos"
        aria-expanded={aberto}
        onClick={() => setAberto(v => (mouse.current ? true : !v))}
        className={`inline-flex items-center justify-center w-6 h-6 rounded-full ${claro ? 'text-white/80 hover:text-white' : 'text-tinta/70 hover:text-tinta'} transition-colors`}
      >
        <Info size={22} aria-hidden="true" />
      </button>
      {aberto && (
        <span
          role="tooltip"
          style={pos}
          className="fixed z-50 rounded-xl border border-tinta/15 bg-white shadow-lg px-3 py-2.5 text-xs font-normal not-italic font-sans text-tinta/70 leading-relaxed text-left"
        >
          O percentual é calculado a partir do preço de referência informado em cada anúncio; não verificamos o histórico de preços.
          Preços e estoque mudam a toda hora, confira no anúncio antes de comprar. Links de afiliado.
          {curada
            ? ' A seleção é feita pelo Turaquete: boa nota no Mercado Livre, anúncio que se mantém na lista e preço de referência que faz sentido para a categoria. Raquetes só de marcas do catálogo; as que têm análise no Turaquete levam à ficha.'
            : incluiCatalogo && ' As raquetes que já têm análise no Turaquete ficam fora desta lista.'}
        </span>
      )}
    </span>
  )
}
