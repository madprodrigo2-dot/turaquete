// Registro de cliques de compra (raquete do catálogo e achadinho), compartilhado por:
//  - /api/click (beacon do BuyLink: o botão já leva direto ao destino, este registro não redireciona), e
//  - /ir/[slug] e /ir/achadinho/[item_id] (rotas antigas, ainda vivas para URLs indexadas/em cache: registram e redirecionam).
// Mesmas regras de antes: admin/cookie de teste/UA de robô => is_test; rate limit por IP; sem cookie do GA nem ?s= do chat =>
// sem sinal humano (grava, mas não avisa no Telegram nem manda ao GA4) e, no redirect, nunca o link de afiliado.
import { getSupabaseAdmin } from './supabase'
import { checkClickRateLimit } from './rate-limit'
import { sendTelegram } from './telegram'
import { derivarNivel } from './nivel'
import { getRaquetaPorSlug } from './recommend'
import { destinoCompraRaquete, destinoCompraAchadinho, type TipoCompra } from './compra'

export interface ContextoClique {
  headers: Headers
  cookie: (nome: string) => string | undefined
  isAdmin: boolean
}

export type ResultadoClique = { ok: true; destino: string } | { ok: false; motivo: 'rate_limit' | 'nao_encontrado' | 'sem_destino' }

const BOT_RE = /bot|crawler|spider|googlebot|bing|baidu|yandex|facebook|slurp|preview/i

function sinais(ctx: ContextoClique, sessionId: string | null) {
  const ua = ctx.headers.get('user-agent') ?? ''
  const isBot = BOT_RE.test(ua)
  const isTest = ctx.isAdmin || isBot || ctx.cookie('turaquete_test_mode') === '1'
  const rawIp = ctx.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? ctx.headers.get('x-real-ip') ?? null
  const streamCookieName = process.env.NEXT_PUBLIC_GA_ID?.replace(/^G-/, '_ga_') ?? null
  const gaRaw = ctx.cookie('_ga')
  const sessionInfo = gaSessionInfo(streamCookieName ? ctx.cookie(streamCookieName) : undefined)
  const hasGaCookie = !!gaRaw
  const hasSessionCookie = sessionInfo !== null
  const noHumanSignal = !hasGaCookie && !hasSessionCookie && !sessionId
  return { ua, isBot, isTest, rawIp, gaRaw, sessionInfo, hasGaCookie, hasSessionCookie, noHumanSignal, clientId: gaClientId(gaRaw) }
}

async function hashIp(rawIp: string | null): Promise<string | null> {
  if (!rawIp || !process.env.IP_HASH_SALT) return null
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawIp + process.env.IP_HASH_SALT))
  return Array.from(new Uint8Array(d)).map(b => b.toString(16).padStart(2, '0')).join('')
}

