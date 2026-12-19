export const revalidate = 3600

import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import Link from 'next/link'
import {
  getRaquetaPorSlug, listarRaquetas, suggestComparisons,
  getTopPicksNivelCached, getTopPicksConfortoCached,
} from '@/lib/recommend'
import { getDisplayName } from '@/lib/displayName'
import { SITE_URL, breadcrumbJsonLd } from '@/lib/site'
import BuyButton from '@/components/BuyButton'
import SiteNav from '@/components/SiteNav'
import { buildRacketDescription } from '@/lib/metaDescription'
import { labelVerMaisMarca } from '@/lib/navStack'
import RacketBadgeOverlay from '@/components/RacketBadgeOverlay'
import RacketImageTile from '@/components/RacketImageTile'
import BrandLogo from '@/components/BrandLogo'
import SpecsGrid, { NIVEL_LABEL } from '@/components/SpecsGrid'
import ScoreSection from '@/components/ScoreSection'
import RacketKeyStats from '@/components/RacketKeyStats'
import RacketHexagon from '@/components/RacketHexagon'
import { derivarNivel } from '@/lib/nivel'
import { getTopAttributeBadges } from '@/lib/attributeBadge'
import PriceNote from '@/components/PriceNote'
import ShareButton from '@/components/ShareButton'
import MegaSpinLink from '@/components/MegaSpinLink'
import StickyBuyBar from '@/components/StickyBuyBar'
import PdpNivelBar from '@/components/pdp/PdpNivelBar'
import PdpAdnRapido from '@/components/pdp/PdpAdnRapido'
import PdpComportamento from '@/components/pdp/PdpComportamento'
import { PdpSpecs, PdpTecnologias } from '@/components/pdp/PdpSpecs'
import { linkAfiliadoPermitido } from '@/lib/preco'
import { destinoCompraRaquete } from '@/lib/compra'

// Ficha redesenhada (PDP), ativa para o catálogo inteiro. Para voltar ao piloto
// (só as marcas de PDP_NOVO_MARCAS, resto com a ficha antiga): PDP_NOVO_TODAS = false.
const PDP_NOVO_TODAS = true
const PDP_NOVO_MARCAS = new Set(['zeiq'])

export async function generateStaticParams() {
  const rackets = await listarRaquetas().catch(() => [])
  return rackets.map(r => ({ slug: r.slug }))
}

