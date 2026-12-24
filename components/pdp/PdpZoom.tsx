'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

interface Props {
  src: string
  alt: string
  nome: string
}

// Abaixo disso a foto ampliada sairia borrada: sem lupa e sem clique (hoje todas as fotos do catálogo passam).
const MIN_PX = 800
// Ampliação máxima: até 1,5 px de tela (CSS) por px da foto, para não passar da nitidez que ela tem.
const ESTICAR = 1.5
const ARRASTE_PX = 8
// As fotos padronizadas (800x1020) trazem ~25% de margem branca: na ficha a foto é aproximada para o quadro poder ser
// menor sem encolher a raquete. Fotos em outro formato ou que já ocupam toda a largura ficam como estão.
const PROPORCAO = 800 / 1020
const SEM_MARGEM = /\/total-(evolution-18k-violeta|pro-sunset-12k)\.webp/

type Ponto = { x: number; y: number }
type Vista = { s: number; x: number; y: number }
const INICIAL: Vista = { s: 1, x: 0, y: 0 }

// Foto da ficha com ampliação: toque/clique abre a foto grande sobre fundo escuro. Lá dentro, toque/clique ou
// pinça amplia, arrastar move; fecha no ×, fora da foto, com Esc ou com o "voltar" do Android (<dialog> nativo).
export default function PdpZoom({ src, alt, nome }: Props) {
  const miniatura = useRef<HTMLImageElement>(null)
  const dlg = useRef<HTMLDialogElement>(null)
  const palco = useRef<HTMLDivElement>(null)
  const foto = useRef<HTMLImageElement>(null)
  const dedos = useRef(new Map<number, Ponto>())
  const inicio = useRef<Ponto | null>(null)
  const moveu = useRef(false)
  const tratado = useRef(false) // este toque já ampliou/reduziu a foto
  const vistaRef = useRef<Vista>(INICIAL)

  const [podeAmpliar, setPodeAmpliar] = useState(false)
  const [temMargem, setTemMargem] = useState(!SEM_MARGEM.test(src))
  const [aberta, setAberta] = useState(false)
  const [vista, setVista] = useState<Vista>(INICIAL)
  const [gesto, setGesto] = useState(false)

  const conferir = useCallback((img: HTMLImageElement) => {
    setPodeAmpliar(img.naturalWidth >= MIN_PX && img.naturalHeight >= MIN_PX)
    setTemMargem(!SEM_MARGEM.test(src) && Math.abs(img.naturalWidth / img.naturalHeight - PROPORCAO) < 0.02)
  }, [src])

  // Foto que carregou antes da hidratação não dispara onLoad.
  useEffect(() => {
    const img = miniatura.current
    if (img?.complete && img.naturalWidth) conferir(img)
  }, [conferir])

  useEffect(() => {
    if (!aberta) return
    const antes = document.documentElement.style.overflow
    document.documentElement.style.overflow = 'hidden'
    return () => { document.documentElement.style.overflow = antes }
  }, [aberta])

  const aplicar = (v: Vista) => {
    const img = foto.current, p = palco.current
    if (!img || !p) return
    const max = Math.max(1.5, (img.naturalWidth * ESTICAR) / img.offsetWidth)
    const s = Math.min(max, Math.max(1, v.s))
    const limX = Math.max(0, (img.offsetWidth * s - p.clientWidth) / 2)
    const limY = Math.max(0, (img.offsetHeight * s - p.clientHeight) / 2)
    const nova = { s, x: Math.min(limX, Math.max(-limX, v.x)), y: Math.min(limY, Math.max(-limY, v.y)) }
    vistaRef.current = nova
    setVista(nova)
  }

  // Amplia mantendo o ponto tocado no lugar.
  const ampliarEm = (alvo: number, em: Ponto) => {
    const img = foto.current, p = palco.current
    if (!img || !p) return
    const max = Math.max(1.5, (img.naturalWidth * ESTICAR) / img.offsetWidth)
    const s = Math.min(max, Math.max(1, alvo))
    const r = p.getBoundingClientRect()
    const cx = em.x - r.left - r.width / 2, cy = em.y - r.top - r.height / 2
    const v = vistaRef.current
    aplicar({ s, x: cx - ((cx - v.x) * s) / v.s, y: cy - ((cy - v.y) * s) / v.s })
  }

  const abrir = () => {
    vistaRef.current = INICIAL
    setVista(INICIAL)
    setAberta(true)
    dlg.current?.showModal()
  }
  const fechar = () => dlg.current?.close()

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.isPrimary) dedos.current.clear() // novo gesto: descarta dedo cujo pointerup se perdeu
    if (dedos.current.size === 0) { moveu.current = false; tratado.current = false; inicio.current = { x: e.clientX, y: e.clientY } }
    else moveu.current = true
    dedos.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const antes = dedos.current.get(e.pointerId)
    if (!antes) return
    const agora = { x: e.clientX, y: e.clientY }
    if (dedos.current.size === 2) {
      const outro = [...dedos.current].find(([id]) => id !== e.pointerId)![1]
      const dist = (a: Ponto) => Math.max(1, Math.hypot(a.x - outro.x, a.y - outro.y))
      setGesto(true)
      ampliarEm((vistaRef.current.s * dist(agora)) / dist(antes), { x: (agora.x + outro.x) / 2, y: (agora.y + outro.y) / 2 })
    } else {
      const i = inicio.current
      if (!moveu.current && i && Math.hypot(agora.x - i.x, agora.y - i.y) < ARRASTE_PX) return
      moveu.current = true
      setGesto(true)
      const v = vistaRef.current
      aplicar({ s: v.s, x: v.x + agora.x - antes.x, y: v.y + agora.y - antes.y })
    }
    dedos.current.set(e.pointerId, agora)
  }

  const dentroDaFoto = (e: { clientX: number; clientY: number }) => {
    const r = foto.current?.getBoundingClientRect()
    return !!r && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom
  }

  const soltar = (e: React.PointerEvent<HTMLDivElement>) => {
    dedos.current.delete(e.pointerId)
    if (dedos.current.size > 0) return
    setGesto(false)
    // Ampliar no pointerup: depois de um arrasto rápido o navegador engole o click do toque seguinte.
    if (e.type !== 'pointerup' || e.button !== 0 || moveu.current || !dentroDaFoto(e)) return
    tratado.current = true
    if (vistaRef.current.s > 1.05) aplicar(INICIAL)
    else ampliarEm(Infinity, { x: e.clientX, y: e.clientY })
  }

  // Fechar só no click: no pointerup, o click seguinte cairia no botão que está por baixo.
  const onClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!moveu.current && !tratado.current && !dentroDaFoto(e)) fechar()
  }

  const ampliada = vista.s > 1.05

  return (
    <>
      <div className="relative h-64 lg:h-auto lg:aspect-[4/5] overflow-hidden">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          ref={miniatura}
          src={src}
          alt={alt}
          loading="eager"
          onLoad={e => conferir(e.currentTarget)}
          className={`w-full h-full object-contain transition-transform duration-300 ${temMargem ? 'scale-[1.18] lg:group-hover:scale-[1.23]' : ''}`}
        />
        {podeAmpliar && (
          <button
            type="button"
            onClick={abrir}
            aria-haspopup="dialog"
            aria-label={`Ampliar foto: ${nome}`}
            className="absolute inset-0 w-full cursor-zoom-in rounded-lg focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-tinta"
          >
            <span className="absolute bottom-2.5 right-2.5 flex h-9 w-9 items-center justify-center rounded-full bg-white/90 border border-tinta/15 text-tinta shadow-sm" aria-hidden="true">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5L21 21M10.5 7.8v5.4M7.8 10.5h5.4" />
              </svg>
            </span>
          </button>
        )}
      </div>

      <dialog
        ref={dlg}
        aria-label={`Foto ampliada: ${nome}`}
        onClose={() => { dedos.current.clear(); setGesto(false); setAberta(false) }}
        className="m-0 p-0 w-screen h-dvh max-w-none max-h-none bg-transparent overflow-hidden backdrop:bg-[#071F23]/90"
      >
        {aberta && (
          <>
            <div
              ref={palco}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={soltar}
              onPointerCancel={soltar}
              onClick={onClick}
              className={`absolute inset-0 flex items-center justify-center touch-none select-none ${ampliada ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in'}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                ref={foto}
                src={src}
                alt={alt}
                draggable={false}
                style={{ transform: `translate(${vista.x}px, ${vista.y}px) scale(${vista.s})` }}
                className={`block max-w-[94vw] max-h-[86dvh] lg:max-h-[94dvh] w-auto h-auto rounded-2xl bg-white will-change-transform ${gesto ? '' : 'transition-transform duration-200 motion-reduce:transition-none'}`}
              />
            </div>
            <button
              type="button"
              onClick={fechar}
              aria-label="Fechar foto"
              className="absolute top-3 right-3 flex h-11 w-11 items-center justify-center rounded-full bg-white text-tinta shadow-md"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                <path d="M5 5l14 14M19 5L5 19" />
              </svg>
            </button>
          </>
        )}
      </dialog>
    </>
  )
}
