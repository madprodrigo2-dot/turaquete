'use client'

import { useEffect, useState, type ReactNode } from 'react'

export interface TabItem {
  key: string
  label: string
  badge?: number | null   // contador de itens que pedem ação (bolinha vermelha com número)
  content: ReactNode
}

// Todos os painéis são renderizados no servidor; a aba só alterna a visibilidade (sem refetch).
// Variante "main": abas grandes que separam as duas zonas da página. Variante "inline": abas pequenas dentro de um card.
export function Tabs({ tabs, variant = 'inline', hashKey }: { tabs: TabItem[]; variant?: 'main' | 'inline'; hashKey?: string }) {
  const [active, setActive] = useState(tabs[0].key)

  // Com hashKey, a aba ativa vive no #hash da URL (ex.: /admin/analise#operacao): dá para linkar e sobrevive a reload.
  useEffect(() => {
    if (!hashKey) return
    const fromHash = window.location.hash.replace('#', '')
    if (tabs.some(t => t.key === fromHash)) setActive(fromHash)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hashKey])

  function select(key: string) {
    setActive(key)
    if (hashKey) window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#${key}`)
  }

  const main = variant === 'main'
  return (
    <div className={main ? 'flex flex-col gap-6' : 'flex flex-col gap-3'}>
      <div
        role="tablist"
        className={main
          ? 'flex gap-1 border-b-2 border-gray-200'
          : 'flex gap-1 border-b border-gray-100 px-3 pt-2 overflow-x-auto'}
      >
        {tabs.map(t => {
          const on = t.key === active
          return (
            <button
              key={t.key}
              role="tab"
              aria-selected={on}
              onClick={() => select(t.key)}
              className={main
                ? `px-5 py-2.5 text-sm font-semibold -mb-[2px] border-b-2 transition-colors flex items-center gap-2 ${on ? 'border-teal-600 text-teal-700' : 'border-transparent text-gray-400 hover:text-gray-600'}`
                : `px-3 py-1.5 text-xs font-medium -mb-px border-b-2 transition-colors whitespace-nowrap ${on ? 'border-teal-600 text-teal-700' : 'border-transparent text-gray-400 hover:text-gray-600'}`}
            >
              {t.label}
              {t.badge != null && t.badge > 0 && (
                <span className="text-[10px] font-bold bg-red-500 text-white rounded-full min-w-[18px] h-[18px] px-1 inline-flex items-center justify-center">{t.badge}</span>
              )}
            </button>
          )
        })}
      </div>
      {tabs.map(t => (
        <div key={t.key} role="tabpanel" hidden={t.key !== active} className={main ? 'flex flex-col gap-8' : ''}>
          {t.content}
        </div>
      ))}
    </div>
  )
}
