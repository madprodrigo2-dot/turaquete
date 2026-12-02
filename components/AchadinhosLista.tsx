'use client'

import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { sendGAEvent } from '@next/third-parties/google'
import type { AchadinhoCard } from '@/lib/achadinhos-home'
import type { AchadinhoCategoria } from '@/lib/achadinhos'
import type { ParamsLike } from '@/lib/urlFilters'
import { replaceUrlParams } from '@/lib/urlFilters'
import { agruparSimilares } from '@/lib/achadinhos-similares'
import {
  CATEGORIAS, CATEGORIA_LABEL_PLURAL, ORDENS, ORDEM_LABEL, DESCONTOS_MIN,
  lerFiltros, filtrosParaParams, aplicarFiltros, contarPorCategoria, temFiltro, FILTROS_PADRAO,
  type FiltrosAchadinhos, type Ordem,
} from '@/lib/achadinhosFiltros'
import AchadinhoCardView from './AchadinhoCardView'

const PAGINA = 24

type Grupo = AchadinhoCard & { similares: AchadinhoCard[] }

// Filtros espelhados na URL (?cat=&ordem=&desc=&agrupar=0), como no catálogo: "Voltar" restaura a lista e o link é
// compartilhável. useSearchParams exige Suspense; o fallback é a própria lista sem filtros (sp=null), então o HTML
// inicial já traz tudo. Anúncios muito parecidos (mesmo produto anunciado mais de uma vez) vêm agrupados em um cartão
// com "+N parecidos" que desdobra os demais.
export default function AchadinhosLista({ items }: { items: AchadinhoCard[] }) {
  return (
    <Suspense fallback={<Inner items={items} sp={null} />}>
      <ComParams items={items} />
    </Suspense>
  )
}

function ComParams({ items }: { items: AchadinhoCard[] }) {
  return <Inner items={items} sp={useSearchParams()} />
}