// cliqueHumano=false: o beacon avisou que o clique não foi de interação humana (script): o destino foi o limpo.
export async function registrarCliqueRaquete(ctx: ContextoClique, slug: string, sessionId: string | null, cliqueHumano = true): Promise<ResultadoClique> {
  const s = sinais(ctx, sessionId)
  if (!cliqueHumano) s.noHumanSignal = true
  if (!ctx.isAdmin && !checkClickRateLimit(s.rawIp ?? '127.0.0.1')) {
    console.warn(`[rate-limit] blocked click ip=${s.rawIp ?? '-'} slug=${slug} ua=${s.ua.slice(0, 80)}`)
    return { ok: false, motivo: 'rate_limit' }
  }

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
  if (!racket) return { ok: false, motivo: 'nao_encontrado' }

  const d = destinoCompraRaquete(racket)
  if (!d) return { ok: false, motivo: 'sem_destino' }
  const tipo: TipoCompra = d.tipo
  // Robô ou clique sem sinal humano nunca vai ao link de afiliado (regra de suspensão do ML Afiliados).
  const ctaUrl = tipo === 'afiliado' && (s.isBot || s.noHumanSignal) ? d.limpo : d.humano
  const price = racket.price ? Number(racket.price) : null
  const referer = ctx.headers.get('referer') ?? null

  await Promise.allSettled([
    getSupabaseAdmin()
      .from('link_clicks')
      .insert({
        racket_id: racket.id,
        slug,
        tipo,
        destination_type: d.destination_type,
        destination_url: ctaUrl,
        is_test: s.isTest,
        session_id: sessionId,
        referrer: referer,
        user_agent: s.ua || null,
        ip_hash: await hashIp(s.rawIp),
        pais: ctx.headers.get('x-vercel-ip-country') ?? null,
        has_ga_cookie: s.hasGaCookie,
        has_session_cookie: s.hasSessionCookie,
      })
      .then(({ error }) => { if (error) console.error('[link_clicks] insert falhou:', error.message) }),
    !s.isTest && !s.noHumanSignal && s.hasGaCookie
      ? sendGa4ClickEvent({ clientId: s.clientId, sessionInfo: s.sessionInfo, slug, racketName: racket.name, tipo, price, currency: racket.currency ?? 'BRL' })
      : Promise.resolve(),
    !s.isTest && !s.noHumanSignal
      ? sendTelegramNotification({
          racketName: racket.name,
          slug,
          imageUrl: racket.image_url
            ? racket.image_url.startsWith('http') ? racket.image_url : `https://turaquete.com.br${racket.image_url}`
            : null,
          ctaUrl,
          tipo,
          price,
          nivel: derivarNivel(racket),
          utmSource: sessionOrigin?.utm_source ?? null,
          utmMedium: sessionOrigin?.utm_medium ?? null,
          referrer: sessionOrigin?.referrer ?? referer,
          hasSession: !!sessionId,
        })
      : Promise.resolve(),
  ])

  return { ok: true, destino: ctaUrl }
}

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const brl = (n: number) => 'R$ ' + n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

// Achadinho: grava na tabela PRÓPRIA achadinho_clicks (nunca em link_clicks: não entra nas estatísticas das raquetes).
export async function registrarCliqueAchadinho(ctx: ContextoClique, itemId: string, origemRaw: string | null, cliqueHumano = true): Promise<ResultadoClique> {
  if (!/^MLB\d{6,}$/.test(itemId)) return { ok: false, motivo: 'nao_encontrado' }
  const s = sinais(ctx, null)
  if (!cliqueHumano) s.noHumanSignal = true
  if (!ctx.isAdmin && !checkClickRateLimit(s.rawIp ?? '127.0.0.1')) {
    console.warn(`[rate-limit] blocked achadinho click ip=${s.rawIp ?? '-'} item=${itemId} ua=${s.ua.slice(0, 80)}`)
    return { ok: false, motivo: 'rate_limit' }
  }
  const sb = getSupabaseAdmin()
  const { data: ach } = await sb
    .from('achadinhos')
    .select('item_id, categoria, name, url, price, regular_price, discount_pct, seller_name, link_oficial')
    .eq('item_id', itemId)
    .maybeSingle()
  if (!ach) return { ok: false, motivo: 'nao_encontrado' }
  const d = destinoCompraAchadinho({ url: String(ach.url), link_oficial: ach.link_oficial as string | null })
  if (!d) return { ok: false, motivo: 'sem_destino' }

  const destinoFinal = !s.isBot && !s.noHumanSignal ? d.humano : d.limpo
  const origem = origemRaw === 'lista' ? 'lista' : 'home'
  const price = ach.price != null && Number(ach.price) > 0 ? Number(ach.price) : null
  const nCat: Record<string, string> = { raquete: 'raquete (anúncio ML)', overgrip: 'overgrip', bola: 'bolas', raqueteira: 'raqueteira' }
  const texto = [
    '🛍️ <b>Clique em ACHADINHO</b> <i>(Mercado Livre, não é raquete do catálogo)</i>',
    esc(String(ach.name).slice(0, 110)),
    `${nCat[ach.categoria as string] ?? esc(String(ach.categoria))} · ${brl(Number(ach.price))} (ref. ${brl(Number(ach.regular_price))}, −${ach.discount_pct}%)`,
    `via ${origem === 'lista' ? 'página /achadinhos' : 'carrossel da home'}`,
    `<a href="${esc(d.limpo)}">🛒 Ir pro anúncio</a>`,
  ].join('\n')

  await Promise.allSettled([
    sb.from('achadinho_clicks')
      .insert({
        item_id: itemId,
        categoria: ach.categoria,
        name: ach.name,
        price: ach.price,
        regular_price: ach.regular_price,
        discount_pct: ach.discount_pct,
        seller_name: ach.seller_name,
        destination_url: destinoFinal,
        origem,
        is_test: s.isTest,
        referrer: ctx.headers.get('referer') ?? null,
        user_agent: s.ua || null,
        ip_hash: await hashIp(s.rawIp),
        pais: ctx.headers.get('x-vercel-ip-country') ?? null,
        has_ga_cookie: s.hasGaCookie,
        has_session_cookie: s.hasSessionCookie,
      })
      .then(({ error }) => { if (error) console.error('[achadinho_clicks] insert falhou:', error.message) }),
    !s.isTest && !s.noHumanSignal
      ? sendTelegram(texto).catch((e: unknown) => console.error('[achadinho] telegram falhou:', e instanceof Error ? e.message : String(e)))
      : Promise.resolve(),
    !s.isTest && !s.noHumanSignal && s.hasGaCookie
      ? sendGa4AchadinhoEvent({
          clientId: s.clientId,
          sessionInfo: s.sessionInfo,
          itemId,
          name: String(ach.name),
          categoria: String(ach.categoria),
          cardOrigem: origem,
          price,
          debug: ctx.cookie('turaquete_ga_debug') === '1',
        }).catch((e: unknown) => console.error('[achadinho] ga4 falhou:', e instanceof Error ? e.message : String(e)))
      : Promise.resolve(),
  ])
  return { ok: true, destino: destinoFinal }
}

