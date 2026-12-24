'use client'

import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { sendGAEvent } from '@next/third-parties/google'
import type { AchadinhoCard } from '@/lib/achadinhos-home'
import type { AchadinhoCategoria } from '@/lib/achadinhos'
import type { ParamsLike } from '@/lib/urlFilters'
import { replaceUrlParams } from '@/lib/urlFilters'
import {
  CATEGORIAS, CATEGORIA_LABEL_PLURAL, ORDENS, ORDEM_LABEL, DESCONTOS_MIN,
  lerFiltros, filtrosParaParams, aplicarFiltros, contarPorCategoria, temFiltro, FILTROS_PADRAO,
  type FiltrosAchadinhos, type Ordem,
} from '@/lib/achadinhosFiltros'
import AchadinhoCardView from './AchadinhoCardView'

const PAGINA = 24

// Filtros espelhados na URL (?cat=&ordem=&desc=), como no catálogo: "Voltar" restaura a lista e o link é compartilhável.
// useSearchParams exige Suspense; o fallback é a própria lista sem filtros (sp=null), então o HTML inicial já traz tudo.
// Anúncios muito parecidos já chegam colapsados do servidor (só o mais barato de cada grupo): ver getAchadinhosTodos.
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

  const contagem = useMemo(() => contarPorCategoria(items), [items])
  const filtrados = useMemo(() => aplicarFiltros(items, f), [items, f])
  const mostrados = filtrados.slice(0, visiveis)

  const toggle = (ativo: boolean) =>
    `inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-full border transition-colors whitespace-nowrap ${
      ativo ? 'bg-aqua/10 text-aqua border-aqua/40' : 'bg-white text-tinta/70 border-tinta/15 hover:border-aqua/50'
    }`
  const selectCls = 'w-full min-w-0 text-xs md:text-sm border border-tinta/15 rounded-xl px-2.5 py-1.5 bg-white text-tinta focus:outline-none focus:ring-1 focus:ring-aqua'

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-2 md:flex md:gap-3 md:items-center">
          <div className="col-span-2 flex items-center gap-1.5 md:gap-2 min-w-0 md:flex-initial">
            <label className="hidden md:inline text-xs text-tinta/80 shrink-0" htmlFor="ach-cat">Categoria</label>
            <select id="ach-cat" value={f.categoria ?? ''} onChange={e => muda({ categoria: (e.target.value || null) as AchadinhoCategoria | null })} className={selectCls} aria-label="Categoria">
              <option value="">Todas ({items.length})</option>
              {CATEGORIAS.filter(c => contagem[c] > 0).map(c => <option key={c} value={c}>{CATEGORIA_LABEL_PLURAL[c]} ({contagem[c]})</option>)}
            </select>
          </div>
          <div className="flex items-center gap-1.5 md:gap-2 min-w-0 flex-1 md:flex-initial">
            <label className="hidden md:inline text-xs text-tinta/80 shrink-0" htmlFor="ach-ordem">Ordenar</label>
            <select id="ach-ordem" value={f.ordem} onChange={e => muda({ ordem: e.target.value as Ordem })} className={selectCls}>
              {ORDENS.map(o => <option key={o} value={o}>{ORDEM_LABEL[o]}</option>)}
            </select>
          </div>
          <div className="flex items-center gap-1.5 md:gap-2 min-w-0 flex-1 md:flex-initial">
            <label className="hidden md:inline text-xs text-tinta/80 shrink-0" htmlFor="ach-desc">Desconto</label>
            <select id="ach-desc" value={f.descontoMin} onChange={e => muda({ descontoMin: Number(e.target.value) })} className={selectCls}>
              <option value={0}>30% ou mais</option>
              {DESCONTOS_MIN.filter(d => d > 30).map(d => <option key={d} value={d}>{d}% ou mais</option>)}
            </select>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {([['lojaOficial', 'Loja oficial'], ['freteGratis', 'Frete grátis'], ['full', 'Envio Full']] as const).map(([k, rotulo]) => (
            <button key={k} type="button" role="switch" aria-checked={f[k]} onClick={() => muda({ [k]: !f[k] })} className={toggle(f[k])}>
              {rotulo}
            </button>
          ))}
        </div>
      </div>

      <p className="text-tinta/80 text-xs">
        {filtrados.length} {filtrados.length === 1 ? 'achadinho' : 'achadinhos'}
        {temFiltro(f) && ' com esses filtros'}
      </p>

      {filtrados.length === 0 ? (
        <div className="py-12 text-center flex flex-col items-center gap-2">
          <p className="text-tinta/80 text-sm">Nenhum achadinho com esses filtros.</p>
          <button onClick={() => { setF(FILTROS_PADRAO); setVisiveis(PAGINA) }} className="text-xs text-tinta hover:underline font-medium">
            Limpar filtros
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
            {mostrados.map(it => (
              <AchadinhoCardView key={it.item_id} it={it} origem="lista" />
            ))}
          </div>
          {filtrados.length > mostrados.length && (
            <button
              onClick={() => setVisiveis(v => v + PAGINA)}
              className="self-center text-sm font-semibold text-tinta border border-aqua/40 rounded-full px-6 py-2.5 hover:bg-aqua/5 active:scale-[0.98] transition-all"
            >
              Mostrar mais ({filtrados.length - mostrados.length})
            </button>
          )}
        </>
      )}
    </div>
  )
}