function Inner({ items, sp }: { items: AchadinhoCard[]; sp: ParamsLike | null }) {
  const [f, setF] = useState<FiltrosAchadinhos>(() => lerFiltros(sp))
  const [visiveis, setVisiveis] = useState(PAGINA)
  const [abertos, setAbertos] = useState<Set<string>>(() => new Set())

  const primeira = useRef(true)
  useEffect(() => {
    if (primeira.current) { primeira.current = false; return }
    if (sp === null) return
    replaceUrlParams(filtrosParaParams(f))
  }, [f, sp])

  const muda = (novo: Partial<FiltrosAchadinhos>) => {
    setF(prev => ({ ...prev, ...novo }))
    setVisiveis(PAGINA)
    sendGAEvent('event', 'achadinhos_filtro', { filtro: Object.keys(novo).join(',') })
  }

  const alterna = (id: string) => setAbertos(prev => {
    const n = new Set(prev)
    if (n.has(id)) n.delete(id); else n.add(id)
    return n
  })

  // Grupos de parecidos (calculado uma vez); com "agrupar" desligado cada anúncio vira um grupo de 1.
  const grupos = useMemo(() => agruparSimilares(items), [items])
  const base: Grupo[] = useMemo(
    () => (f.agrupar
      ? grupos.map(g => ({ ...g.principal, similares: g.similares }))
      : items.map(i => ({ ...i, similares: [] }))),
    [f.agrupar, grupos, items],
  )

  const contagem = useMemo(() => contarPorCategoria(base), [base])
  const filtrados = useMemo(() => aplicarFiltros(base, f), [base, f])
  const mostrados = filtrados.slice(0, visiveis)
  const agrupados = filtrados.reduce((a, g) => a + g.similares.length, 0)

  const chip = (ativo: boolean) =>
    `text-xs md:text-sm px-3 py-1.5 rounded-full border transition-colors font-medium whitespace-nowrap ${
      ativo ? 'bg-aqua text-white border-aqua' : 'bg-white text-tinta/70 border-tinta/15 hover:border-aqua/50'
    }`
  const selectCls = 'w-full min-w-0 text-xs md:text-sm border border-tinta/15 rounded-xl px-2.5 py-1.5 bg-white text-tinta focus:outline-none focus:ring-1 focus:ring-aqua'

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3">
        <div className="-mr-5 md:mr-0 relative">
          <div className="flex gap-2 overflow-x-auto pb-1 pr-5 md:pr-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <button onClick={() => muda({ categoria: null })} className={chip(f.categoria === null)}>Todos ({base.length})</button>
            {CATEGORIAS.filter(c => contagem[c] > 0).map(c => (
              <button key={c} onClick={() => muda({ categoria: c as AchadinhoCategoria })} className={chip(f.categoria === c)}>
                {CATEGORIA_LABEL_PLURAL[c]} ({contagem[c]})
              </button>
            ))}
          </div>
        </div>
        <div className="flex gap-2 md:gap-3 items-center flex-wrap">
          <div className="flex items-center gap-1.5 md:gap-2 min-w-0 flex-1 md:flex-initial">
            <label className="hidden md:inline text-xs text-tinta/50 shrink-0" htmlFor="ach-ordem">Ordenar</label>
            <select id="ach-ordem" value={f.ordem} onChange={e => muda({ ordem: e.target.value as Ordem })} className={selectCls}>
              {ORDENS.map(o => <option key={o} value={o}>{ORDEM_LABEL[o]}</option>)}
            </select>
          </div>
          <div className="flex items-center gap-1.5 md:gap-2 min-w-0 flex-1 md:flex-initial">
            <label className="hidden md:inline text-xs text-tinta/50 shrink-0" htmlFor="ach-desc">Desconto</label>
            <select id="ach-desc" value={f.descontoMin} onChange={e => muda({ descontoMin: Number(e.target.value) })} className={selectCls}>
              <option value={0}>Qualquer desconto</option>
              {DESCONTOS_MIN.filter(d => d > 20).map(d => <option key={d} value={d}>{d}% ou mais</option>)}
            </select>
          </div>
          <label className="flex items-center gap-1.5 text-xs md:text-sm text-tinta/70 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={f.agrupar}
              onChange={e => muda({ agrupar: e.target.checked })}
              className="accent-[#0CC0BE] w-4 h-4"
            />
            Agrupar parecidos
          </label>
        </div>
      </div>

      <p className="text-tinta/40 text-xs">
        {filtrados.length} {filtrados.length === 1 ? 'achadinho' : 'achadinhos'}
        {temFiltro(f) && ' com esses filtros'}
        {f.agrupar && agrupados > 0 && ` · ${agrupados} ${agrupados === 1 ? 'anúncio parecido agrupado' : 'anúncios parecidos agrupados'}`}
      </p>

      {filtrados.length === 0 ? (
        <div className="py-12 text-center flex flex-col items-center gap-2">
          <p className="text-tinta/50 text-sm">Nenhum achadinho com esses filtros.</p>
          <button onClick={() => { setF(FILTROS_PADRAO); setVisiveis(PAGINA) }} className="text-xs text-aqua hover:underline font-medium">
            Limpar filtros
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
            {mostrados.flatMap(g => {
              const { similares, ...principal } = g
              const aberto = abertos.has(g.item_id)
              return [
                <div key={g.item_id}>
                  <AchadinhoCardView
                    it={principal}
                    origem="lista"
                    parecidos={similares.length > 0 ? { n: similares.length, aberto, onToggle: () => alterna(g.item_id) } : undefined}
                  />
                </div>,
                ...(aberto
                  ? similares.map(s => (
                      <div key={s.item_id}>
                        <AchadinhoCardView it={s} origem="lista" rotulo="parecido" />
                      </div>
                    ))
                  : []),
              ]
            })}
          </div>
          {filtrados.length > mostrados.length && (
            <button
              onClick={() => setVisiveis(v => v + PAGINA)}
              className="self-center text-sm font-semibold text-aqua border border-aqua/40 rounded-full px-6 py-2.5 hover:bg-aqua/5 active:scale-[0.98] transition-all"
            >
              Mostrar mais ({filtrados.length - mostrados.length})
            </button>
          )}
        </>
      )}
    </div>
  )
}
