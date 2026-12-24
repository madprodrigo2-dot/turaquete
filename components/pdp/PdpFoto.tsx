import { Trophy } from '@phosphor-icons/react/dist/ssr'
import BrandLogo from '@/components/BrandLogo'
import { cleanAthleteLabel } from '@/components/RacketBadgeOverlay'
import type { AttributeBadge } from '@/lib/attributeBadge'
import { CARD } from './tom'

interface Props {
  src: string
  alt: string
  athlete?: string
  brandLogo?: string | null
  brandName?: string
  topBadges: AttributeBadge[]
}

const FAIXA = 'flex items-center gap-2 min-h-12 px-3.5 py-2 bg-[#FCFBF9] border-tinta/[0.09]'

// Foto da ficha emoldurada: faixa com destaques e marca em cima, foto no meio, faixa com o atleta
// embaixo (faixa sem conteúdo não aparece). Nada fica por cima da foto, então ela pode ocupar quase
// toda a área: as imagens padronizadas (800x1020) já trazem margem branca própria.
export default function PdpFoto({ src, alt, athlete, brandLogo, brandName, topBadges }: Props) {
  const temMarca = !!(brandLogo || brandName)
  return (
    <div className={`group ${CARD} overflow-hidden`}>
      {(temMarca || topBadges.length > 0) && (
        <div className={`${FAIXA} justify-between border-b`}>
          {topBadges.length > 0 && (
            <div className="flex flex-wrap gap-1 min-w-0">
              {topBadges.map(b => (
                <span key={b.label} className="inline-flex items-center gap-1 h-6 px-2 rounded-md bg-gold-deep text-white text-xs font-bold leading-none whitespace-nowrap">
                  <span aria-hidden="true">★</span>{b.label} {b.value}
                </span>
              ))}
            </div>
          )}
          {brandLogo ? (
            <div className="flex items-center h-6 px-1.5 shrink-0 rounded-md bg-white/70 border border-tinta/10">
              <BrandLogo src={brandLogo} alt={brandName ?? ''} />
            </div>
          ) : brandName ? (
            <span className="shrink-0 text-xs font-semibold text-tinta/60">{brandName}</span>
          ) : null}
        </div>
      )}
      <div className="h-72 lg:h-auto lg:aspect-[11/12] overflow-hidden">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={src}
          alt={alt}
          loading="eager"
          className="w-full h-full object-contain lg:group-hover:scale-[1.06] transition-transform duration-300"
        />
      </div>
      {athlete && (
        <div className={`${FAIXA} border-t`}>
          <span className="inline-flex items-center gap-1 h-6 px-2 max-w-full rounded-md bg-tinta text-white text-xs font-bold leading-none">
            <Trophy weight="fill" size={13} className="text-yellow shrink-0" aria-hidden="true" />
            <span className="truncate">{cleanAthleteLabel(athlete)}</span>
          </span>
        </div>
      )}
    </div>
  )
}
