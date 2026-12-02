'use client'

import { useState, useRef, useEffect, useCallback } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { CaretLeft, ArrowCounterClockwise, X } from '@phosphor-icons/react'
// WARN: always sendGAEvent('event','name',params) — object form sendGAEvent({event}) is silently discarded by GA4 (v16.2.9 pushes arguments, not named args)
import { sendGAEvent } from '@next/third-parties/google'
import LandingScreen from '@/components/LandingScreen'
import { fetchIsAdmin } from '@/lib/adminHint'
import ChatMessage from '@/components/ChatMessage'
import { Brand, RecommendedRacket, RacketWithInsights } from '@/lib/recommend'
import type { AchadinhoCard } from '@/lib/achadinhos-home'
import type { FaixaIdeal } from '@/lib/scorer'
import DebugPanel, { DebugData } from '@/components/DebugPanel'
import FeedbackWidget from '@/components/FeedbackWidget'
import { getFixedQuestionText, getChipsForField } from '@/lib/agent/confidence'

// Nível primeiro — mesmo texto/chips de confidence.ts (FIELD_DEFS), nunca duplicado
// aqui, pra não correr o risco dos dois lados divergirem.
const NIVEL_CHIPS = getChipsForField('nivel')
// Primeiro chip = iniciante, mesma ordem de FIELD_DEFS — usado pra saber quando
// disparar os eventos de step_skipped (ver handleSend).
const NIVEL_INICIANTE_CHIP = NIVEL_CHIPS[0]

const OPENING_MESSAGE =
  `Oi! Eu sou a Tury. Em menos de um minuto te digo qual raquete combina com você. ${getFixedQuestionText('nivel')}`

const CHAT_STORAGE_KEY = 'turaquete_chat_messages'
const MESSAGE_LIMIT = 25
const WARN_AT       = 20

const BUDGET_CHIPS = ['Até R$1.000', 'R$1.000 a R$2.000', 'R$2.000 a R$3.000', 'Mais de R$3.000', 'Tanto faz / me mostra opções']
const LEVEL_CHIPS  = ['Iniciante', 'Intermediário', 'Avançado']

function isGATestMode(): boolean {
  try { return document.cookie.split(';').some(c => c.trim() === 'turaquete_test_mode=1') } catch { return false }
}

function detectContextChips(text: string): string[] | null {
  const t = text.toLowerCase()
  if (t.includes('?') && (
    t.includes('orçamento') || t.includes('orcamento') || t.includes('investir') || t.includes('custo')
  )) return BUDGET_CHIPS
  if (t.includes('?') && (
    t.includes('nível') || t.includes('nivel') ||
    (t.includes('quanto tempo') && t.includes('jog'))
  )) return LEVEL_CHIPS
  return null
}

function generateId() {
  // crypto existe mas randomUUID só roda em secure context (HTTPS ou localhost) —
  // acessando por IP local sem HTTPS (ex. celular na mesma rede, 192.168.x.x) o
  // objeto existe só que sem o método, e o typeof crypto !== 'undefined' sozinho
  // não cobre esse caso. Produção sempre tem HTTPS, então randomUUID normalmente roda ali.
  return typeof crypto?.randomUUID === 'function' ? crypto.randomUUID() : Math.random().toString(36).slice(2)
}

type Message = {
  role: 'user' | 'assistant'
  content: string
  recommendations?: RecommendedRacket[]
  suggestions?: string[]
  isComparison?: boolean
  diagnostico?: FaixaIdeal
  debug?: DebugData
  isFirstRec?: boolean   // true on the first assistant message that contains recommendations
  intencao?: string      // conversation intencao, stored here for persistence
  turnosAteRec?: number  // user turn count when this first rec was shown
  marcaListPending?: boolean  // true when the last assistant message is a brand-list prompt
  confirmedProfile?: Record<string, unknown>  // model-inferred profile fields, seeded on next turn
  _isTimeout?: true  // internal flag: stripped from API payloads, triggers history rollback on retry
  _retryText?: string  // original user text to resend when retry chip is tapped
}

interface Props {
  brands: Brand[]
  featuredRackets: RacketWithInsights[]
  athleteRackets: RacketWithInsights[]
  recsCount: number
  racketCount?: number
  exampleRacket?: RacketWithInsights
  compareRacket?: RacketWithInsights
  novidades: RacketWithInsights[]
  achadinhos?: AchadinhoCard[]
}

