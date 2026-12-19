'use client'

import { useRef, type ReactNode } from 'react'
import Link from 'next/link'
import { sendGAEvent } from '@next/third-parties/google'
import type { AchadinhoCard } from '@/lib/achadinhos-home'
import BuyLink from './BuyLink'

const CATEGORIA_LABEL: Record<AchadinhoCard['categoria'], string> = {
  raquete: 'Raquete', overgrip: 'Overgrip', bola: 'Bolas', raqueteira: 'Raqueteira',
}

const brl = (n: number) => 'R$ ' + n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const dia = (iso: string) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' })
}

const nota = (n: number) => n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const dataBR = (iso: string | null) => {
  const m = (iso ?? '').match(/^(\d{4})-(\d{2})-(\d{2})/)
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ''
}

// Estrelas (5) com preenchimento proporcional à nota. Decorativas: a nota vai por extenso ao lado / no aria-label.
function Estrelas({ valor, className = '' }: { valor: number; className?: string }) {
  const pct = Math.max(0, Math.min(100, (valor / 5) * 100))
  return (
    <span className={`relative inline-block leading-none tracking-[0.05em] ${className}`} aria-hidden="true">
      <span className="text-tinta/15">★★★★★</span>
      <span className="absolute inset-0 overflow-hidden text-coral whitespace-nowrap" style={{ width: `${pct}%` }}>★★★★★</span>
    </span>
  )
}

