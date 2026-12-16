import RacketBadgeOverlay from './RacketBadgeOverlay'
import type { AttributeBadge } from '@/lib/attributeBadge'

interface Props {
  src?: string | null
  alt: string
  athlete?: string
  brandLogo?: string | null
  brandName?: string
  hoverScale?: boolean
  loading?: 'lazy' | 'eager'
  // Passthrough to RacketBadgeOverlay — 'detail' scales the athlete pill up for
  // the product-detail hero photo. Defaults to 'card' (see RacketBadgeOverlay).
  badgeSize?: 'card' | 'detail'
  // Passthrough to RacketBadgeOverlay — só os 3 callers aprovados devem passar isso.
  topBadges?: AttributeBadge[]
  // 'large' = cards das grades de listagem (categoria, marca, carrosséis da
  // home): menos respiro em volta da foto pra raquete aparecer maior, mais
  // ainda no desktop. As fotos padronizadas (800x1020) já trazem ~13% de
  // margem branca em cima/embaixo, então o padding padrão de 13% sobrava.
  imageFill?: 'default' | 'large'
}

function Placeholder() {
  return (
    <svg width="32" height="32" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <ellipse cx="12" cy="9.5" rx="6" ry="7.5" fill="#0CC0BE" />
      <rect x="10.5" y="16" width="3" height="7" rx="1.5" fill="#0CC0BE" />
    </svg>
  )
}

// Single source of truth for the racket image tile + badge overlay.
// Always uses relative + overflow-hidden so the badges are clipped to the tile
// and can never escape card bounds or bleed over a sticky header (z-10 < z-30).
export default function RacketImageTile({ src, alt, athlete, brandLogo, brandName, hoverScale, loading = 'lazy', badgeSize = 'card', topBadges, imageFill = 'default' }: Props) {
  return (
    <div className={`relative aspect-[800/1020] bg-white rounded-xl border border-tinta/8 overflow-hidden shrink-0 ${imageFill === 'large' ? 'p-[8%] lg:p-[4%]' : 'p-[13%]'}`}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={alt}
          loading={loading}
          className={`object-contain w-full h-full${hoverScale ? ' group-hover:scale-[1.06] transition-transform duration-300' : ''}`}
        />
      ) : (
        <Placeholder />
      )}
      <RacketBadgeOverlay athlete={athlete} brandLogo={brandLogo} brandName={brandName} size={badgeSize} topBadges={topBadges} />
    </div>
  )
}