export default function HomeClient({ brands, featuredRackets, athleteRackets, recsCount, racketCount, exampleRacket, compareRacket, novidades, achadinhos }: Props) {
  const [view, setView] = useState<'landing' | 'chat'>('landing')
  const [fading, setFading] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)

  const [messages, setMessages] = useState<Message[]>([
    { role: 'assistant', content: OPENING_MESSAGE, suggestions: NIVEL_CHIPS },
  ])
  const hasUserMessages = messages.some(m => m.role === 'user')
  const [loading, setLoading] = useState(false)
  const [isStreaming, setIsStreaming] = useState(false)
  const [sessionId, setSessionId] = useState<string>(generateId)
  const bottomRef = useRef<HTMLDivElement>(null)
  const messagesContainerRef = useRef<HTMLDivElement>(null)
  // Guard against concurrent sends (double-tap, quick-reply race)
  const sendingRef = useRef(false)
  // AbortController for the in-flight fetch — cancelled on timeout or unmount
  const abortRef = useRef<AbortController | null>(null)
  // Tracks which start chip (if any) triggered the current send
  const starterUsadoRef = useRef<string | null>(null)
  // Counts consecutive timeouts — resets on success; ≥2 breaks the retry chip loop
  const consecutiveTimeoutsRef = useRef(0)
  const origemRef = useRef<{ referrer?: string; utm_source?: string; utm_medium?: string }>({})
  const [isAdmin, setIsAdmin] = useState(false)
  const [debugMode, setDebugMode] = useState(false)
  const pendingDebugRef = useRef<DebugData | null>(null)
  const [feedbackDone, setFeedbackDone] = useState(false)
  const [showBrandPicker, setShowBrandPicker] = useState(false)
  const firstRecShownRef = useRef(false)
  const intencaoConvRef = useRef<string | undefined>(undefined)
  const turnosAteRecRef = useRef(0)
  const viewRef = useRef(view)
  const wasAnimatingRef = useRef(false)
  const waShownFiredRef = useRef(false)

  const STREAM_TIMEOUT_MS = 40_000

  // Paced text animation — buffer drains at human typing speed
  const [streamRawText, setStreamRawText] = useState('')
  const [streamIsDone, setStreamIsDone] = useState(false)
  const [isAnimating, setIsAnimating] = useState(false)

  const handleAnimationChange = useCallback((v: boolean) => {
    setIsAnimating(v)
    if (!v) setStreamRawText('')
  }, [])

  // Capture referrer + UTM on mount (only available client-side)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const ref = document.referrer
    // Explicit UTM params take priority; fall back to auto-detection via click IDs
    const src = params.get('utm_source')
      ?? (params.get('gclid') ? 'google' : null)
      ?? (params.get('fbclid') ? 'instagram' : null)
    const med = params.get('utm_medium')
      ?? (params.get('gclid') ? 'cpc' : null)
      ?? (params.get('fbclid') ? 'paid' : null)
    origemRef.current = {
      ...(ref ? { referrer: ref } : {}),
      ...(src ? { utm_source: src } : {}),
      ...(med ? { utm_medium: med } : {}),
    }
  }, [])

  // Restore conversation from sessionStorage on mount
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(CHAT_STORAGE_KEY)
      if (saved) {
        const parsed = JSON.parse(saved) as Message[]
        if (Array.isArray(parsed) && parsed.length > 1) {
          setMessages(parsed)
        }
      }
    } catch {}
  }, [])

  // Persist conversation to sessionStorage whenever messages update
  useEffect(() => {
    if (messages.length > 1) {
      try {
        sessionStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(messages))
      } catch {}
    }
  }, [messages])

  const scrollToBottom = (smooth = true) => {
    const el = messagesContainerRef.current
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'instant' })
  }

  useEffect(() => {
    if (view === 'chat' && hasUserMessages) scrollToBottom()
  }, [messages, loading, view])

  // Scroll when animation completes so newly-revealed cards/chips enter the viewport.
  // streamRawText is cleared atomically with isAnimating=false (React 18 batching),
  // so checking streamRawText would always be falsy here — use a ref for the transition.
  // rAF defers until after layout so scrollHeight (and chip heights) are fully measured.
  useEffect(() => {
    const was = wasAnimatingRef.current
    wasAnimatingRef.current = isAnimating
    if (was && !isAnimating && view === 'chat') {
      requestAnimationFrame(() => {
        bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
      })
    }
  }, [isAnimating, view])

  // Keep viewRef in sync so the popstate handler never sees a stale closure
  useEffect(() => {
    viewRef.current = view
    document.body.classList.toggle('chat-active', view === 'chat')
    return () => document.body.classList.remove('chat-active')
  }, [view])

  // Android/browser back button: if user is in chat, return to landing instead of exiting the site.
  // handleStart pushes a history entry; popstate fires when the user navigates back.
  useEffect(() => {
    const onPopState = () => {
      if (viewRef.current === 'chat') {
        setFading(true)
        setTimeout(() => {
          setView('landing')
          setFading(false)
          window.scrollTo(0, 0)
        }, 150)
      }
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  // Close confirm on outside interaction
  useEffect(() => {
    if (!confirmReset) return
    const dismiss = () => setConfirmReset(false)
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') dismiss() }, { once: true })
  }, [confirmReset])

  useEffect(() => {
    // Compartilha a mesma chamada do PresenceTracker e só consulta o servidor
    // com a cookie-pista de admin (ver lib/adminHint).
    fetchIsAdmin().then(ok => { if (ok) setIsAdmin(true) })
  }, [])

  function fireEvent(body: Record<string, unknown>) {
    const payload = JSON.stringify(body)
    // sendBeacon survives page unload (e.g. opening WhatsApp); fetch does not
    if (navigator.sendBeacon) {
      navigator.sendBeacon('/api/events', new Blob([payload], { type: 'application/json' }))
    } else {
      fetch('/api/events', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload }).catch(() => {})
    }
  }

  const resetConversation = useCallback(() => {
    if (firstRecShownRef.current) {
      fireEvent({ session_id: sessionId, event_type: 'nova_conversa_pos_rec' })
    }
    firstRecShownRef.current = false
    waShownFiredRef.current = false
    intencaoConvRef.current = undefined
    turnosAteRecRef.current = 0
    setFeedbackDone(false)
    setMessages([{ role: 'assistant', content: OPENING_MESSAGE, suggestions: NIVEL_CHIPS }])
    setSessionId(generateId())
    try { sessionStorage.removeItem(CHAT_STORAGE_KEY) } catch {}
    sendGAEvent('event', 'conversa_reiniciada')
    setConfirmReset(false)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId])

  const handleStart = () => {
    sendGAEvent('event', 'chat_iniciado')
    history.pushState({ view: 'chat' }, '')
    setFading(true)
    setTimeout(() => {
      window.scrollTo(0, 0)
      setView('chat')
      setFading(false)
    }, 150)
  }

  // Auto-open chat when arriving from a ?chat=1 link (racket/compare pages)
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('chat') === '1') {
      handleStart()
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const TIMEOUT_MESSAGE = 'Opa, travei aqui. Pode mandar de novo?'

  const sendMessage = async (text: string, opts?: { isKnownChip?: boolean }) => {
    // Hard guard: reject if a request is already in flight
    if (sendingRef.current) return
    sendingRef.current = true

    // Rollback: if the last message is a timeout error, strip it (and the user
    // message that caused it, if it's the same text) before retrying. This
    // prevents the API from receiving a history polluted with error messages and
    // breaks the visual "timeout → chip → timeout → chip" loop.
    let baseMessages = messages
    if (baseMessages.at(-1)?._isTimeout) {
      baseMessages = baseMessages.slice(0, -1)
      if (baseMessages.at(-1)?.role === 'user' && baseMessages.at(-1)?.content === text) {
        baseMessages = baseMessages.slice(0, -1)
      }
    }

    const updated: Message[] = [...baseMessages, { role: 'user', content: text }]
    setMessages(updated)
    setLoading(true)
    setStreamRawText('')
    setStreamIsDone(false)
    pendingDebugRef.current = null

    const abort = new AbortController()
    abortRef.current = abort

    // 40-second timeout: cancel fetch + show friendly retry message
    const timeoutId = setTimeout(() => {
      abort.abort()
    }, STREAM_TIMEOUT_MS)

    try {
      const apiMessages = updated.map(({ role, content }) => ({ role, content }))
      const isFirstMessage = !baseMessages.some(m => m.role === 'user')
    if (isFirstMessage && !isGATestMode()) {
      try { sendGAEvent('event', 'quiz_start') } catch {}
      // Iniciante pula estilo e preferência (ver extractConfirmedProfileFromHistory
      // e o passo de preferências em lib/agent/agent.ts) — eventos pra manter a
      // visibilidade do funil que os passos fixos (sem pergunta) já davam de graça.
      if (text === NIVEL_INICIANTE_CHIP) {
        try {
          sendGAEvent('event', 'step_skipped', { step: 'estilo', reason: 'beginner' })
          sendGAEvent('event', 'step_skipped', { step: 'preferencia', reason: 'beginner' })
        } catch {}
      }
    }
      const reqBody: Record<string, unknown> = { messages: apiMessages, sessionId }
      // Post-rec context: send shown IDs and shown brands across ALL rec turns so
      // "Outra marca" never re-offers a brand that was already shown in any turn.
      const allShownIds = baseMessages.flatMap(m => m.recommendations?.map(r => r.racket.id) ?? [])
      const shownBrands = [...new Set(
        baseMessages.flatMap(m => m.recommendations?.flatMap(r => r.racket.brands?.name ? [r.racket.brands.name] : []) ?? [])
      )]
      const lastAssistantMsg = [...baseMessages].reverse().find(m => m.role === 'assistant')
      const marcaListPending = lastAssistantMsg?.marcaListPending ?? false
      const seedProfile = lastAssistantMsg?.confirmedProfile
      if (allShownIds.length > 0 || seedProfile) {
        reqBody.postRecContext = {
          shownIds: allShownIds, shownBrands,
          ...(marcaListPending ? { marcaListPending: true } : {}),
          ...(seedProfile ? { confirmedProfile: seedProfile } : {}),
        }
      }
      // Pre-rec guard: send last suggestions so backend can validate chip-only inputs
      reqBody.lastSuggestions = lastAssistantMsg?.suggestions ?? []
      if (opts?.isKnownChip) reqBody.isKnownChip = true
      if (isFirstMessage) {
        reqBody.primeiraMensagem = text
        reqBody.starterUsado = starterUsadoRef.current ?? null
        const o = origemRef.current
        if (o.referrer)   reqBody.origemReferrer  = o.referrer
        if (o.utm_source) reqBody.origemUtmSource = o.utm_source
        if (o.utm_medium) reqBody.origemUtmMedium = o.utm_medium
      }

      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(reqBody),
        signal: abort.signal,
      })

      if (res.status === 429) {
        const data = await res.json() as { error?: string }
        setMessages([...updated, { role: 'assistant', content: data.error ?? 'Muitas mensagens. Tenta de novo em alguns minutos.' }])
        return
      }
      if (!res.ok || !res.body) {
        throw new Error(`HTTP ${res.status}`)
      }

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      let partialText = ''
      let streamStarted = false
      let streamFinished = false

      const processLine = (line: string) => {
        if (!line.startsWith('data: ')) return
        const payload = line.slice(6).trim()
        if (!payload) return
        let evt: { type: string; token?: string; recommendations?: RecommendedRacket[]; suggestions?: string[]; isComparison?: boolean; diagnostico?: FaixaIdeal; intencao?: string; marcaListPending?: boolean; confirmedProfile?: Record<string, unknown> | null; message?: string } & Partial<DebugData>
        try { evt = JSON.parse(payload) } catch { return }

        if (evt.type === 'token' && evt.token !== undefined) {
          partialText += evt.token
          if (!streamStarted) {
            streamStarted = true
            setLoading(false)
            setIsStreaming(true)
          }
          setStreamRawText(partialText)
          setMessages([...updated, { role: 'assistant', content: partialText }])
        } else if (evt.type === 'debug') {
          pendingDebugRef.current = { thinking: evt.thinking, perfilInput: evt.perfilInput, scorerResults: evt.scorerResults, criteriosRelaxados: evt.criteriosRelaxados, diagnostico: evt.diagnostico, decisionTrace: evt.decisionTrace, confidenceInfo: evt.confidenceInfo, usage: evt.usage, limites: evt.limites }
        } else if (evt.type === 'done') {
          streamFinished = true
          consecutiveTimeoutsRef.current = 0
          if (isFirstMessage) starterUsadoRef.current = null
          const recs = evt.recommendations ?? undefined
          const sugs = evt.suggestions?.length ? evt.suggestions : undefined
          const isCmp = evt.isComparison ?? false
          const diag = evt.diagnostico ?? undefined
          const dbg = pendingDebugRef.current ?? undefined
          if (evt.intencao) {
            intencaoConvRef.current = evt.intencao
            sendGAEvent('event', 'intencao_detectada', { intencao: evt.intencao })
          }
          const isFirstRec = !!(recs && recs.length > 0 && !firstRecShownRef.current)
          if (isFirstRec) {
            firstRecShownRef.current = true
            turnosAteRecRef.current = updated.filter(m => m.role === 'user').length
            if (!isGATestMode()) {
              try {
                sendGAEvent('event', 'recomendacao_mostrada', {
                  confianca: pendingDebugRef.current?.confidenceInfo?.score ?? null,
                  rodadas: turnosAteRecRef.current,
                })
              } catch {}
            }
          }
          setMessages([...updated, {
            role: 'assistant', content: partialText,
            recommendations: recs, suggestions: sugs, isComparison: isCmp,
            diagnostico: diag, debug: dbg,
            isFirstRec: isFirstRec || undefined,
            intencao: isFirstRec ? intencaoConvRef.current : undefined,
            turnosAteRec: isFirstRec ? turnosAteRecRef.current : undefined,
            marcaListPending: evt.marcaListPending || undefined,
            confirmedProfile: evt.confirmedProfile ?? undefined,
          }])
          if (recs && recs.length > 0) {
            sendGAEvent('event', 'recomendacao_exibida', { count: recs.length })
          }
          if (isCmp && recs && recs.length > 0) {
            sendGAEvent('event', 'comparacao_exibida', { count: recs.length })
          }
          if (diag) {
            sendGAEvent('event', 'diagnostico_exibido', { nivel: diag.peso_min + '-' + diag.peso_max })
          }
          setStreamIsDone(true)
        } else if (evt.type === 'error') {
          streamFinished = true
          setMessages([...updated, { role: 'assistant', content: evt.message ?? 'Ops, tive um problema de conexão. Tente novamente.' }])
        }
      }

      while (true) {
        const { done, value } = await reader.read()
        // Exit if stream ended OR if AbortController fired (handles environments
        // where aborting a fetch doesn't automatically reject reader.read())
        if (done || abort.signal.aborted) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''
        lines.forEach(processLine)
      }
      if (buffer) processLine(buffer)

      if (!streamFinished) {
        // Stream ended without a 'done' event: either never started (no tokens)
        // or started but connection dropped mid-response. Both need a retry prompt.
        consecutiveTimeoutsRef.current++
        const stuck = consecutiveTimeoutsRef.current >= 2
        setMessages([...updated, {
          role: 'assistant',
          content: stuck ? 'Parece que tô com lentidão no servidor agora. Aguarda uns minutinhos e tenta de novo.' : TIMEOUT_MESSAGE,
          suggestions: stuck ? undefined : ['↻ Tentar de novo'],
          _retryText: stuck ? undefined : text,
          _isTimeout: true,
        }])
      }
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError'
      if (isAbort) {
        consecutiveTimeoutsRef.current++
        const stuck = consecutiveTimeoutsRef.current >= 2
        setMessages([
          ...updated,
          {
            role: 'assistant',
            content: stuck ? 'Parece que tô com lentidão no servidor agora. Aguarda uns minutinhos e tenta de novo.' : TIMEOUT_MESSAGE,
            suggestions: stuck ? undefined : ['↻ Tentar de novo'],
            _retryText: stuck ? undefined : text,
            _isTimeout: true,
          },
        ])
      } else {
        setMessages([
          ...updated,
          { role: 'assistant', content: 'Ops, tive um problema de conexão. Tente novamente.' },
        ])
      }
    } finally {
      clearTimeout(timeoutId)
      abortRef.current = null
      setLoading(false)
      setIsStreaming(false)
      sendingRef.current = false
    }
  }

  const atLimit   = messages.length >= MESSAGE_LIMIT
  const nearLimit = !atLimit && messages.length >= WARN_AT

  const lastMsg = messages[messages.length - 1]
  // Context chips and other reactive UI only appear after the full animation settles
  // Suppress detectContextChips when the Akinator already provided inline chips (suggestions):
  // showing both at once duplicates the same question in two places with different labels.
  const hasAkinatorChips = !!(lastMsg?.suggestions?.length)
  const contextChips = (!loading && !isStreaming && !isAnimating && !atLimit && lastMsg?.role === 'assistant' && !hasAkinatorChips && !lastMsg?.recommendations)
    ? detectContextChips(lastMsg.content)
    : null
  // Post-rec: at least one assistant message has recommendations → free text enabled
  const isPostRec = messages.some(m => m.role === 'assistant' && (m.recommendations?.length ?? 0) > 0)

  // Fire whatsapp_shown once when the post-recs WA button first becomes visible
  useEffect(() => {
    if (isPostRec && !isAnimating && !loading && !waShownFiredRef.current) {
      waShownFiredRef.current = true
      fireEvent({ session_id: sessionId, event_type: 'whatsapp_shown' })
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPostRec, isAnimating, loading])

  return (
    <div className={`transition-opacity duration-150 ${fading ? 'opacity-0' : 'opacity-100'}`}>
      {view === 'landing' ? (
        <LandingScreen brands={brands} featuredRackets={featuredRackets} athleteRackets={athleteRackets} recsCount={recsCount} racketCount={racketCount} exampleRacket={exampleRacket} compareRacket={compareRacket} novidades={novidades} achadinhos={achadinhos} onStart={handleStart} />
      ) : (
        <div className="h-screen flex flex-col bg-gray-50 md:bg-aqua-light">
          <div className="flex flex-col flex-1 min-h-0 w-full md:max-w-[760px] md:mx-auto md:bg-white md:shadow-sm">

            <header className="flex items-center justify-between px-4 py-3 md:px-6 md:py-4 bg-white border-b border-gray-100 shrink-0">
              {/* Logo + botão voltar */}
              <div className="flex items-center gap-1 md:gap-2">
                <button
                  onClick={() => history.back()}
                  aria-label="Voltar à página inicial"
                  className="flex items-center gap-1 text-tinta/40 hover:text-aqua transition-colors p-1.5 rounded-lg hover:bg-aqua/5 shrink-0"
                >
                  <CaretLeft size={16} weight="regular" aria-hidden="true" />
                  <span className="hidden sm:block text-xs font-medium">Início</span>
                </button>
                {/* Mobile: identidade da Tury (avatar + status online) */}
                <button
                  onClick={() => history.back()}
                  aria-label="Voltar à página inicial"
                  className="flex md:hidden items-center gap-2 cursor-pointer"
                >
                  <Image
                    src="/tury-saludando.png"
                    alt="Tury"
                    width={343}
                    height={398}
                    priority
                    className="h-8 w-auto rounded-full"
                  />
                  <span className="flex flex-col items-start">
                    <span className="font-heading font-bold text-tinta text-[13.5px] leading-none">Tury</span>
                    <span className="flex items-center gap-1 text-[10px] font-semibold mt-1 leading-none">
                      <span className={`w-1.5 h-1.5 rounded-full ${(loading || isStreaming || isAnimating) ? 'bg-aqua/50' : 'bg-aqua'}`} />
                      <span className="text-aqua">{(loading || isStreaming || isAnimating) ? 'digitando...' : 'online'}</span>
                    </span>
                  </span>
                </button>

                {/* Desktop: logo Turaquete */}
                <div className="hidden md:flex flex-col items-start">
                  <Link
                    href="/"
                    aria-label="Voltar à página inicial"
                    className="cursor-pointer"
                    onClick={e => { e.preventDefault(); history.back() }}
                  >
                    <Image
                      src="/logo-header.png"
                      alt="Turaquete"
                      width={322}
                      height={128}
                      priority
                      className="h-12 w-auto"
                      style={{ width: 'auto' }}
                    />
                  </Link>
                  <span className="block font-heading text-xs mt-0.5 tracking-wide transition-colors duration-300">
                    {(loading || isStreaming || isAnimating)
                      ? <span className="text-aqua/70 italic">digitando...</span>
                      : <span className="text-tinta/50">especialista em raquetes</span>
                    }
                  </span>
                </div>
              </div>

              {/* Nova conversa */}
              <div className="flex items-center gap-2 shrink-0">
                {isAdmin && (
                  <button
                    onClick={() => setDebugMode(m => !m)}
                    title="Toggle debug mode"
                    className={`text-[11px] px-2 py-1 rounded border font-mono transition-colors ${debugMode ? 'bg-yellow-50 border-yellow-400 text-yellow-700' : 'border-gray-200 text-gray-400 hover:text-gray-600 hover:border-gray-300'}`}
                  >
                    ⚙
                  </button>
                )}
                {confirmReset ? (
                  <>
                    <span className="text-tinta/50 text-xs hidden sm:block leading-tight max-w-[120px]">
                      A conversa atual será apagada.
                    </span>
                    <button
                      onClick={resetConversation}
                      className="text-xs font-semibold text-white bg-tinta px-3 py-1.5 rounded-lg hover:bg-tinta/80 transition-colors"
                    >
                      Confirmar
                    </button>
                    <button
                      onClick={() => setConfirmReset(false)}
                      className="text-xs text-tinta/50 hover:text-tinta/80 px-2 py-1.5 transition-colors"
                    >
                      Cancelar
                    </button>
                  </>
                ) : (
                  <button
                    onClick={() => setConfirmReset(true)}
                    className="flex items-center gap-1.5 text-tinta/40 hover:text-tinta/70 transition-colors py-1.5 px-2 rounded-xl hover:bg-tinta/5"
                    aria-label="Nova conversa"
                  >
                    <ArrowCounterClockwise size={15} weight="regular" aria-hidden="true" />
                    <span className="hidden sm:block text-xs font-medium">Nova conversa</span>
                  </button>
                )}
              </div>
            </header>

            <div ref={messagesContainerRef} className="flex-1 overflow-y-auto overflow-x-hidden px-4 md:px-6 py-4 space-y-3 w-full bg-[#F7F3EC]">
              {messages.map((m, i) => {
                const isLast = i === messages.length - 1
                const isPacing = (isStreaming || streamRawText !== '') && isLast && m.role === 'assistant'
                const showFeedback = m.isFirstRec && !feedbackDone && !loading && !isStreaming && !isAnimating
                return (
                  <div key={i} className="contents">
                    <ChatMessage
                      role={m.role}
                      content={m.content}
                      recommendations={m.recommendations}
                      suggestions={m.suggestions}
                      isComparison={m.isComparison}
                      diagnostico={m.diagnostico}
                      debug={m.debug}
                      debugMode={debugMode}
                      confirmedProfile={m.confirmedProfile}
                      sessionId={sessionId}
                      onSuggestion={
                        isLast && !loading && !isStreaming && !isAnimating && !atLimit
                          ? (s) => {
                              if (s === 'Ver todas as marcas') { setShowBrandPicker(true); return }
                              if (s === 'Outras marcas') { setShowBrandPicker(true); return }
                              if (m._retryText && s === '↻ Tentar de novo') {
                                const turnos = messages.filter(x => x.role === 'user').length
                                fireEvent({ session_id: sessionId, event_type: 'timeout_retry', motivo: `turno_${turnos + 1}` })
                                sendMessage(m._retryText)
                              } else {
                                if (!hasUserMessages) starterUsadoRef.current = s
                                sendMessage(s)
                              }
                            }
                          : undefined
                      }
                      disableGlossary={(isStreaming || isAnimating) && isLast}
                      showTury={i === 0 && m.role === 'assistant'}
                      rawText={isPacing ? streamRawText : undefined}
                      streamIsDone={isPacing ? streamIsDone : undefined}
                      onAnimationChange={isPacing ? handleAnimationChange : undefined}
                    />
                    {showFeedback && (
                      <FeedbackWidget
                        sessionId={sessionId}
                        intencao={m.intencao}
                        turnosAteRec={m.turnosAteRec ?? 0}
                        decisionTrace={m.debug?.decisionTrace}
                        onDone={() => setFeedbackDone(true)}
                      />
                    )}
                  </div>
                )
              })}
              {loading && <ChatMessage role="assistant" content="" loading />}

              {/* Total acumulado da conversa — admin/debug only */}
              {debugMode && isAdmin && (() => {
                const usages = messages.flatMap(m => m.debug?.usage ? [m.debug.usage] : [])
                if (usages.length === 0) return null
                const tot = usages.reduce(
                  (acc, u) => ({
                    input:      acc.input      + u.input,
                    output:     acc.output     + u.output,
                    cacheWrite: acc.cacheWrite + u.cacheWrite,
                    cacheRead:  acc.cacheRead  + u.cacheRead,
                    usd:        acc.usd        + u.usd,
                    brl:        acc.brl        + u.brl,
                  }),
                  { input: 0, output: 0, cacheWrite: 0, cacheRead: 0, usd: 0, brl: 0 }
                )
                return (
                  <div className="font-mono text-xs bg-gray-800 text-gray-200 rounded-lg border border-yellow-600/40 px-3 py-2">
                    <div className="text-[10px] text-yellow-400 font-bold uppercase tracking-wider mb-1.5">
                      ∑ Total da conversa · {usages.length} {usages.length === 1 ? 'turno' : 'turnos'}
                    </div>
                    <div className="space-y-0.5 tabular-nums text-[11px]">
                      <div><span className="text-gray-400">input: </span><span>{tot.input.toLocaleString()}</span></div>
                      <div><span className="text-gray-400">output: </span><span>{tot.output.toLocaleString()}</span></div>
                      <div><span className="text-gray-400">cache↑: </span><span>{tot.cacheWrite.toLocaleString()}</span></div>
                      <div><span className="text-gray-400">cache↓: </span><span>{tot.cacheRead.toLocaleString()}</span></div>
                      <div className="mt-1 text-green-300 font-semibold text-[12px]">
                        US${tot.usd.toFixed(4)} / R${tot.brl.toFixed(3)}
                      </div>
                    </div>
                  </div>
                )
              })()}

              {/* WhatsApp CTA pos-recs — aparece depois das recomendações, antes do limite */}
              {isPostRec && !atLimit && !loading && !isStreaming && !isAnimating && (
                <div className="flex justify-center py-1 px-4">
                  <a
                    href={`https://wa.me/${process.env.NEXT_PUBLIC_WA_NUMBER ?? '5547997649011'}?text=${encodeURIComponent('Oi! Vim do Turaquete e queria tirar uma dúvida sobre a recomendacao')}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      fireEvent({ session_id: sessionId, event_type: 'whatsapp_click' })
                      try { sendGAEvent('event', 'whatsapp_contato_click', { origem: 'pos_recs' }) } catch {}
                    }}
                    className="flex items-center gap-2 border border-[#25D366] text-[#1aab52] text-xs font-medium px-4 py-2 rounded-xl bg-white hover:bg-[#25D366]/8 active:scale-[0.98] transition-all"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="shrink-0">
                      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>
                    </svg>
                    Ficou com duvida? Fala comigo no WhatsApp
                  </a>
                </div>
              )}

              {/* Aviso de aproximação do limite */}
              {nearLimit && !loading && !isStreaming && (
                <div className="mx-4 mb-2 px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs leading-relaxed">
                  Estamos chegando ao fim desta conversa, ainda dá pra trocar mais {MESSAGE_LIMIT - messages.length} mensagens. Se quiser continuar de outro ângulo, você pode{' '}
                  <button onClick={resetConversation} className="underline font-semibold hover:text-amber-900 transition-colors">recomeçar a qualquer hora</button>.
                </div>
              )}

              {/* Limite de mensagens */}
              {atLimit && !loading && (
                <div className="flex flex-col items-center gap-4 py-4 text-center px-4">
                  <p className="text-tinta/60 text-sm leading-relaxed max-w-xs">
                    Acho que já exploramos bastante juntos! Que tal começar uma conversa nova do zero?
                  </p>
                  <button
                    onClick={resetConversation}
                    className="flex items-center gap-1.5 bg-tinta text-white text-sm font-semibold px-5 py-2.5 rounded-xl hover:bg-tinta/80 active:scale-[0.98] transition-all"
                  >
                    <ArrowCounterClockwise size={14} weight="regular" aria-hidden="true" />
                    Recomeçar
                  </button>
                  <a
                    href={`https://wa.me/${process.env.NEXT_PUBLIC_WA_NUMBER ?? '5547997649011'}?text=${encodeURIComponent('Oi! Cheguei no final da recomendação do Turaquete e queria tirar uma dúvida sobre...')}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => { try { sendGAEvent('event', 'whatsapp_contato_click') } catch {} }}
                    className="flex items-center gap-2 border border-[#25D366] text-[#1aab52] text-sm font-semibold px-5 py-2.5 rounded-xl bg-white hover:bg-[#25D366]/8 active:scale-[0.98] transition-all"
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>
                    </svg>
                    Fala comigo no WhatsApp
                  </a>
                </div>
              )}

              <div ref={bottomRef} />
            </div>

            {contextChips && (
              <div className="flex flex-wrap gap-2 px-4 md:px-6 py-2 border-t border-gray-100">
                {contextChips.map(chip => (
                  <button
                    key={chip}
                    onClick={() => sendMessage(chip)}
                    className="text-xs font-medium px-3 py-1.5 rounded-full border border-aqua/30 text-tinta/70 hover:bg-aqua/10 hover:border-aqua/50 active:scale-[0.97] transition-all"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}


      {/* Brand picker overlay — opened by "Ver todas as marcas" chip */}
      {showBrandPicker && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 md:items-center"
          onClick={() => setShowBrandPicker(false)}
        >
          <div
            className="bg-white w-full md:max-w-md rounded-t-2xl md:rounded-2xl max-h-[72vh] flex flex-col shadow-xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 shrink-0">
              <span className="font-semibold text-tinta text-base">Qual marca?</span>
              <button
                onClick={() => setShowBrandPicker(false)}
                className="p-1.5 rounded-lg text-tinta/40 hover:text-tinta/70 hover:bg-gray-100 transition-colors"
                aria-label="Fechar"
              >
                <X size={16} weight="regular" aria-hidden="true" />
              </button>
            </div>
            <div className="overflow-y-auto flex-1 px-2 py-2">
              {brands
                .filter(b => b.status === 'disponivel')
                .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
                .map(brand => (
                  <button
                    key={brand.id}
                    onClick={() => { sendMessage(brand.name, { isKnownChip: true }); setShowBrandPicker(false) }}
                    className="w-full text-left px-4 py-3 rounded-xl text-tinta font-medium text-sm hover:bg-aqua/10 active:bg-aqua/20 transition-colors"
                  >
                    {brand.name}
                  </button>
                ))}
            </div>
            <div className="px-4 py-3 border-t border-gray-100 shrink-0">
              <button
                onClick={() => setShowBrandPicker(false)}
                className="w-full py-2.5 rounded-xl text-sm text-tinta/50 hover:text-tinta/70 hover:bg-gray-50 transition-colors font-medium"
              >
                Voltar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
