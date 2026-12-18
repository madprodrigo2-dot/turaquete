import { redirect, notFound } from 'next/navigation'
import { cookies } from 'next/headers'
import type { Metadata } from 'next'
import { getRaquetaPorSlug } from '@/lib/recommend'
import { derivarNivel } from '@/lib/nivel'

export const metadata: Metadata = {
  robots: { index: false, follow: false },
}
import { buildMlSearchUrl, SEARCH_FALLBACK_UNCOVERED } from '@/lib/ml-search'
import { getSupabaseAdmin } from '@/lib/supabase'
import { headers } from 'next/headers'
import { auth } from '@/auth'
import { checkClickRateLimit } from '@/lib/rate-limit'
import { linkAfiliadoPermitido } from '@/lib/preco'
import { semParametrosMatt } from '@/lib/ml-afiliado'

export const dynamic = 'force-dynamic'

// _ga cookie format: GA1.X.XXXXXXXXXX.XXXXXXXXXX — client_id is the last two segments.
// Falls back to a random UUID so the event is always sent even without the cookie.
function gaClientId(raw: string | undefined): string {
  if (raw) {
    const parts = raw.split('.')
    if (parts.length >= 4) return `${parts[2]}.${parts[3]}`
  }
  return crypto.randomUUID()
}

// _ga_STREAM_ID cookie format:
//   GS1 (legado): GS1.1.<session_id>.<session_number>...
//   GS2 (atual):  GS2.1.s<session_id>$o<session_number>$g<engaged>$t<last_event>$j<...>$l<...>$h<...>
// Returns null when absent or malformed — caller omits session params in that case.
function gaSessionInfo(raw: string | undefined): { session_id: string; session_number: number } | null {
  if (!raw) return null
  const parts = raw.split('.')
  if (parts.length < 3) return null

  if (parts[0] === 'GS1') {
    if (parts.length < 4) return null
    const session_id     = parts[2]
    const session_number = parseInt(parts[3], 10)
    if (!session_id || isNaN(session_number)) return null
    return { session_id, session_number }
  }

  if (parts[0] === 'GS2') {
    const fields  = parts[2].split('$')
    const sField  = fields.find(f => f.startsWith('s'))
    const oField  = fields.find(f => f.startsWith('o'))
    const session_id     = sField?.slice(1)
    const session_number = oField ? parseInt(oField.slice(1), 10) : NaN
    if (!session_id || isNaN(session_number)) return null
    return { session_id, session_number }
  }

  return null
}

function summarizeReferrer(ref: string | null): string {
  if (!ref) return 'direto'
  try {
    const path = new URL(ref).pathname
    if (path === '/' || path === '') return 'agente'
    if (path.startsWith('/raquetes/')) return 'página da raquete'
    if (path === '/raquetes') return 'catálogo'
    if (path.startsWith('/comparar')) return 'comparar'
    return path.slice(1, 24)
  } catch {
    return 'direto'
  }
}

// Sends a Telegram notification to the owner on every real buy click.
async function sendTelegramNotification(opts: {
  racketName: string
  slug: string
  imageUrl: string | null
  ctaUrl: string
  tipo: 'afiliado' | 'oficial' | 'busca'
  price: number | null
  nivel: string | null
  utmSource: string | null
  utmMedium: string | null
  referrer: string | null
  hasSession: boolean
}) {
  const token  = process.env.TELEGRAM_BOT_TOKEN
  const chatId = process.env.TELEGRAM_CHAT_ID
  if (!token || !chatId) {
    console.error('[Telegram] TELEGRAM_BOT_TOKEN ou TELEGRAM_CHAT_ID ausente nas env vars')
    return
  }

  const isSuspicious = opts.referrer?.includes('/ir/') ?? false
  const emoji  = isSuspicious ? '🤖' : (opts.tipo === 'afiliado' ? '💰' : opts.tipo === 'busca' ? '🔍' : '🔗')
  const preco  = opts.price
    ? `R$${opts.price.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}`
    : 'sem preço'
  const nivelMap: Record<string, string> = { iniciante: 'iniciante', intermediario: 'intermediário', avancado: 'avançado' }
  const nivel  = opts.nivel ? (nivelMap[opts.nivel] ?? opts.nivel) : '—'
  const tipoLabel = opts.tipo === 'busca' ? 'busca ML' : opts.tipo

  const origem = opts.hasSession ? 'conversa' : 'direto'
  let via = origem
  if (opts.utmSource) {
    via = opts.utmMedium ? `${opts.utmSource} / ${opts.utmMedium}` : opts.utmSource
  } else if (opts.referrer && !opts.referrer.includes('turaquete.com.br')) {
    via = opts.referrer
  }

  const label = isSuspicious ? 'Clique suspeito (loop)' : 'Clique em Comprar'
  const text  = `${emoji} ${label}\n${opts.racketName}\n${tipoLabel} · ${preco} · ${nivel}\nvia ${via}\n[🛒 Ir pra loja](${opts.ctaUrl})`

  const base = `https://api.telegram.org/bot${token}`
  const headers = { 'Content-Type': 'application/json' }

  let sent = false
  if (opts.imageUrl) {
    try {
      const res = await fetch(`${base}/sendPhoto`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ chat_id: chatId, photo: opts.imageUrl, caption: text, parse_mode: 'Markdown' }),
      })
      const json = await res.json() as { ok: boolean }
      sent = json.ok === true
    } catch {
      // fall through to sendMessage
    }
  }

  if (!sent) {
    await fetch(`${base}/sendMessage`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'Markdown' }),
    })
  }
}

