'use client'
import { useRef, type AnchorHTMLAttributes, type ReactNode } from 'react'

// Botão/link de compra que aponta DIRETO ao destino (sem passar por /ir/), desde 2026-12-19.
//
// O HTML sai com `limpo` (anúncio do ML sem tag de afiliado). Só com interação humana real (mouse por cima, foco do
// teclado, toque, clique confiável) o href vira `humano` (o link do Gerador oficial, meli.la, exatamente como está no
// banco). Robô que lê o HTML ou dispara click() por script vai ao anúncio limpo: regra do programa ML Afiliados contra
// tráfego não orgânico (ver lib/compra.ts). O clique é registrado por beacon em /api/click (lib/cliques.ts).
export type BeaconClique =
  | { kind: 'raquete'; slug: string; s?: string | null }
  | { kind: 'achadinho'; item_id: string; o?: string | null }

type Props = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & {
  limpo: string
  humano: string
  beacon: BeaconClique
  afiliado?: boolean   // destino é link de afiliado: rel sponsored
  children: ReactNode
}

// h = o clique foi humano (evento confiável): sem isso o registro grava o destino limpo, que é para onde o clique foi.
export function enviarBeaconClique(b: BeaconClique, humano = true) {
  try {
    const body = JSON.stringify({ ...b, h: humano })
    if (typeof navigator !== 'undefined' && navigator.sendBeacon) {
      navigator.sendBeacon('/api/click', new Blob([body], { type: 'application/json' }))
    } else {
      void fetch('/api/click', { method: 'POST', body, keepalive: true, headers: { 'Content-Type': 'application/json' } })
    }
  } catch {
    // registro nunca pode atrapalhar a ida à loja
  }
}

export default function BuyLink({ limpo, humano, beacon, afiliado = false, children, onClick, onPointerEnter, onFocus, onTouchStart, onPointerDown, target = '_blank', rel, ...rest }: Props) {
  const ref = useRef<HTMLAnchorElement>(null)
  const ativar = (trusted: boolean) => {
    if (trusted && ref.current && ref.current.getAttribute('href') !== humano) ref.current.setAttribute('href', humano)
  }
  return (
    <a
      {...rest}
      ref={ref}
      href={limpo}
      target={target}
      rel={rel ?? `noopener noreferrer nofollow${afiliado ? ' sponsored' : ''}`}
      onPointerEnter={e => { ativar(e.nativeEvent.isTrusted); onPointerEnter?.(e) }}
      onFocus={e => { ativar(e.nativeEvent.isTrusted); onFocus?.(e) }}
      onTouchStart={e => { ativar(e.nativeEvent.isTrusted); onTouchStart?.(e) }}
      onPointerDown={e => { ativar(e.nativeEvent.isTrusted); onPointerDown?.(e) }}
      onClick={e => {
        ativar(e.nativeEvent.isTrusted)
        enviarBeaconClique(beacon, e.nativeEvent.isTrusted)
        onClick?.(e)
      }}
    >
      {children}
    </a>
  )
}