// ── Helpers (movidos sem mudança de /ir/[slug] e /ir/achadinho) ──────────────────────────────────────────────────────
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

// "click_comprar" via Measurement Protocol, igual ao /ir/[slug] + origem="achadinhos" para separar no GA4.
// Com o mesmo client_id/session_id do navegador, o evento cai na sessão da visita (e herda utm/gclid dela).
// Erros são engolidos: nunca podem afetar o redirect.
async function sendGa4AchadinhoEvent(opts: {
  clientId: string
  sessionInfo: { session_id: string; session_number: number } | null
  itemId: string
  name: string
  categoria: string
  cardOrigem: 'lista' | 'home'
  price: number | null
  debug: boolean
}) {
  const measurementId = process.env.NEXT_PUBLIC_GA_ID
  const apiSecret = process.env.GA4_API_SECRET
  if (!measurementId || !apiSecret) return

  const eventParams: Record<string, unknown> = {
    origem: 'achadinhos',
    link_type: 'achadinho',
    item_id: opts.itemId,
    item_name: opts.name.slice(0, 100),
    categoria: opts.categoria,
    card_origem: opts.cardOrigem,
    engagement_time_msec: 1,
  }
  if (opts.sessionInfo) {
    eventParams.session_id = opts.sessionInfo.session_id
    eventParams.session_number = opts.sessionInfo.session_number
  }
  if (opts.price) {
    eventParams.value = opts.price
    eventParams.currency = 'BRL'
  }
  // Cookie turaquete_ga_debug=1 => o evento aparece no DebugView do GA4 (eventos MP não aparecem lá sem debug_mode).
  if (opts.debug) eventParams.debug_mode = true

  await fetch(`https://www.google-analytics.com/mp/collect?measurement_id=${measurementId}&api_secret=${apiSecret}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: opts.clientId, events: [{ name: 'click_comprar', params: eventParams }] }),
  })
}
