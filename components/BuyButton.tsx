'use client'
import { track } from '@vercel/analytics/react'
// WARN: always sendGAEvent('event','name',params) — object form sendGAEvent({event}) is silently discarded by GA4 (v16.2.9 pushes arguments, not named args)
import { sendGAEvent } from '@next/third-parties/google'
import BuyLink from './BuyLink'
import type { DestinoCompra } from '@/lib/compra'

interface Props {
  compra: Pick<DestinoCompra, 'limpo' | 'humano'>
  racketName: string
  racketSlug: string
  linkTipo: 'afiliado' | 'oficial'
  children: React.ReactNode
  className?: string
}

export default function BuyButton({ compra, racketName, racketSlug, linkTipo, children, className }: Props) {
  const gaEvent = linkTipo === 'afiliado' ? 'clique_afiliado' : 'clique_loja_oficial'
  return (
    <BuyLink
      limpo={compra.limpo}
      humano={compra.humano}
      beacon={{ kind: 'raquete', slug: racketSlug }}
      afiliado={linkTipo === 'afiliado'}
      className={className}
      onClick={() => {
        track('affiliate_click', { racket: racketSlug, name: racketName, tipo: linkTipo })
        sendGAEvent('event', gaEvent, { racket: racketSlug })
      }}
    >
      {children}
    </BuyLink>
  )
}
