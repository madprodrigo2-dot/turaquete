'use client'

import { useEffect, useRef, useState } from 'react'
import { CaretLeft, CaretRight } from '@phosphor-icons/react'
import { sendGAEvent } from '@next/third-parties/google'
import type { AchadinhoCard } from '@/lib/achadinhos-home'

const CATEGORIA_LABEL: Record<AchadinhoCard['categoria'], string> = {
  raquete: 'Raquete', overgrip: 'Overgrip', bola: 'Bolas', raqueteira: 'Raqueteira',
}

const brl = (n: number) => 'R$ ' + n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const dia = (iso: string) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' })
}

// Carrossel de achadinhos. Mesmo padrão do FeaturedCarousel: no mobile o trilho sai a sangue (-mx-5), cards de largura
// fixa (w-52) com scroll/swipe e contador "1 / N"; de md para cima são 4 cards por vista e setas que andam por grupo.
// Copy honesta: "preço no Mercado Livre" + preço de referência que o PRÓPRIO anúncio informa; nunca "promoção real".
export default function AchadinhosCarousel({ items }: { items: AchadinhoCard[] }) {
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

  const clique = (it: AchadinhoCard) => sendGAEvent('event', 'clique_achadinho', { item: it.item_id, categoria: it.categoria })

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
              <div className="bg-white rounded-2xl overflow-hidden border border-aqua/20 shadow-arena flex flex-col h-full">
                <a href={it.href} target="_blank" rel="noopener noreferrer sponsored" onClick={() => clique(it)}
                  className="block aspect-square bg-white p-3 lg:p-5 relative">
                  {it.image_url && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={it.image_url} alt={it.name} loading="lazy" className="w-full h-full object-contain" />
                  )}
                  <span className="absolute top-2.5 left-2.5 lg:top-3 lg:left-3 text-[10px] lg:text-[11px] font-semibold px-2 py-0.5 rounded-full bg-aqua/[0.08] text-aqua border border-aqua/20 leading-none">
                    {CATEGORIA_LABEL[it.categoria]}
                  </span>
                </a>
                <div className="p-4 lg:p-5 flex flex-col gap-2 flex-1">
                  <a href={it.href} target="_blank" rel="noopener noreferrer sponsored" className="font-heading text-tinta text-xs lg:text-sm font-semibold leading-snug line-clamp-2 min-h-[2rem] lg:min-h-[2.5rem] hover:text-aqua transition-colors">
                    {it.name}
                  </a>
                  <div className="mt-auto flex flex-col gap-1">
                    <p className="font-heading text-coral font-bold text-xl lg:text-2xl leading-none">{brl(it.price)}</p>
                    <p className="flex items-center gap-1.5 lg:gap-2 text-xs lg:text-sm text-tinta/50">
                      <s>{brl(it.regular_price)}</s>
                      <span className="text-[10px] lg:text-[11px] font-semibold px-1.5 py-0.5 rounded-full bg-coral/10 text-coral leading-none whitespace-nowrap" title="Calculado a partir do preço de referência que o próprio anúncio informa">
                        −{it.discount_pct}% vs. ref.
                      </span>
                    </p>
                    <p className="text-[10px] lg:text-[11px] text-tinta/45 leading-snug">
                      preço no Mercado Livre{dia(it.last_seen_at) ? `, visto em ${dia(it.last_seen_at)}` : ''}
                    </p>
                  </div>
                  <a href={it.href} target="_blank" rel="noopener noreferrer sponsored" onClick={() => clique(it)}
                    className="w-full text-center border border-coral/50 text-coral text-xs lg:text-sm font-semibold py-2 lg:py-2.5 rounded-xl hover:bg-coral/5 active:bg-coral/10 active:scale-[0.98] transition-all leading-tight">
                    Ver no Mercado Livre →
                  </a>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
      <button onClick={() => mover(1)} disabled={atEnd} aria-label="Próximos achadinhos" className={`${arrowCls(atEnd)} right-0 translate-x-full ml-2`}>
        <CaretRight size={13} weight="regular" aria-hidden="true" />
      </button>
      {/* Mobile: indicador compacto "3 / 20" (igual ao carrossel de raquetes) */}
      <p className="md:hidden mt-2 text-center text-[11px] text-tinta/50 tabular-nums" aria-hidden="true">
        {Math.min(activeIdx, items.length - 1) + 1} / {items.length}
      </p>
    </div>
  )
}
