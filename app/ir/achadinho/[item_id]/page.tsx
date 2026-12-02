import { redirect, notFound } from 'next/navigation'
import { cookies, headers } from 'next/headers'
import type { Metadata } from 'next'
import { auth } from '@/auth'
import { getSupabaseAdmin } from '@/lib/supabase'
import { checkClickRateLimit } from '@/lib/rate-limit'
import { sendTelegram } from '@/lib/telegram'
import { linkAfiliado } from '@/lib/achadinhos'

// Redireciona para o anúncio do achadinho no Mercado Livre e registra o clique na tabela PRÓPRIA achadinho_clicks
// (nunca em link_clicks: os achadinhos não entram nas estatísticas das raquetas do catálogo). Mesmo filtro de bots do
// /ir/[slug] (UA, admin/cookie de teste, rate limit por IP, sem sinal humano => não avisa).
export const metadata: Metadata = { robots: { index: false, follow: false } }
export const dynamic = 'force-dynamic'

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
// URL de destino com a tag de afiliado, ou null se o anúncio não for do próprio Mercado Livre.
function destinoMl(url: string): string | null {
  try {
    return /(^|\.)mercadolivre\.com\.br$/.test(new URL(url).hostname) ? linkAfiliado(url) : null
  } catch {
    return null
  }
}
const brl = (n: number) => 'R$ ' + n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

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
    .select('item_id, categoria, name, url, price, regular_price, discount_pct, seller_name')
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

  const ipHash = rawIp && process.env.IP_HASH_SALT
    ? Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawIp + process.env.IP_HASH_SALT))))
        .map(b => b.toString(16).padStart(2, '0')).join('')
    : null
  const origem = sp.o === 'lista' ? 'lista' : 'home'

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
        destination_url: destino,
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
  ])

  redirect(destino)
}