// Sends a "click_comprar" event to GA4 via Measurement Protocol (server-side).
// Uses NEXT_PUBLIC_GA_ID (measurement_id) + GA4_API_SECRET.
// Errors are swallowed — must never affect the redirect.
async function sendGa4ClickEvent(opts: {
  clientId: string
  sessionInfo: { session_id: string; session_number: number } | null
  slug: string
  racketName: string
  tipo: 'afiliado' | 'oficial' | 'busca'
  price: number | null
  currency: string | null
}) {
  const measurementId = process.env.NEXT_PUBLIC_GA_ID
  const apiSecret     = process.env.GA4_API_SECRET
  if (!measurementId || !apiSecret) return

  const eventParams: Record<string, unknown> = {
    racket_slug:          opts.slug,
    racket_name:          opts.racketName,
    link_type:            opts.tipo,
    engagement_time_msec: 1,
  }
  if (opts.sessionInfo) {
    eventParams.session_id     = opts.sessionInfo.session_id
    eventParams.session_number = opts.sessionInfo.session_number
  }
  if (opts.price) {
    eventParams.value    = opts.price
    eventParams.currency = opts.currency ?? 'BRL'
  }

  await fetch(
    `https://www.google-analytics.com/mp/collect?measurement_id=${measurementId}&api_secret=${apiSecret}`,
    {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: opts.clientId,
        events: [{ name: 'click_comprar', params: eventParams }],
      }),
    }
  )
}

