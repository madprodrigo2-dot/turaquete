'use client'

import { useState } from 'react'
import { isLinkOficialMl, validarLinkOficial, normalizarUrlProdutoMl } from '@/lib/ml-afiliado'

interface Props {
  id: number
  name: string
  brandName: string
  price: number | null
  publicada: boolean
  isActive: boolean | null
  affiliateUrl: string | null
  mlUrl: string | null
  sourceUrl: string | null
  priceUpdatedAt: string | null
  fallbackUrl: string | null
  modelYear: number | null
  searchFallbackActive?: boolean
}

export default function AfiliadoRow({ id, name, brandName, price, publicada, isActive, affiliateUrl, mlUrl, sourceUrl, priceUpdatedAt, fallbackUrl, modelYear, searchFallbackActive = false }: Props) {
  const [url, setUrl] = useState(affiliateUrl ?? '')
  const [prodUrl, setProdUrl] = useState(mlUrl ?? '')
  const [savedAff, setSavedAff] = useState(affiliateUrl ?? '')
  const [savedProd, setSavedProd] = useState(mlUrl ?? '')
  const [status, setStatus] = useState<null | 'saving' | 'ok' | string>(null)
  const [hasAffiliate, setHasAffiliate] = useState(!!affiliateUrl)
  const [oficial, setOficial] = useState(isLinkOficialMl(affiliateUrl))

  const dirtyAff  = url.trim() !== savedAff
  const dirtyProd = prodUrl.trim() !== savedProd
  const dirty = dirtyAff || dirtyProd
  // Aviso ao digitar: link que não é do Gerador oficial (ex.: URL com ?matt_word=...) não pode ser salvo.
  const avisoLink = dirtyAff && url.trim() && !isLinkOficialMl(url.trim()) ? validarLinkOficial(url.trim()) : null
  const isInativo = isActive === false && hasAffiliate

  async function save() {
    const trimmed = url.trim()
    const erroLink = dirtyAff ? validarLinkOficial(trimmed) : null
    if (erroLink) { setStatus(erroLink); return }
    const prod = normalizarUrlProdutoMl(prodUrl)
    if (dirtyProd && !prod.ok) { setStatus(prod.erro); return }
    const payload: Record<string, unknown> = { id }
    if (dirtyAff) payload.affiliate_url = trimmed || null
    if (dirtyProd && prod.ok) payload.ml_url = prod.url
    setStatus('saving')
    try {
      const res = await fetch('/api/admin/afiliado', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await res.json() as { error?: string }
      if (!res.ok) {
        setStatus(data.error ?? 'Erro ao salvar')
      } else {
        if (dirtyAff) { setHasAffiliate(!!trimmed); setOficial(isLinkOficialMl(trimmed)); setSavedAff(trimmed) }
        if (dirtyProd && prod.ok) { setSavedProd(prod.url ?? ''); setProdUrl(prod.url ?? '') }
        setStatus('ok')
        setTimeout(() => setStatus(null), 3000)
      }
    } catch {
      setStatus('Erro de rede')
    }
  }

  const isFallback = !hasAffiliate && searchFallbackActive
  const tipoPill = isInativo
    ? <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-50 text-amber-700">🔍 busca ML</span>
    : !hasAffiliate
      ? isFallback
        ? <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-blue-50 text-blue-600">🔍 busca ML</span>
        : sourceUrl
          ? <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-gray-100 text-gray-500">🔗 oficial</span>
          : <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-red-50 text-red-500">⚠ sem link</span>
      : !oficial
        ? <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-orange-50 text-orange-600" title="Sem link do Gerador oficial do ML: o botão leva ao anúncio limpo, sem tag (sem comissão). Gere o link no Gerador para voltar a ganhar.">⚠ sem link oficial (fallback sem tag)</span>
        : <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-teal-50 text-teal-700">✓ link oficial</span>

  return (
    <tr className={`border-t border-gray-100 ${isInativo ? 'bg-red-50/60 hover:bg-red-50' : 'hover:bg-gray-50/60'}`}>
      <td className="px-4 py-2.5">
        <div className="font-medium text-gray-800 text-sm leading-tight">{name}</div>
        <div className="text-[11px] text-gray-400 mt-0.5">{brandName}</div>
      </td>
      <td className="px-4 py-2.5 whitespace-nowrap">
        <span className="text-xs tabular-nums text-gray-500">{modelYear ?? '—'}</span>
      </td>
      <td className="px-4 py-2.5 text-sm text-gray-600 tabular-nums whitespace-nowrap">
        {price != null ? `R$ ${price.toLocaleString('pt-BR')}` : '—'}
        {affiliateUrl && isActive !== false && !priceUpdatedAt && (
          <div className="text-[10px] text-orange-500 font-medium mt-0.5">⏰ sem sync</div>
        )}
      </td>
      <td className="px-4 py-2.5">
        <div className="flex flex-col gap-1">
          <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full w-fit ${
            publicada ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-400'
          }`}>
            {publicada ? 'publicada' : 'rascunho'}
          </span>
          {isInativo && (
            <span className="text-[11px] font-medium px-2 py-0.5 rounded-full w-fit bg-red-100 text-red-600">
              indisponível
            </span>
          )}
        </div>
      </td>
      <td className="px-4 py-2.5 whitespace-nowrap">
        {tipoPill}
      </td>
      <td className="px-4 py-2.5 w-full">
        <div className="flex items-center gap-2">
          <input
            type="url"
            value={url}
            onChange={e => { setUrl(e.target.value); setStatus(null) }}
            onKeyDown={e => { if (e.key === 'Enter' && dirty) save() }}
            placeholder="Link do Gerador oficial: https://mercadolivre.com/sec/... ou https://meli.la/..."
            className={`flex-1 min-w-0 text-[11px] border rounded-lg px-2.5 py-1.5 font-mono focus:outline-none focus:ring-2 focus:ring-teal-400 focus:border-transparent ${
              isInativo ? 'border-red-200 bg-red-50' : 'border-gray-200'
            }`}
          />
          <button
            onClick={save}
            disabled={status === 'saving' || !dirty}
            className={`text-xs px-3 py-1.5 rounded-lg font-medium transition-colors shrink-0 border ${
              status === 'saving'
                ? 'bg-gray-100 text-gray-400 border-gray-200 cursor-wait'
                : dirty
                  ? 'bg-teal-600 text-white border-teal-600 hover:bg-teal-700 active:bg-teal-800'
                  : 'bg-gray-50 text-gray-400 border-gray-200 cursor-default'
            }`}
          >
            {status === 'saving' ? '...' : 'Salvar'}
          </button>
        </div>
        <input
          type="url"
          value={prodUrl}
          onChange={e => { setProdUrl(e.target.value); setStatus(null) }}
          onKeyDown={e => { if (e.key === 'Enter' && dirty) save() }}
          placeholder="URL do produto no ML (para o sync de preço): https://www.mercadolivre.com.br/.../p/MLB..."
          title="URL do anúncio (matt_* são removidos ao salvar). O sync de preços usa esta URL."
          className="mt-1 w-full text-[11px] border border-gray-200 rounded-lg px-2.5 py-1.5 font-mono text-gray-500 focus:outline-none focus:ring-2 focus:ring-teal-400 focus:border-transparent"
        />
        {isInativo && fallbackUrl && (
          <p className="text-[10px] text-red-500 mt-1 font-medium">
            🔴 Anúncio indisponível — cliques vão para:{' '}
            <a href={fallbackUrl} target="_blank" rel="noopener noreferrer" className="underline hover:text-red-700 break-all">{fallbackUrl}</a>
          </p>
        )}
        {!isInativo && isFallback && fallbackUrl && (
          <p className="text-[10px] text-blue-500 mt-1 font-medium">
            🔍 Sem afiliado curado — cliques vão para:{' '}
            <a href={fallbackUrl} target="_blank" rel="noopener noreferrer" className="underline hover:text-blue-700 break-all">{fallbackUrl}</a>
          </p>
        )}
        {avisoLink && (
          <p className="text-[10px] text-orange-600 mt-1 font-medium">⚠ {avisoLink}</p>
        )}
        {affiliateUrl && (
          <p className="text-[10px] text-gray-400 mt-1 overflow-x-auto whitespace-nowrap font-mono" title={affiliateUrl}>
            afiliado: <a href={affiliateUrl} target="_blank" rel="noopener noreferrer" className="hover:text-teal-600 underline">{affiliateUrl}</a>
          </p>
        )}
        {sourceUrl && (
          <p className="text-[10px] text-gray-400 mt-1 overflow-x-auto whitespace-nowrap font-mono" title={sourceUrl}>
            source: <a href={sourceUrl} target="_blank" rel="noopener noreferrer" className="hover:text-teal-600 underline">{sourceUrl}</a>
          </p>
        )}
        {status === 'ok' && (
          <p className="text-[11px] text-green-600 mt-1">✓ Salvo</p>
        )}
        {status && status !== 'ok' && status !== 'saving' && (
          <p className="text-[11px] text-red-500 mt-1">{status}</p>
        )}
      </td>
    </tr>
  )
}
