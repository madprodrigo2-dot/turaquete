import { redirect, notFound } from 'next/navigation'
import { cookies, headers } from 'next/headers'
import type { Metadata } from 'next'
import { auth } from '@/auth'
import { getSupabaseAdmin } from '@/lib/supabase'
import { checkClickRateLimit } from '@/lib/rate-limit'
import { sendTelegram } from '@/lib/telegram'
import { linkAnuncioMl } from '@/lib/achadinhos'
import { isLinkOficialMl } from '@/lib/ml-afiliado'

// Redireciona para o anúncio do achadinho no Mercado Livre e registra o clique na tabela PRÓPRIA achadinho_clicks
// (nunca em link_clicks: os achadinhos não entram nas estatísticas das raquetas do catálogo). Mesmo filtro de bots do
// /ir/[slug] (UA, admin/cookie de teste, rate limit por IP, sem sinal humano => não avisa).
export const metadata: Metadata = { robots: { index: false, follow: false } }
export const dynamic = 'force-dynamic'

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
// URL do anúncio (sem tag de afiliado, ver linkAnuncioMl), ou null se o anúncio não for do próprio Mercado Livre.
function destinoMl(url: string): string | null {
  try {
    return /(^|\.)mercadolivre\.com\.br$/.test(new URL(url).hostname) ? linkAnuncioMl(url) : null
  } catch {
    return null
  }
}
const brl = (n: number) => 'R$ ' + n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

// Helpers de GA copiados de /ir/[slug] (mesma lógica; lá não foram tocados). Manter em sincronia se mudar um deles.
// _ga: GA1.X.<a>.<b> — client_id = "<a>.<b>". Sem cookie => UUID (mas o envio exige o cookie, ver abaixo).
function gaClientId(raw: string | undefined): string {
  if (raw) {
    const parts = raw.split('.')
    if (parts.length >= 4) return `${parts[2]}.${parts[3]}`
  }
  return crypto.randomUUID()
}

// _ga_STREAM_ID: GS1.1.<session_id>.<session_number>... (legado) ou GS2.1.s<session_id>$o<session_number>$... (atual).
function gaSessionInfo(raw: string | undefined): { session_id: string; session_number: number } | null {
  if (!raw) return null
  const parts = raw.split('.')
  if (parts.length < 3) return null
  if (parts[0] === 'GS1') {
    if (parts.length < 4) return null
    const session_id = parts[2]
    const session_number = parseInt(parts[3], 10)
    if (!session_id || isNaN(session_number)) return null
    return { session_id, session_number }
  }
  if (parts[0] === 'GS2') {
    const fields = parts[2].split('$')
    const session_id = fields.find(f => f.startsWith('s'))?.slice(1)
    const oField = fields.find(f => f.startsWith('o'))
    const session_number = oField ? parseInt(oField.slice(1), 10) : NaN
    if (!session_id || isNaN(session_number)) return null
    return { session_id, session_number }
  }
  return null
}

