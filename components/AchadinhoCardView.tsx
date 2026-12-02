'use client'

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

// Cartão de um achadinho (usado no carrossel da home e na grade de /achadinhos).
// Copy honesta: "preço no Mercado Livre" + preço de referência que o PRÓPRIO anúncio informa; nunca "promoção real".
export default function AchadinhoCardView({
  it, origem, parecidos, rotulo,
}: {
  it: AchadinhoCard
  origem: 'home' | 'lista'
  // Só na lista: este cartão representa um grupo de N anúncios muito parecidos; o botão mostra/oculta os outros.
  parecidos?: { n: number; aberto: boolean; onToggle: () => void }
  // Selo no canto da foto (ex.: "parecido" nos cartões que aparecem ao desdobrar um grupo).
  rotulo?: string
}) {
  const href = `${it.href}?o=${origem}`   // o clique passa por /ir/achadinho/[item_id] (tabela e aviso próprios)
  const clique = () => sendGAEvent('event', 'clique_achadinho', { item: it.item_id, categoria: it.categoria, origem })
  return (
    <div className="bg-white rounded-2xl overflow-hidden border border-aqua/20 shadow-arena flex flex-col h-full">
      <a href={href} target="_blank" rel="noopener noreferrer sponsored" onClick={clique}
        className="block aspect-square bg-white p-3 lg:p-5 relative">
        {it.image_url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={it.image_url} alt={it.name} loading="lazy" className="w-full h-full object-contain" />
        )}
        <span className="absolute top-2.5 left-2.5 lg:top-3 lg:left-3 text-[10px] lg:text-[11px] font-semibold px-2 py-0.5 rounded-full bg-aqua/[0.08] text-aqua border border-aqua/20 leading-none">
          {CATEGORIA_LABEL[it.categoria]}
        </span>
        {rotulo && (
          <span className="absolute top-2.5 right-2.5 lg:top-3 lg:right-3 text-[10px] lg:text-[11px] font-semibold px-2 py-0.5 rounded-full bg-tinta/[0.06] text-tinta/60 leading-none">
            {rotulo}
          </span>
        )}
      </a>
      <div className="p-4 lg:p-5 flex flex-col gap-2 flex-1">
        <a href={href} target="_blank" rel="noopener noreferrer sponsored" className="font-heading text-tinta text-xs lg:text-sm font-semibold leading-snug line-clamp-2 min-h-[2rem] lg:min-h-[2.5rem] hover:text-aqua transition-colors">
          {it.name}
        </a>
        <div className="mt-auto flex flex-col gap-1">
          <p className="font-heading text-coral font-bold text-xl lg:text-2xl leading-none">{brl(it.price)}</p>
          <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 lg:gap-x-2 text-xs lg:text-sm text-tinta/50">
            <s>{brl(it.regular_price)}</s>
            <span className="text-[10px] lg:text-[11px] font-semibold px-1.5 py-0.5 rounded-full bg-coral/10 text-coral leading-none whitespace-nowrap" title="Calculado a partir do preço de referência que o próprio anúncio informa">
              −{it.discount_pct}% vs. ref.
            </span>
          </p>
          <p className="text-[10px] lg:text-[11px] text-tinta/45 leading-snug">
            preço no Mercado Livre{dia(it.last_seen_at) ? `, visto em ${dia(it.last_seen_at)}` : ''}
          </p>
        </div>
        {parecidos && (
          <button
            type="button"
            onClick={parecidos.onToggle}
            aria-expanded={parecidos.aberto}
            className="self-start text-[11px] lg:text-xs font-semibold text-aqua hover:underline underline-offset-2"
          >
            {parecidos.aberto ? 'Ocultar parecidos' : `+${parecidos.n} ${parecidos.n === 1 ? 'parecido' : 'parecidos'}`}
          </button>
        )}
        <a href={href} target="_blank" rel="noopener noreferrer sponsored" onClick={clique}
          className="w-full text-center border border-coral/50 text-coral text-xs lg:text-sm font-semibold py-2 lg:py-2.5 rounded-xl hover:bg-coral/5 active:bg-coral/10 active:scale-[0.98] transition-all leading-tight">
          {/* na grade de 2 colunas do mobile (cartão de ~160px) o texto longo quebrava a seta numa 2ª linha */}
          {origem === 'lista' ? (
            <>
              <span className="sm:hidden">Ver anúncio →</span>
              <span className="hidden sm:inline">Ver no Mercado Livre →</span>
            </>
          ) : (
            'Ver no Mercado Livre →'
          )}
        </a>
      </div>
    </div>
  )
}
