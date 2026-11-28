'use client'

import { useState, useMemo, useRef, useEffect, Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { MagnifyingGlass, X } from '@phosphor-icons/react'
import type { RacketWithInsights } from '@/lib/recommend'
import DiscoveryRacketCard from './DiscoveryRacketCard'
import NaoAcheiWidget from './NaoAcheiWidget'
import { PRECO_BUCKETS } from '@/lib/agent/preco-buckets'
import CatalogFilterControls from './CatalogFilterControls'
import { applyCatalogFilters, hasCatalogFilter, EMPTY_CATALOG_FILTERS, type CatalogFilterState } from '@/lib/catalogFilters'
import { parseCatalogParams, parseFaixa, parseOrdem, catalogToParams, replaceUrlParams, SORT_KEYS, type ParamsLike } from '@/lib/urlFilters'

function normalize(s: string) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

export type SortKey =
  | 'lancamentos' | 'menor-preco' | 'maior-preco'
  | 'potencia' | 'controle' | 'conforto' | 'manuseio' | 'estabilidade'

// Ordenação por pontuação do motor — todo MOTOR_DIMS (lib/motor.ts) menos spin,
// de propósito: spin é ajustável por tratamento pós-venda (ver CompareView.tsx),
// não é uma característica fixa da raquete, não faz sentido como critério de
// ordem. Decisão de Rodrigo 2026-10-25.
const SCORE_SORT_DIM: Partial<Record<SortKey, keyof NonNullable<RacketWithInsights['racket_insights']>>> = {
  potencia:     'power',
  controle:     'control',
  conforto:     'comfort',
  manuseio:     'maneuverability',
  estabilidade: 'stability',
}

interface Props {
  rackets: RacketWithInsights[]
  defaultSort: SortKey
  showPrecoFilter: boolean
  showTextSearch?: boolean
  initialQuery?: string
  autoFocusSearch?: boolean
  // Passthrough pro card — borda dourada quando a raquete é Top Pick ativa.
  topPickIds?: number[]
}

// Os filtros espelham a URL (?faixa=&marca=&ordem=&q=&cor=&nivel=...): "Voltar" da ficha restaura a lista
// filtrada e o link filtrado é compartilhável (lib/urlFilters.ts). useSearchParams exige Suspense; o fallback
// é a própria grade sem filtros (sp=null), então o HTML estático (SEO) continua trazendo todas as raquetes.
export default function DiscoveryFilters(props: Props) {
  return (
    <Suspense fallback={<DiscoveryFiltersInner {...props} sp={null} />}>
      <DiscoveryFiltersWithParams {...props} />
    </Suspense>
  )
}

function DiscoveryFiltersWithParams(props: Props) {
  return <DiscoveryFiltersInner {...props} sp={useSearchParams()} />
}

function DiscoveryFiltersInner({ rackets, defaultSort, showPrecoFilter, showTextSearch, initialQuery, autoFocusSearch, topPickIds, sp }: Props & { sp: ParamsLike | null }) {
  const [precoKey, setPrecoKey] = useState<string>(() => (showPrecoFilter ? parseFaixa(sp) : 'todas'))
  const [marca, setMarca] = useState<string>(() => {
    const m = sp?.get('marca')
    return m && rackets.some(r => r.brands?.name === m) ? m : 'todas'
  })
  const [sort, setSort] = useState<SortKey>(() => parseOrdem(sp, SORT_KEYS, defaultSort))
  const [query, setQuery] = useState<string>(() => (showTextSearch ? (sp?.get('q') ?? initialQuery ?? '') : (initialQuery ?? '')))
  const [catalog, setCatalog] = useState<CatalogFilterState>(() => parseCatalogParams(sp))
  const searchRef = useRef<HTMLInputElement>(null)

  // Estado -> URL (replaceState: sem nova entrada de histórico, sem refetch, sem scroll). Não roda no fallback
  // (sp=null), senão apagaria os params antes de eles serem lidos, nem na 1ª montagem (estado já veio da URL).
  const primeiraRender = useRef(true)
  useEffect(() => {
    if (primeiraRender.current) { primeiraRender.current = false; return }
    if (sp === null) return
    replaceUrlParams({
      faixa: showPrecoFilter && precoKey !== 'todas' ? precoKey : null,
      marca: marca !== 'todas' ? marca : null,
      ordem: sort !== defaultSort ? sort : null,
      ...(showTextSearch ? { q: query.trim() ? query : null } : {}),
      ...catalogToParams(catalog),
    })
  }, [precoKey, marca, sort, query, catalog, sp, showPrecoFilter, showTextSearch, defaultSort])

  const brands = useMemo(() => {
    const seen = new Set<string>()
    for (const r of rackets) {
      const name = r.brands?.name
      if (name) seen.add(name)
    }
    return [...seen].sort()
  }, [rackets])

  const filtered = useMemo(() => {
    let out = [...rackets]

    if (showTextSearch && query.trim()) {
      const q = normalize(query.trim())
      out = out.filter(r =>
        normalize(r.name).includes(q) ||
        normalize(r.brands?.name ?? '').includes(q) ||
        normalize(r.nome_base ?? '').includes(q) ||
        (r.nome_base && r.model_year ? normalize(`${r.nome_base} ${r.model_year}`).includes(q) : false)
      )
    }

    if (showPrecoFilter && precoKey !== 'todas') {
      const bucket = PRECO_BUCKETS.find(b => b.label === precoKey)
      if (bucket) {
        out = out.filter(r => {
          const p = r.price ?? 0
          return p >= bucket.min && (bucket.max == null || p <= bucket.max)
        })
      }
    }

    if (marca !== 'todas') {
      out = out.filter(r => r.brands?.name === marca)
    }

    out = applyCatalogFilters(out, catalog)

    const scoreDim = SCORE_SORT_DIM[sort]
    if (sort === 'menor-preco') {
      out.sort((a, b) => (a.price ?? 0) - (b.price ?? 0))
    } else if (sort === 'maior-preco') {
      out.sort((a, b) => (b.price ?? 0) - (a.price ?? 0))
    } else if (scoreDim) {
      // Melhor pontuação primeiro; sem nota fica por último (nulo tratado como -1).
      out.sort((a, b) => {
        const av = a.racket_insights?.[scoreDim] as number | null | undefined
        const bv = b.racket_insights?.[scoreDim] as number | null | undefined
        return (bv ?? -1) - (av ?? -1)
      })
    } else {
      // Lançamentos primeiro: model_year desc, created_at desc como desempate dentro do mesmo ano.
      out.sort((a, b) => {
        const anoDiff = (b.model_year ?? 0) - (a.model_year ?? 0)
        if (anoDiff !== 0) return anoDiff
        return new Date(b.created_at ?? 0).getTime() - new Date(a.created_at ?? 0).getTime()
      })
    }

    return out
  }, [rackets, precoKey, marca, sort, showPrecoFilter, showTextSearch, query, catalog])

  const hasActiveFilter = (showTextSearch && query.trim() !== '') || (showPrecoFilter && precoKey !== 'todas') || marca !== 'todas' || hasCatalogFilter(catalog)

  function clearFilters() {
    setPrecoKey('todas')
    setMarca('todas')
    setQuery('')
    setCatalog(EMPTY_CATALOG_FILTERS)
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Filters */}
      <div className="flex flex-col gap-3">
        {showTextSearch && (
          <div className="relative">
            <MagnifyingGlass size={16} weight="regular" aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-tinta/30 pointer-events-none" />
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Buscar por nome ou marca..."
              autoFocus={autoFocusSearch}
              aria-label="Buscar raquete por nome ou marca"
              className="w-full pl-9 pr-4 py-2.5 text-sm border border-tinta/15 rounded-xl bg-white text-tinta placeholder:text-tinta/35 focus:outline-none focus:ring-2 focus:ring-aqua/40 focus:border-aqua transition-colors"
            />
            {query && (
              <button
                onClick={() => setQuery('')}
                aria-label="Limpar busca"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-tinta/30 hover:text-tinta/60 transition-colors"
              >
                <X size={14} weight="regular" aria-hidden="true" />
              </button>
            )}
          </div>
        )}
        {showPrecoFilter && (
          <div className="-mr-5 md:mr-0 relative">
            <div className="flex gap-2 overflow-x-auto pb-1 pr-2 md:pr-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <button
                onClick={e => {
                  setPrecoKey('todas')
                  e.currentTarget.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' })
                }}
                className={`text-xs px-3 py-1.5 rounded-full border transition-colors font-medium whitespace-nowrap ${
                  precoKey === 'todas'
                    ? 'bg-aqua text-white border-aqua'
                    : 'bg-white text-tinta/70 border-tinta/15 hover:border-aqua/50'
                }`}
              >
                Todas as faixas
              </button>
              {PRECO_BUCKETS.map(b => (
                <button
                  key={b.label}
                  onClick={e => {
                    setPrecoKey(b.label)
                    e.currentTarget.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' })
                  }}
                  className={`text-xs px-3 py-1.5 rounded-full border transition-colors font-medium whitespace-nowrap ${
                    precoKey === b.label
                      ? 'bg-aqua text-white border-aqua'
                      : 'bg-white text-tinta/70 border-tinta/15 hover:border-aqua/50'
                  }`}
                >
                  {b.label}
                </button>
              ))}
            </div>
            <div className="pointer-events-none absolute left-0 top-0 bottom-1 w-8 bg-gradient-to-r from-[#F7F3EC] to-transparent md:hidden" />
            <div className="pointer-events-none absolute right-0 top-0 bottom-1 w-14 bg-gradient-to-l from-[#F7F3EC] to-transparent md:hidden" />
          </div>
        )}

        <CatalogFilterControls rackets={rackets} state={catalog} onChange={setCatalog} resultCount={filtered.length} />

        <div className="flex gap-2 md:gap-3 items-center">
          {brands.length > 1 && (
            <div className="flex items-center gap-1.5 md:gap-2 min-w-0 flex-1 md:flex-initial">
              <label className="hidden md:inline text-xs text-tinta/50 shrink-0">Marca</label>
              <select
                value={marca}
                onChange={e => setMarca(e.target.value)}
                className="w-full min-w-0 text-xs border border-tinta/15 rounded-xl px-2.5 py-1.5 bg-white text-tinta focus:outline-none focus:ring-1 focus:ring-aqua"
              >
                <option value="todas">Todas as marcas</option>
                {brands.map(b => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </select>
            </div>
          )}

          <div className="flex items-center gap-1.5 md:gap-2 min-w-0 flex-1 md:flex-initial">
            <label className="hidden md:inline text-xs text-tinta/50 shrink-0">Ordenar</label>
            <select
              value={sort}
              onChange={e => setSort(e.target.value as SortKey)}
              className="w-full min-w-0 text-xs border border-tinta/15 rounded-xl px-2.5 py-1.5 bg-white text-tinta focus:outline-none focus:ring-1 focus:ring-aqua"
            >
              <optgroup label="Padrão">
                <option value="lancamentos">Lançamentos</option>
                <option value="menor-preco">Menor preço</option>
                <option value="maior-preco">Maior preço</option>
              </optgroup>
              <optgroup label="Pontuação">
                <option value="manuseio">Melhor manuseio</option>
                <option value="controle">Melhor controle</option>
                <option value="potencia">Melhor potência</option>
                <option value="conforto">Melhor conforto</option>
                <option value="estabilidade">Melhor estabilidade</option>
              </optgroup>
            </select>
          </div>
        </div>
      </div>

      {/* Counter */}
      <p className="text-tinta/40 text-xs">
        {filtered.length}{' '}
        {filtered.length === 1 ? 'raquete disponível' : 'raquetes disponíveis'}
        {hasActiveFilter && ' com esses filtros'}
      </p>

      {/* Grid or empty state */}
      {filtered.length > 0 ? (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {filtered.map(r => (
              <DiscoveryRacketCard key={r.id} racket={r} topPickIds={topPickIds} />
            ))}
          </div>
          {showTextSearch && query.trim() && (
            <NaoAcheiWidget key={query.trim()} termoInicial={query.trim()} origem="lista" />
          )}
        </>
      ) : (
        <div className="py-12 text-center flex flex-col items-center gap-2">
          {showTextSearch && query.trim() ? (
            <>
              <p className="text-tinta/50 text-sm">Nenhuma raquete encontrada para &ldquo;{query.trim()}&rdquo;.</p>
              <p className="text-tinta/40 text-xs">Tente outro nome ou marca.</p>
            </>
          ) : (
            <>
              <p className="text-tinta/50 text-sm">Nenhuma raquete com esses filtros.</p>
              <p className="text-tinta/40 text-xs">Tente outra faixa ou marca.</p>
            </>
          )}
          <button
            onClick={clearFilters}
            className="mt-1 text-xs text-aqua hover:underline font-medium"
          >
            Limpar filtros
          </button>
          {showTextSearch && query.trim() && (
            <NaoAcheiWidget key={query.trim()} termoInicial={query.trim()} origem="zero_results" />
          )}
        </div>
      )}
    </div>
  )
}
