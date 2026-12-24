'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { CaretLeft, CaretRight, ArrowRight } from '@phosphor-icons/react'
import { sendGAEvent } from '@next/third-parties/google'
import type { AchadinhoCard } from '@/lib/achadinhos-home'
import AchadinhoCardView from './AchadinhoCardView'

// Carrossel de achadinhos. Mesmo padrão do FeaturedCarousel: no mobile o trilho sai a sangue (-mx-5), cards de largura
// fixa (w-52) com scroll/swipe e contador "1 / N"; de md para cima são 4 cards por vista e setas que andam por grupo.
// No fim do trilho, um cartão "Ver todos" leva para /achadinhos (lista completa com filtros).
export default function AchadinhosCarousel({ items }: { items: AchadinhoCard[] }) {
  const curada = items.some(i => i.secao)
  const trackRef = useRef<HTMLDivElement>(null)
  const [atStart, setAtStart] = useState(true)
  const [atEnd, setAtEnd] = useState(false)
  const [activeIdx, setActiveIdx] = useState(0)

  const sync = () => {
    const el = trackRef.current
    if (!el) return
    setAtStart(el.scrollLeft <= 2)
    setAtEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 2)
    const first = el.children[0] as HTMLElement | undefined
    if (first) setActiveIdx(Math.round(el.scrollLeft / (first.offsetWidth + 12)))
  }
  useEffect(() => {
    sync()
    const el = trackRef.current
    if (!el) return
    const ro = new ResizeObserver(sync)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const mover = (dir: 1 | -1) => {
    const el = trackRef.current
    if (!el) return
    el.scrollBy({ left: dir * (el.clientWidth + 12), behavior: 'smooth' })
  }

  const arrowCls = (disabled: boolean) =>
    `hidden md:flex absolute top-1/2 -translate-y-1/2 z-10 w-9 h-9 rounded-full bg-white border shadow-sm items-center justify-center transition-all ${
      disabled ? 'opacity-30 cursor-not-allowed border-tinta/15 text-tinta/30' : 'border-aqua/30 text-tinta/60 hover:border-aqua/60 hover:text-tinta hover:shadow-md'
    }`

  return (
    <div className="relative">
      <button onClick={() => mover(-1)} disabled={atStart} aria-label="Achadinhos anteriores" className={`${arrowCls(atStart)} left-0 -translate-x-full -ml-2`}>
        <CaretLeft size={13} weight="regular" aria-hidden="true" />
      </button>
      <div className="-mx-5 md:mx-0">
        <div
          ref={trackRef}
          onScroll={sync}
          className="flex gap-3 overflow-x-auto scroll-smooth snap-x snap-mandatory pl-5 pr-5 md:pl-0 md:pr-0 scroll-pl-5 md:scroll-pl-0"
          style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' } as React.CSSProperties}
        >
          {items.map(it => (
            <div key={it.item_id} className="w-52 md:w-[calc((100%-36px)/4)] shrink-0 snap-start">
              <AchadinhoCardView it={it} origem="home" />
            </div>
          ))}
          <div className="w-52 md:w-[calc((100%-36px)/4)] shrink-0 snap-start">
            <Link
              href="/achadinhos"
              onClick={() => sendGAEvent('event', 'achadinhos_ver_todos', { origem: 'carrossel' })}
              className="h-full min-h-[16rem] rounded-2xl border-2 border-dashed border-aqua/40 bg-aqua/[0.04] flex flex-col items-center justify-center gap-3 text-center p-6 hover:bg-aqua/[0.08] hover:border-aqua/60 transition-colors active:scale-[0.98]"
            >
              <span className="font-heading font-bold text-tinta text-base lg:text-lg leading-snug">Ver todos os achadinhos</span>
              <span className="text-xs lg:text-sm text-tinta/80 leading-snug">{curada ? 'Raquetes, raqueteiras, grips e bolinhas bem avaliados no Mercado Livre' : 'Filtre por categoria e desconto, ordene por preço'}</span>
              <span className="inline-flex items-center gap-1 text-sm font-semibold text-tinta">
                Ver todos <ArrowRight size={14} weight="regular" aria-hidden="true" />
              </span>
            </Link>
          </div>
        </div>
      </div>
      <button onClick={() => mover(1)} disabled={atEnd} aria-label="Próximos achadinhos" className={`${arrowCls(atEnd)} right-0 translate-x-full ml-2`}>
        <CaretRight size={13} weight="regular" aria-hidden="true" />
      </button>
      {/* Mobile: indicador compacto "3 / 20" (igual ao carrossel de raquetes) */}
      <p className="md:hidden mt-2 text-center text-[11px] text-tinta/80 tabular-nums" aria-hidden="true">
        {Math.min(activeIdx, items.length - 1) + 1} / {items.length}
      </p>
    </div>
  )
}