// Opiniões de compradores (achadinho_reviews). Copy: sempre "no Mercado Livre" junto da nota; não editamos nem escolhemos pela nota.
// `children` (o bloco de preço) vai logo abaixo da linha da nota e ANTES da citação/botão: assim o cartão sem
// citação não fica com um buraco entre a nota e o preço quando o carrossel iguala as alturas (h-full).
function Opinioes({ it, origem, children }: { it: AchadinhoCard; origem: 'home' | 'lista'; children: ReactNode }) {
  const dlg = useRef<HTMLDialogElement>(null)
  const tituloId = `opinioes-${it.item_id}`
  if (it.rating == null) {
    return (
      <>
        <p className="text-[10px] lg:text-[11px] text-tinta/35 leading-snug">Ainda sem opiniões no Mercado Livre</p>
        {children}
      </>
    )
  }
  const qtd = it.n_reviews > 0 ? `${it.n_reviews}${it.has_more ? '+' : ''} ${it.n_reviews === 1 && !it.has_more ? 'opinião' : 'opiniões'} no Mercado Livre` : 'no Mercado Livre'
  // home: sem citação. O carrossel iguala as alturas e só alguns cartões tinham citação: sobrava um vão acima do botão nos outros.
  // No máximo uma citação, só na lista e só de opinião positiva num item bem avaliado (citação negativa num cartão de vitrine confunde).
  const destaque = origem === 'lista' && it.rating >= 4 ? it.reviews.find(r => r.comment && r.rating >= 4)?.comment : undefined
  const abrir = () => {
    sendGAEvent('event', 'ver_opinioes_achadinho', { item: it.item_id, categoria: it.categoria, origem })
    dlg.current?.showModal()
  }
  return (
    <>
      <p className="flex flex-wrap items-center gap-x-1 text-[10px] lg:text-[11px] text-tinta/60 leading-snug">
        <Estrelas valor={it.rating} className="text-[11px] lg:text-xs" />
        <span className="sr-only">Nota</span>
        <span className="font-semibold text-tinta/80">{nota(it.rating)}</span>
        <span className="sr-only">de 5</span>
        {/* no cartão estreito (grade de 2 colunas do mobile) a quantidade quebra para a linha de baixo: sem o "·" solto no início.
            Com opiniões, a própria quantidade abre o modal (sem linha extra de botão: menos sobra nos cartões vizinhos do carrossel). */}
        <span><span className="hidden sm:inline">· </span>{it.reviews.length > 0 ? (
          <button type="button" onClick={abrir} aria-haspopup="dialog"
            className="font-semibold text-aqua underline decoration-aqua/40 underline-offset-2 hover:decoration-aqua text-left">
            {qtd}
          </button>
        ) : qtd}</span>
      </p>
      {children}
      {destaque && (
        <p className="text-[10px] lg:text-[11px] text-tinta/70 italic leading-snug bg-aqua-light border border-aqua/15 rounded-lg px-2 py-1.5">
          {/* o clamp fica no span interno: no <p> com padding a 3ª linha aparecia cortada no padding */}
          <span className="line-clamp-2">“{destaque}”</span>
        </p>
      )}
      {it.reviews.length > 0 && (
        <>
          <dialog ref={dlg} aria-labelledby={tituloId}
            onClick={e => { if (e.target === e.currentTarget) dlg.current?.close() }}
            className="m-auto w-[min(92vw,28rem)] max-h-[85vh] rounded-2xl p-0 bg-white text-tinta shadow-xl backdrop:bg-tinta/40">
            <div className="flex flex-col max-h-[85vh]">
              <div className="flex items-start justify-between gap-3 px-5 pt-4 pb-3 border-b border-tinta/10">
                <div className="min-w-0">
                  <h2 id={tituloId} className="font-heading font-bold text-base leading-snug">Opiniões no Mercado Livre</h2>
                  <p className="text-xs text-tinta/50 line-clamp-1">{it.name}</p>
                </div>
                <button type="button" onClick={() => dlg.current?.close()} aria-label="Fechar"
                  className="shrink-0 w-8 h-8 -mr-1 rounded-full text-tinta/50 hover:bg-tinta/5 hover:text-tinta text-lg leading-none">×</button>
              </div>
              <ul className="overflow-y-auto px-5 py-3 flex flex-col divide-y divide-tinta/10">
                {it.reviews.map((r, i) => (
                  <li key={i} className="py-3 flex gap-3">
                    <div className="min-w-0 flex-1 flex flex-col gap-1">
                      <p className="flex flex-wrap items-center gap-x-2 text-xs text-tinta/50">
                        <Estrelas valor={r.rating} className="text-sm" />
                        <span className="sr-only">Nota {r.rating} de 5.</span>
                        {r.date && <span>{dataBR(r.date)}</span>}
                        {r.helpful > 0 && <span>· {r.helpful} achou útil</span>}
                      </p>
                      {r.comment && <p className="text-sm text-tinta/80 leading-relaxed break-words">{r.comment}</p>}
                    </div>
                    {r.photo && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={r.photo} alt="Foto do comprador" loading="lazy" width={60} height={60} className="shrink-0 w-[60px] h-[60px] rounded-lg object-cover bg-tinta/5" />
                    )}
                  </li>
                ))}
              </ul>
              <p className="px-5 py-3 border-t border-tinta/10 text-[11px] text-tinta/45 leading-snug">
                Opiniões de compradores deste anúncio no Mercado Livre. O Turaquete não edita nem escolhe pela nota.
              </p>
            </div>
          </dialog>
        </>
      )}
    </>
  )
}