export default async function IrPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ s?: string }>
}) {
  const [{ slug }, sp, hdrs, session, cookieStore] = await Promise.all([params, searchParams, headers(), auth(), cookies()])
  const isAdmin = session?.user?.email === process.env.ADMIN_EMAIL
  const ua      = hdrs.get('user-agent') ?? ''
  // 'google' sozinho casava com qualquer UA real que contivesse esse substring
  // em qualquer lugar — 'googlebot' casa só com o crawler de verdade (Google
  // já identifica seus bots com 'bot' no nome, ex: Googlebot, AdsBot-Google
  // não bate aqui mas também não é o crawler que clica em link de afiliado).
  const isBot   = /bot|crawler|spider|googlebot|bing|baidu|yandex|facebook|slurp|preview/i.test(ua)
  const isTest  = isAdmin || isBot || cookieStore.get('turaquete_test_mode')?.value === '1'

  const rawIp = hdrs.get('x-forwarded-for')?.split(',')[0]?.trim()
             ?? hdrs.get('x-real-ip')
             ?? null

  // Barra rajadas de clique (scraping automatizado) antes de qualquer trabalho
  // no banco. Admin nunca é bloqueado — mesma regra do rate-limit do chat.
  if (!isAdmin && !checkClickRateLimit(rawIp ?? '127.0.0.1')) {
    console.warn(`[rate-limit] blocked click ip=${rawIp ?? '-'} slug=${slug} ua=${ua.slice(0, 80)}`)
    notFound()
  }

  // Fetch racket + session origin concurrently
  const sessionId = sp.s ?? null
  const [racket, sessionOrigin] = await Promise.all([
    getRaquetaPorSlug(slug),
    sessionId
      ? getSupabaseAdmin()
          .from('conversations')
          .select('utm_source, utm_medium, referrer')
          .eq('session_id', sessionId)
          .not('utm_source', 'is', null)
          .limit(1)
          .maybeSingle()
          .then(({ data }) => data ?? null)
      : Promise.resolve(null),
  ])

  if (!racket) notFound()

  // Priority:
  // a. affiliate_url do Gerador oficial + ativa e em linha → afiliado ML (lib/preco.ts linkAfiliadoPermitido)
  // a2. ativa e em linha, mas sem link oficial (link antigo montado à mão com ?matt_, ou o Gerador recusou o anúncio)
  //     → anúncio limpo (ml_url, ou o affiliate_url antigo sem os parâmetros matt_), SEM tag. Nunca o link montado.
  // b. affiliate_url + is_active === false ou fora_de_linha → busca ML (fallback search, sem tag)
  // c. no affiliate_url + SEARCH_FALLBACK_UNCOVERED → busca ML
  // d. source_url → oficial
  // e. nothing → 404
  let ctaUrl: string
  let tipo: 'afiliado' | 'oficial' | 'busca'
  let destination_type: string

  if (racket.affiliate_url && linkAfiliadoPermitido(racket)) {
    ctaUrl = racket.affiliate_url
    tipo = 'afiliado'
    destination_type = 'ml'
  } else if ((racket.ml_url || racket.affiliate_url) && racket.is_active !== false && racket.fora_de_linha !== true) {
    ctaUrl = semParametrosMatt((racket.ml_url ?? racket.affiliate_url) as string)
    tipo = 'oficial'
    destination_type = 'ml'
  } else if (racket.affiliate_url) {
    ctaUrl = buildMlSearchUrl(racket)
    tipo = 'busca'
    destination_type = 'ml'
  } else if (!racket.affiliate_url && SEARCH_FALLBACK_UNCOVERED) {
    ctaUrl = buildMlSearchUrl(racket)
    tipo = 'busca'
    destination_type = 'ml'
  } else if (racket.source_url) {
    ctaUrl = racket.source_url
    tipo = 'oficial'
    destination_type = ctaUrl.includes('mercadolivre.com.br') ? 'ml' : 'oficial'
  } else {
    notFound()
    return
  }

  const clientId   = gaClientId(cookieStore.get('_ga')?.value)
  // Derive _ga_STREAM_ID cookie name from measurement ID (e.g. G-ABC123 → _ga_ABC123)
  const streamCookieName = process.env.NEXT_PUBLIC_GA_ID?.replace(/^G-/, '_ga_') ?? null
  const sessionInfo = gaSessionInfo(streamCookieName ? cookieStore.get(streamCookieName)?.value : undefined)
  // Instrumentação p/ investigar Unassigned no GA4 — grava em link_clicks se as
  // cookies estavam presentes no momento do clique (ver admin/cliques).
  const hasGaCookie      = !!cookieStore.get('_ga')?.value
  const hasSessionCookie = sessionInfo !== null

  const price = racket.price ? Number(racket.price) : null

  // Sinal de tráfego sem origem humana: sem cookie GA, sem cookie de sessão GA4
  // e sem ?s= do chat. Ondas de bots com proxies residenciais e UA falsificado
  // passam pelo regex de UA e pelo rate-limit por IP, mas nunca têm esses sinais.
  // O clique continua registrado em link_clicks; só não dispara Telegram/GA4.
  const noHumanSignal = !hasGaCookie && !hasSessionCookie && !sessionId

  // Regra de suspensão do programa ML Afiliados: tráfego não orgânico (robôs, cliques automatizados) no link de
  // afiliado pode suspender a conta. Clique de bot (UA) ou sem nenhum sinal humano NÃO vai ao link de afiliado:
  // vai ao anúncio limpo (ml_url, sem parâmetros de afiliado) ou, sem ml_url, à ficha da raquete no site.
  // O clique continua registrado em link_clicks (destination_url = destino real).
  if (tipo === 'afiliado' && (isBot || noHumanSignal)) {
    ctaUrl = racket.ml_url ? semParametrosMatt(racket.ml_url) : `/raquetes/${racket.slug}`
  }

  const ipHash = rawIp && process.env.IP_HASH_SALT
    ? Array.from(
        new Uint8Array(
          await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawIp + process.env.IP_HASH_SALT))
        )
      ).map(b => b.toString(16).padStart(2, '0')).join('')
    : null
  const pais = hdrs.get('x-vercel-ip-country') ?? null

  // DB insert, GA4 event and Telegram notification run concurrently
  await Promise.allSettled([
    getSupabaseAdmin()
      .from('link_clicks')
      .insert({
        racket_id: racket.id,
        slug,
        tipo,
        destination_type,
        destination_url: ctaUrl,
        is_test:         isTest,
        session_id: sp.s ?? null,
        referrer: hdrs.get('referer') ?? null,
        user_agent: hdrs.get('user-agent') ?? null,
        ip_hash:    ipHash,
        pais,
        has_ga_cookie:      hasGaCookie,
        has_session_cookie: hasSessionCookie,
      }),
    !isTest && !noHumanSignal && hasGaCookie
      ? sendGa4ClickEvent({
          clientId,
          sessionInfo,
          slug,
          racketName: racket.name,
          tipo,
          price,
          currency: racket.currency ?? 'BRL',
        })
      : Promise.resolve(),
    !isTest && !noHumanSignal
      ? sendTelegramNotification({
          racketName: racket.name,
          slug,
          imageUrl: racket.image_url
            ? racket.image_url.startsWith('http')
              ? racket.image_url
              : `https://turaquete.com.br${racket.image_url}`
            : null,
          ctaUrl,
          tipo,
          price,
          nivel: derivarNivel(racket),
          utmSource:  sessionOrigin?.utm_source ?? null,
          utmMedium:  sessionOrigin?.utm_medium ?? null,
          referrer:   sessionOrigin?.referrer ?? hdrs.get('referer') ?? null,
          hasSession: !!sessionId,
        })
      : Promise.resolve(),
  ])

  redirect(ctaUrl)
}
