import Link from 'next/link'
import type { ReactNode } from 'react'
import type { RacketWithInsights } from '@/lib/recommend'
import DiscoveryFilters, { type SortKey } from './DiscoveryFilters'
import TopPicksSection from './TopPicksSection'
import SiteNav from './SiteNav'

interface Props {
  icon?: ReactNode
  imageUrl?: string
  title: string
  subtitle: string
  rackets: RacketWithInsights[]
  emptyMessage?: string
  defaultSort?: SortKey
  showPrecoFilter?: boolean
  showTextSearch?: boolean
  initialQuery?: string
  topPicks?: RacketWithInsights[]
  topPicksTitle?: string
  topPicksSubtitle?: string
}

export default function DiscoveryPageLayout({
  icon,
  imageUrl,
  title,
  subtitle,
  rackets,
  emptyMessage,
  defaultSort = 'lancamentos',
  showPrecoFilter = true,
  showTextSearch,
  initialQuery,
  topPicks,
  topPicksTitle,
  topPicksSubtitle,
}: Props) {
  const temTopPicks = !!topPicks && topPicks.length > 0
  return (
    <div className="min-h-screen sand-texture">
      <SiteNav maxWidth="max-w-4xl lg:max-w-7xl" />

      {/* Faixa petróleo do topo: quando há top picks o cartão deles entra um pouco por cima dela */}
      <div className="bg-tinta">
        <div className={`max-w-4xl lg:max-w-7xl mx-auto px-5 md:px-8 pt-8 ${temTopPicks ? 'pb-20 md:pb-28' : 'pb-8'}`}>
        {imageUrl ? (
          <div className="flex items-center gap-4">
            <div className="shrink-0 w-20 h-20 rounded-2xl overflow-hidden bg-[#EAF7F6]">
              <img src={imageUrl} alt="" className="w-full h-full object-cover" />
            </div>
            <div className="flex flex-col gap-1">
              <h1 className="text-2xl md:text-3xl font-bold text-white">{title}</h1>
              <p className="text-white/80 text-sm">{subtitle}</p>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2.5 mb-1">
              {icon}
              <h1 className="text-2xl md:text-3xl font-bold text-white">{title}</h1>
            </div>
            <p className="text-white/80 text-sm">{subtitle}</p>
          </div>
        )}

        </div>
      </div>

      <div className={`max-w-4xl lg:max-w-7xl mx-auto px-5 md:px-8 pb-8 flex flex-col gap-6 ${temTopPicks ? '-mt-14 md:-mt-20' : 'pt-6'}`}>

        {/* Top picks — fixo acima da grade, nunca aparece se não houver dado real */}
        {topPicks && topPicks.length > 0 && (
          <TopPicksSection
            rackets={topPicks}
            title={topPicksTitle ?? 'Mais recomendadas pelo Turaquete'}
            subtitle={topPicksSubtitle ?? 'com base em recomendações reais do chat nos últimos 30 dias'}
          />
        )}

        {/* Filters + grid — or empty base message */}
        {rackets.length === 0 ? (
          <p className="text-tinta/80 text-sm">{emptyMessage ?? 'Nenhuma raquete disponível no momento.'}</p>
        ) : (
          <DiscoveryFilters
            rackets={rackets}
            defaultSort={defaultSort}
            showPrecoFilter={showPrecoFilter}
            showTextSearch={showTextSearch}
            initialQuery={initialQuery}
            autoFocusSearch={showTextSearch && !initialQuery}
            topPickIds={topPicks?.map(r => r.id)}
          />
        )}

        {/* CTA */}
        <Link
          href="/"
          className="w-full bg-coral text-white font-semibold text-base py-4 rounded-2xl hover:opacity-90 hover:shadow-[0_8px_28px_rgba(255,94,58,0.40)] active:scale-[0.98] transition-all shadow-md text-center block"
        >
          Encontrar minha raquete ideal
        </Link>

      </div>
    </div>
  )
}