export async function generateMetadata(
  { params }: { params: Promise<{ slug: string }> }
): Promise<Metadata> {
  const { slug } = await params
  const racket = await getRaquetaPorSlug(slug)
  if (!racket) return {}

  const ins = racket.racket_insights
  const price = racket.price
    ? new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(racket.price)
    : null

  const displayName = getDisplayName(racket)
  const title = `${displayName} — Raquete de Beach Tennis`
  // Frase(s) do perfil + "Indicação gratuita, sem cadastro." (ver lib/metaDescription.ts).
  // O JSON-LD de Product mais abaixo segue usando o perfil_resumo puro, sem a chamada.
  const description = buildRacketDescription(ins?.perfil_resumo, displayName, price)

  return {
    title,
    description,
    alternates: {
      canonical: `https://www.turaquete.com.br/raquetes/${slug}`,
    },
    openGraph: {
      title,
      description,
      ...(racket.image_url && {
        images: [racket.image_url.startsWith('http') ? racket.image_url : `${SITE_URL}${racket.image_url}`],
      }),
      locale: 'pt_BR',
      type: 'website',
    },
  }
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default async function RaquetaPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const [racket, allRackets] = await Promise.all([
    getRaquetaPorSlug(slug),
    listarRaquetas().catch(() => []),
  ])
  if (!racket) notFound()

  const sugestoes = suggestComparisons(racket, allRackets, 6)
  const novoPdp = PDP_NOVO_TODAS || (!!racket.brands?.slug && PDP_NOVO_MARCAS.has(racket.brands.slug)) || process.env.PDP_NOVO_TODAS === '1'

  const ins = racket.racket_insights

  // "Top Pick ativa" — mesmo dado real do TopPicksSection (páginas de nível/
  // conforto), só verificando se ESTA raquete está na lista agora. Checa os
  // dois universos possíveis (nível calculado + conforto, se elbow_friendly)
  // porque uma raquete pode estar em qualquer um dos dois, não só um.
  const racketNivel = derivarNivel(racket)
  const [nivelTopPicks, confortoTopPicks] = await Promise.all([
    racketNivel
      ? getTopPicksNivelCached(racketNivel).catch(() => [])
      : Promise.resolve([]),
    ins?.elbow_friendly
      ? getTopPicksConfortoCached().catch(() => [])
      : Promise.resolve([]),
  ])
  const isTopPick = nivelTopPicks.some(r => r.id === racket.id) || confortoTopPicks.some(r => r.id === racket.id)
  const price = racket.price
    ? new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(racket.price)
    : null
  const buyUrl   = racket.affiliate_url ?? racket.source_url
  // Botão direto ao destino (lib/compra.ts): HTML com o anúncio limpo; o BuyLink troca para o link oficial só com interação humana.
  const compra   = destinoCompraRaquete(racket)
  const linkTipo: 'afiliado' | 'oficial' = linkAfiliadoPermitido(racket) ? 'afiliado' : 'oficial'

  const product = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: getDisplayName(racket),
    ...(ins?.perfil_resumo && { description: ins.perfil_resumo }),
    ...(racket.image_url && {
      image: racket.image_url.startsWith('http') ? racket.image_url : `${SITE_URL}${racket.image_url}`,
    }),
    ...(racket.brands?.name && { brand: { '@type': 'Brand', name: racket.brands.name } }),
    ...(racket.price && buyUrl && {
      offers: {
        '@type': 'Offer',
        price: racket.price,
        priceCurrency: racket.currency ?? 'BRL',
        // Página da própria raquete, nunca o link de afiliado (crawler no link de afiliado = tráfego não orgânico).
        url: `${SITE_URL}/raquetes/${racket.slug}`,
        availability: 'https://schema.org/InStock',
      },
    }),
  }

  const extra = (racket.specs_extra as Record<string, unknown> | null) ?? {}
  const tecnologias = (Array.isArray(extra.tecnologias)
    ? (extra.tecnologias as { nome: string; tipo: string }[])
    : []
  ).filter(t => !['material', 'núcleo', 'nucleo'].includes(t.tipo))
  const athleteRaw = extra.atleta
  const athlete: string | undefined = Array.isArray(athleteRaw)
    ? (athleteRaw as string[]).filter(Boolean).join(' & ') || undefined
    : typeof athleteRaw === 'string' ? athleteRaw : undefined
  const tratamentoFabrica = extra.tratamento_fabrica as boolean | undefined

  const breadcrumb = breadcrumbJsonLd([
    { name: 'Turaquete', url: SITE_URL },
    ...(racket.brands?.slug
      ? [{ name: racket.brands.name, url: `${SITE_URL}/marcas/${racket.brands.slug}` }]
      : []),
    { name: getDisplayName(racket) },
  ])

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(product) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumb) }}
      />

      <div className="min-h-screen sand-texture">
        <SiteNav
          useHistory
          fallbackHref={racket.brands?.slug ? `/marcas/${racket.brands.slug}` : '/'}
          fallbackLabel={labelVerMaisMarca(racket.brands?.slug ? racket.brands?.name : null)}
          maxWidth="max-w-7xl"
        />

        <div className="max-w-7xl mx-auto px-5 md:px-10 py-8">

          {/* Layout: coluna única mobile, 2 colunas desktop (imagem sticky + conteúdo) */}
          <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[1fr_1.15fr] lg:gap-10 lg:items-start">

            {/* ── Coluna esquerda: imagem sticky ── */}
            <div className="lg:sticky lg:top-20">
              {racket.image_url ? (
                <>
                  {/* Mobile: caixa com padding, como sempre foi */}
                  <div className="lg:hidden bg-white rounded-2xl p-6 flex items-center justify-center shadow-card border border-[rgba(14,58,64,0.06)] min-h-[220px]">
                    <div className="relative overflow-hidden">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={racket.image_url}
                        alt={racket.name}
                        className="object-contain max-h-72 w-auto"
                      />
                      <RacketBadgeOverlay athlete={athlete} brandLogo={racket.brands?.logo_url} brandName={racket.brands?.name} size="detail" topBadges={getTopAttributeBadges(racket.racket_insights)} />
                    </div>
                  </div>
                  {/* Desktop: tile edge-to-edge, mesmo padrão usado no resto do site */}
                  <div className="group hidden lg:block rounded-2xl overflow-hidden shadow-card border border-[rgba(14,58,64,0.06)]">
                    <RacketImageTile
                      src={racket.image_url}
                      alt={racket.name}
                      athlete={athlete}
                      brandLogo={racket.brands?.logo_url}
                      brandName={racket.brands?.name}
                      badgeSize="detail"
                      loading="eager"
                      topBadges={getTopAttributeBadges(racket.racket_insights)}
                      hoverScale
                    />
                  </div>
                </>
              ) : (
                <div className="bg-white rounded-2xl p-6 flex items-center justify-center shadow-card border border-[rgba(14,58,64,0.06)] min-h-[220px]">
                  <div className="flex flex-col items-center gap-3 text-aqua/30">
                    <svg width="64" height="64" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      <ellipse cx="12" cy="9.5" rx="6" ry="7.5" fill="currentColor" />
                      <rect x="10.5" y="16" width="3" height="7" rx="1.5" fill="currentColor" />
                    </svg>
                    <span className="text-xs text-tinta/30">{getDisplayName(racket)}</span>
                  </div>
                </div>
              )}
            </div>

            {/* ── Coluna direita: todo o conteúdo ── */}
            <div className="flex flex-col gap-5">

              {/* Título + preço + badges */}
              <div className="flex flex-col gap-2">
                <h1 className="text-2xl md:text-3xl font-bold text-tinta leading-tight">{getDisplayName(racket)}</h1>
                {price && (
                  <div>
                    <p className="text-coral text-2xl font-bold">{price}</p>
                    <PriceNote
                      updatedAt={racket.price_updated_at}
                      compra={compra}
                      slug={racket.slug}
                      className="mt-0.5"
                    />
                  </div>
                )}
                <div className="flex gap-2 flex-wrap mt-1">
                  {(() => {
                    const nivel = derivarNivel(racket)
                    // Ficha nova: o nível vira a barra "Nível recomendado" abaixo do
                    // veredicto; o badge "De iniciante a avançado" sairia contradizendo
                    // um veredicto que soa mais avançado.
                    return nivel && !novoPdp ? (
                      <span className="bg-aqua/[0.08] text-aqua text-xs font-semibold px-3 py-1 rounded-full border border-aqua/20">
                        {NIVEL_LABEL[nivel] ?? nivel}
                      </span>
                    ) : null
                  })()}
                  {(ins?.elbow_friendly || ins?.shoulder_friendly) && (
                    <span className="bg-emerald-50 text-emerald-700 text-xs font-semibold px-3 py-1 rounded-full">
                      Leve nas articulações
                    </span>
                  )}
                  {racket.weight_g != null && racket.weight_g >= 340 && (
                    <span className="bg-tinta/5 text-tinta/70 text-xs font-semibold px-3 py-1 rounded-full border border-tinta/15">
                      Peso alto de fábrica
                    </span>
                  )}
                </div>
              </div>

              {/* CTA compra — borda dourada quando a raquete é uma Top Pick
                  ativa agora (mesmo fundo coral, só o contorno muda). id usado
                  pelo StickyBuyBar (IntersectionObserver) pra saber quando
                  mostrar a barra fixa no mobile. */}
              {compra ? (
                <div id="main-buy-cta">
                <BuyButton
                  compra={compra}
                  racketName={racket.name}
                  racketSlug={racket.slug}
                  linkTipo={linkTipo}
                  className={`w-full bg-coral text-white font-semibold text-base py-4 rounded-2xl hover:opacity-90 hover:shadow-[0_8px_28px_rgba(255,94,58,0.40)] active:scale-[0.98] transition-all text-center block ${
                    isTopPick
                      ? 'border-2 border-gold-deep shadow-[0_0_0_3px_rgba(168,99,27,0.18),0_2px_8px_rgba(14,58,64,0.06),0_14px_34px_rgba(14,58,64,0.09)]'
                      : 'shadow-md'
                  }`}
                >
                  {price ? `Ver no Mercado Livre → ${price}` : 'Ver preço no Mercado Livre →'}
                </BuyButton>
                {linkTipo === 'afiliado' && (
                  <p className="text-center text-[10px] text-tinta/40 mt-1.5 leading-none">Link de afiliado</p>
                )}
                </div>
              ) : (
                <Link
                  href="/?chat=1"
                  className="w-full bg-aqua text-white font-semibold text-base py-4 rounded-2xl hover:opacity-90 active:scale-[0.98] transition-all shadow-md text-center block"
                >
                  Falar com a especialista
                </Link>
              )}

              {novoPdp ? (
              <>
              {/* ── Ficha redesenhada (piloto) ──
                  veredicto curto + barra de nível → DNA rápido → hexágono +
                  3 cartões de comportamento → ficha técnica + tecnologias */}
              {(ins?.perfil_resumo || ins) && (
                <div className="bg-white rounded-2xl p-5 shadow-card border border-[rgba(14,58,64,0.06)] flex flex-col gap-4">
                  {ins?.perfil_resumo && (
                    <p className="text-tinta leading-relaxed text-sm">{ins.perfil_resumo}</p>
                  )}
                  <PdpNivelBar racket={racket} />
                </div>
              )}
              <PdpAdnRapido racket={racket} />
              <PdpComportamento racket={racket} tratamentoFabrica={tratamentoFabrica} />
              <PdpSpecs racket={racket} athlete={athlete} tratamentoFabrica={tratamentoFabrica} />
              <PdpTecnologias tecnologias={tecnologias} />
              </>
              ) : (
              <>
              {/* Perfil resumo */}
              {ins?.perfil_resumo && (
                <div className="bg-white rounded-2xl p-5 shadow-card border border-[rgba(14,58,64,0.06)]">
                  <p className="text-tinta leading-relaxed text-sm">{ins.perfil_resumo}</p>
                </div>
              )}

              {/* Pontuações */}
              {ins && (ins.power !== null || ins.control !== null) && (
                <div className="bg-white rounded-2xl p-5 shadow-card border border-[rgba(14,58,64,0.06)] flex flex-col gap-4">
                  <p className="text-tinta font-semibold text-sm">Avaliação</p>
                  <RacketHexagon racket={racket} />
                  <ScoreSection
                    power={ins.power}
                    control={ins.control}
                    comfort={ins.comfort}
                    maneuverability={ins.maneuverability}
                    spin={ins.spin}
                    stability={ins.stability}
                    tratamentoFabrica={tratamentoFabrica}
                  />
                  <RacketKeyStats racket={racket} />
                </div>
              )}

              {/* Separador fino entre seções — pedido do Rodrigo. Dentro do mesmo
                  `&&` da Avaliação: só aparece quando a seção de cima existe de
                  verdade, senão ficava uma linha órfã sem nada acima. */}
              {ins && (ins.power !== null || ins.control !== null) && (
                <div className="h-px bg-tinta/30" aria-hidden="true" />
              )}

              {/* Specs + Tecnologias — 2 colunas no desktop (Delta 27: colunas desiguais
                  1.3fr/1fr + items-start, pra Tecnologias não esticar até a altura de
                  Especificações quando tem poucas tags) */}
              <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[1.3fr_1fr] lg:items-start lg:gap-3.5">
                <div className="bg-white rounded-2xl p-5 shadow-card border border-[rgba(14,58,64,0.06)]">
                  <p className="text-tinta font-semibold text-sm mb-3">Especificações</p>
                  <SpecsGrid racket={racket} hideTechRows />
                  <MegaSpinLink racketId={racket.id} racketSlug={racket.slug} racketName={racket.name} />
                </div>

                {tecnologias.length > 0 && (
                  <div className="bg-white rounded-2xl p-5 shadow-card border border-[rgba(14,58,64,0.06)]">
                    <p className="text-tinta font-semibold text-sm mb-3">Tecnologias e acabamentos</p>
                    <div className="flex flex-wrap gap-2">
                      {tecnologias.map((t, i) => (
                        <span
                          key={i}
                          className="bg-aqua/[0.07] text-tinta text-xs font-medium px-3 py-1.5 rounded-full border border-aqua/15"
                        >
                          {t.nome}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              </>
              )}

              <div className="h-px bg-tinta/30" aria-hidden="true" />

              {/* Comparar + Compartilhar */}
              <div className="bg-white rounded-2xl px-5 py-4 shadow-card border border-[rgba(14,58,64,0.06)] flex flex-col gap-4">
                <div className="flex gap-2">
                  <Link
                    href={`/comparar?a=${racket.slug}`}
                    className="flex items-center gap-2 flex-1 border border-tinta/15 text-tinta/55 font-medium text-sm py-2.5 px-3.5 rounded-xl hover:bg-tinta/5 hover:border-tinta/25 active:scale-[0.98] transition-all"
                  >
                    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" className="shrink-0 text-[#0CC0BE]">
                      <path d="M8 1L14 4.5V11.5L8 15L2 11.5V4.5L8 1Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"/>
                      <path d="M8 4.5L11 6.25V9.75L8 11.5L5 9.75V6.25L8 4.5Z" stroke="currentColor" strokeWidth="1" strokeLinejoin="round" strokeOpacity="0.4"/>
                      <line x1="8" y1="1" x2="8" y2="4.5" stroke="currentColor" strokeWidth="1" strokeOpacity="0.35"/>
                      <line x1="14" y1="4.5" x2="11" y2="6.25" stroke="currentColor" strokeWidth="1" strokeOpacity="0.35"/>
                      <line x1="14" y1="11.5" x2="11" y2="9.75" stroke="currentColor" strokeWidth="1" strokeOpacity="0.35"/>
                      <line x1="8" y1="15" x2="8" y2="11.5" stroke="currentColor" strokeWidth="1" strokeOpacity="0.35"/>
                      <line x1="2" y1="11.5" x2="5" y2="9.75" stroke="currentColor" strokeWidth="1" strokeOpacity="0.35"/>
                      <line x1="2" y1="4.5" x2="5" y2="6.25" stroke="currentColor" strokeWidth="1" strokeOpacity="0.35"/>
                    </svg>
                    <span>Comparar</span>
                  </Link>
                  <ShareButton racketName={getDisplayName(racket)} slug={racket.slug} />
                </div>
                {sugestoes.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <p className="text-xs text-tinta/40 font-medium">Comparações populares</p>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {sugestoes.map(s => (
                        <Link
                          key={s.slug}
                          href={`/comparar/${racket.slug}-vs-${s.slug}`}
                          className="flex items-center gap-3 bg-[#F3FAFA] border border-aqua/10 rounded-2xl px-4 py-3 hover:border-aqua/30 hover:bg-aqua/6 active:scale-[0.98] transition-all"
                        >
                          <div className="relative w-8 h-[41px] shrink-0 rounded-md border border-tinta/8 bg-white overflow-hidden">
                            {s.image_url ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={s.image_url} alt="" className="absolute inset-0 w-full h-full object-contain p-0.5" />
                            ) : null}
                          </div>
                          <span className="flex-1 text-sm font-semibold text-tinta">vs {s.name}</span>
                          {s.brands?.logo_url && (
                            <div className="shrink-0 h-5 flex items-center rounded-md bg-white px-1.5">
                              <BrandLogo src={s.brands.logo_url} alt={s.brands.name ?? ''} />
                            </div>
                          )}
                          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true" className="shrink-0 text-tinta/25">
                            <path d="M6 3l5 5-5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                          </svg>
                        </Link>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* CTA secundário — peso visual subido (pedido do Rodrigo): era um link
                  sublinhado simples, agora é um botão outline com os tokens aqua,
                  pra ficar visível sem competir com o CTA principal coral. */}
              {compra && (
                <Link
                  href="/?chat=1"
                  className="w-full flex items-center justify-center gap-2 border border-aqua/25 text-aqua font-semibold text-sm py-3 rounded-xl hover:bg-aqua/5 hover:border-aqua/40 active:scale-[0.98] transition-all"
                >
                  Não tem certeza? Fale com a especialista →
                </Link>
              )}


            </div>{/* fim coluna direita */}
          </div>
        </div>
      </div>

      {compra && (
        <StickyBuyBar
          price={price}
          compra={compra}
          racketName={racket.name}
          racketSlug={racket.slug}
          linkTipo={linkTipo}
          observeId="main-buy-cta"
        />
      )}
    </>
  )
}