// "click_comprar" via Measurement Protocol, igual ao /ir/[slug] + origem="achadinhos" para separar no GA4.
// Com o mesmo client_id/session_id do navegador, o evento cai na sessão da visita (e herda utm/gclid dela).
// Erros são engolidos: nunca podem afetar o redirect.
async function sendGa4ClickEvent(opts: {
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

export default async function IrAchadinhoPage({
  params,
  searchParams,
}: {
  params: Promise<{ item_id: string }>
  searchParams: Promise<{ o?: string }>
}) {
  const [{ item_id }, sp, hdrs, session, cookieStore] = await Promise.all([params, searchParams, headers(), auth(), cookies()])
  if (!/^MLB\d{6,}$/.test(item_id)) notFound()

  const isAdmin = session?.user?.email === process.env.ADMIN_EMAIL
  const ua = hdrs.get('user-agent') ?? ''
  const isBot = /bot|crawler|spider|googlebot|bing|baidu|yandex|facebook|slurp|preview/i.test(ua)
  const isTest = isAdmin || isBot || cookieStore.get('turaquete_test_mode')?.value === '1'

  const rawIp = hdrs.get('x-forwarded-for')?.split(',')[0]?.trim() ?? hdrs.get('x-real-ip') ?? null
  if (!isAdmin && !checkClickRateLimit(rawIp ?? '127.0.0.1')) {
    console.warn(`[rate-limit] blocked achadinho click ip=${rawIp ?? '-'} item=${item_id} ua=${ua.slice(0, 80)}`)
    notFound()
  }

  const sb = getSupabaseAdmin()
  const { data: ach } = await sb
    .from('achadinhos')
    .select('item_id, categoria, name, url, price, regular_price, discount_pct, seller_name, link_oficial')
    .eq('item_id', item_id)
    .maybeSingle()

  // Anúncio que saiu da tabela (card antigo em cache): leva para a lista em vez de dar 404.
  if (!ach) redirect('/achadinhos')

  // Só redireciona para o próprio Mercado Livre (o destino vem sempre do banco, nunca da URL do pedido).
  const destino = destinoMl(String(ach.url))
  if (!destino) redirect('/achadinhos')

  // Cookies do GA: mesmo sinal usado em /ir/[slug]. Sem cookie de GA nem de sessão => tráfego sem origem humana:
  // o clique é gravado (is_test=false), mas não dispara Telegram.
  const streamCookieName = process.env.NEXT_PUBLIC_GA_ID?.replace(/^G-/, '_ga_') ?? null
  const hasGaCookie = !!cookieStore.get('_ga')?.value
  const hasSessionCookie = !!(streamCookieName && cookieStore.get(streamCookieName)?.value)
  const noHumanSignal = !hasGaCookie && !hasSessionCookie
  const clientId = gaClientId(cookieStore.get('_ga')?.value)
  const sessionInfo = gaSessionInfo(streamCookieName ? cookieStore.get(streamCookieName)?.value : undefined)
  const price = ach.price != null && Number(ach.price) > 0 ? Number(ach.price) : null

  const ipHash = rawIp && process.env.IP_HASH_SALT
    ? Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawIp + process.env.IP_HASH_SALT))))
        .map(b => b.toString(16).padStart(2, '0')).join('')
    : null
  const origem = sp.o === 'lista' ? 'lista' : 'home'

  // Link de afiliado só o do Gerador oficial do ML (achadinhos.link_oficial, colado pelo Rodrigo; validado de novo aqui) e só
  // para clique humano: bot ou clique sem sinal humano vai ao anúncio limpo (regra de suspensão: tráfego não orgânico).
  const linkOficial = typeof ach.link_oficial === 'string' && isLinkOficialMl(ach.link_oficial) ? ach.link_oficial : null
  const destinoFinal = linkOficial && !isBot && !noHumanSignal ? linkOficial : destino

  const nCat: Record<string, string> = { raquete: 'raquete (anúncio ML)', overgrip: 'overgrip', bola: 'bolas', raqueteira: 'raqueteira' }
  const texto = [
    '🛍️ <b>Clique em ACHADINHO</b> <i>(Mercado Livre, não é raquete do catálogo)</i>',
    esc(String(ach.name).slice(0, 110)),
    `${nCat[ach.categoria as string] ?? esc(String(ach.categoria))} · ${brl(Number(ach.price))} (ref. ${brl(Number(ach.regular_price))}, −${ach.discount_pct}%)`,
    `via ${origem === 'lista' ? 'página /achadinhos' : 'carrossel da home'}`,
    `<a href="${esc(destino)}">🛒 Ir pro anúncio</a>`,
  ].join('\n')

  await Promise.allSettled([
    sb.from('achadinho_clicks')
      .insert({
        item_id,
        categoria: ach.categoria,
        name: ach.name,
        price: ach.price,
        regular_price: ach.regular_price,
        discount_pct: ach.discount_pct,
        seller_name: ach.seller_name,
        destination_url: destinoFinal,
        origem,
        is_test: isTest,
        referrer: hdrs.get('referer') ?? null,
        user_agent: ua || null,
        ip_hash: ipHash,
        pais: hdrs.get('x-vercel-ip-country') ?? null,
        has_ga_cookie: hasGaCookie,
        has_session_cookie: hasSessionCookie,
      })
      .then(({ error }) => { if (error) console.error('[achadinho_clicks] insert falhou:', error.message) }),
    !isTest && !noHumanSignal
      ? sendTelegram(texto).catch((e: unknown) => console.error('[achadinho] telegram falhou:', e instanceof Error ? e.message : String(e)))
      : Promise.resolve(),
    // Mesma condição do /ir/[slug]: sem teste/bot, com sinal humano e com cookie _ga (client_id real).
    !isTest && !noHumanSignal && hasGaCookie
      ? sendGa4ClickEvent({
          clientId,
          sessionInfo,
          itemId: item_id,
          name: String(ach.name),
          categoria: String(ach.categoria),
          cardOrigem: origem,
          price,
          debug: cookieStore.get('turaquete_ga_debug')?.value === '1',
        }).catch((e: unknown) => console.error('[achadinho] ga4 falhou:', e instanceof Error ? e.message : String(e)))
      : Promise.resolve(),
  ])

  redirect(destinoFinal)
}
