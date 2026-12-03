'use client'

import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { CaretLeft } from '@phosphor-icons/react'
import { hasPreviousInSite } from '@/lib/navStack'

const cls = 'flex items-center gap-2 text-tinta text-sm font-medium hover:text-aqua transition-colors w-fit'

// Sempre é um <Link> para fallbackHref (funciona sem JS e é rastreável). Ao clicar, se existir uma
// página anterior DO SITE nesta aba (pilha do NavTracker), volta nela com router.back(); senão segue
// para fallbackHref. Nunca usa window.history.length: quem veio do Google voltaria ao Google.
//
// Texto (escolhido por CSS, sem estado React): com página anterior do site mostra "Voltar" (não sabemos o que há "atrás"); sem ela (chegada
// de fora) mostra fallbackLabel, que descreve o destino real (ex.: "Ver mais da Nox"). O atributo
// html[data-nav-back] vem do script do <head> (antes do primeiro pintado) e do NavTracker; sem ele vale fallbackLabel (é
// também o texto do HTML gerado no servidor, o que vê quem chega do Google).
export default function BackButton({
  fallbackHref,
  fallbackLabel,
}: {
  fallbackHref: string
  fallbackLabel?: string
}) {
  const router = useRouter()
  return (
    <Link
      href={fallbackHref}
      onClick={(e) => {
        if (hasPreviousInSite()) {
          e.preventDefault()
          router.back()
        }
      }}
      className={cls}
    >
      <CaretLeft size={16} weight="regular" aria-hidden="true" />
      {/* Chegada de fora do site (sem página anterior): mobile (<sm) mostra "Ver mais" (curto: sobra espaço
          para a tagline e a busca; marcas longas como "Alma Genius" apertavam o cabeçalho) e desktop (sm+)
          descreve o destino ("Ver mais da Nox"). Com página anterior do site, sempre "Voltar". */}
      {fallbackLabel ? (
        <>
          {/* Qual dos dois aparece é decidido por CSS (globals.css) a partir de html[data-nav-back], que o script do <head> e o
              NavTracker mantêm: nenhum dos dois textos "pisca" antes do JS. */}
          <span className="nb-voltar">Voltar</span>
          <span className="nb-ver">
            <span className="sm:hidden">Ver mais</span>
            <span className="hidden sm:inline">{fallbackLabel}</span>
          </span>
        </>
      ) : (
        'Voltar'
      )}
    </Link>
  )
}