// Cartão de um achadinho (usado no carrossel da home e na grade de /achadinhos).
// Copy honesta: "preço no Mercado Livre" + preço de referência que o PRÓPRIO anúncio informa; nunca "promoção real".
export default function AchadinhoCardView({ it, origem }: { it: AchadinhoCard; origem: 'home' | 'lista' }) {
  // Direto ao anúncio (BuyLink): HTML com o anúncio limpo; link oficial do Gerador só com interação humana. Clique registrado
  // por beacon em /api/click (tabela achadinho_clicks e aviso próprios).
  const beacon = { kind: 'achadinho' as const, item_id: it.item_id, o: origem }
  const afiliado = it.humano !== it.limpo
  const clique = () => sendGAEvent('event', 'clique_achadinho', { item: it.item_id, categoria: it.categoria, origem })
  const fichaClique = () => sendGAEvent('event', 'achadinho_ver_ficha', { item: it.item_id, ficha: it.ficha_slug, origem })
  // `relative` é obrigatório: os `sr-only` (position:absolute) do cartão precisam de um ancestral posicionado DENTRO do
  // trilho com overflow-x do carrossel. Sem isso eles se ancoravam no wrapper `relative` de fora do trilho, escapavam do
  // recorte e alargavam a página no mobile (~4000px de largura, faixa branca à direita). v0.4.447
  return (
    <div className="relative bg-white rounded-2xl overflow-hidden border border-aqua/20 shadow-arena flex flex-col h-full">
      <BuyLink limpo={it.limpo} humano={it.humano} beacon={beacon} afiliado={afiliado} onClick={clique}
        className="block aspect-square bg-white p-3 lg:p-5 relative">
        {it.image_url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={it.image_url} alt={it.name} loading="lazy" className="w-full h-full object-contain" />
        )}
        <span className="absolute top-2.5 left-2.5 lg:top-3 lg:left-3 text-[10px] lg:text-[11px] font-semibold px-2 py-0.5 rounded-full bg-aqua/[0.08] text-aqua border border-aqua/20 leading-none">
          {CATEGORIA_LABEL[it.categoria]}
        </span>
      </BuyLink>
      <div className="p-4 lg:p-5 flex flex-col gap-2 flex-1">
        {/* raquete com ficha no Turaquete: o título leva à nossa análise (a foto e o botão seguem indo ao anúncio) */}
        {it.ficha_slug ? (
          <Link href={`/raquetes/${it.ficha_slug}`} onClick={fichaClique}
            className="font-heading text-tinta text-xs lg:text-sm font-semibold leading-snug line-clamp-2 min-h-[2rem] lg:min-h-[2.5rem] hover:text-aqua transition-colors">
            {it.titulo_curto || it.name}
          </Link>
        ) : (
          <BuyLink limpo={it.limpo} humano={it.humano} beacon={beacon} afiliado={afiliado} onClick={clique} className="font-heading text-tinta text-xs lg:text-sm font-semibold leading-snug line-clamp-2 min-h-[2rem] lg:min-h-[2.5rem] hover:text-aqua transition-colors">
            {it.titulo_curto || it.name}
          </BuyLink>
        )}
        {it.blurb && (
          <p className="text-[11px] lg:text-xs text-tinta/70 leading-snug line-clamp-3">{it.blurb}</p>
        )}
        <Opinioes it={it} origem={origem}>
        <div className="flex flex-col gap-1 mt-1">
          <p className="font-heading text-coral font-bold text-xl lg:text-2xl leading-none">{brl(it.price)}</p>
          {/* preço riscado e selo só quando o desconto passou no filtro de credibilidade (vitrine) e é de 30% ou mais */}
          {it.desconto_credivel && it.discount_pct >= 30 && (
            <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 lg:gap-x-2 text-xs lg:text-sm text-tinta/50">
              <s>{brl(it.regular_price)}</s>
              <span className="text-[10px] lg:text-[11px] font-semibold px-1.5 py-0.5 rounded-full bg-coral/10 text-coral leading-none whitespace-nowrap" title="Calculado a partir do preço de referência que o próprio anúncio informa">
                −{it.discount_pct}% vs. ref.
              </span>
            </p>
          )}
          <p className="text-[9px] lg:text-[10px] text-tinta/30 leading-snug">
            preço no Mercado Livre{dia(it.last_seen_at) ? `, visto em ${dia(it.last_seen_at)}` : ''}
          </p>
        </div>
        </Opinioes>
        {/* mt-auto só no CTA: a sobra de altura (vizinhos com citação) fica logo acima do botão, não entre nota e preço */}
        <div className="mt-auto flex flex-col gap-1.5">
        {it.ficha_slug && (
          <Link href={`/raquetes/${it.ficha_slug}`} onClick={fichaClique}
            className="text-center text-[11px] lg:text-xs font-semibold text-aqua underline decoration-aqua/40 underline-offset-2 hover:decoration-aqua">
            Ver ficha na Turaquete
          </Link>
        )}
        <BuyLink limpo={it.limpo} humano={it.humano} beacon={beacon} afiliado={afiliado} onClick={clique}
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
        </BuyLink>
        {afiliado && (
          <p className="text-center text-[9px] lg:text-[10px] text-tinta/40 -mt-0.5 leading-none">Link de afiliado</p>
        )}
        </div>
      </div>
    </div>
  )
}
