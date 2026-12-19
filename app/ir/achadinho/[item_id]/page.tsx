import { redirect, notFound } from 'next/navigation'
import { cookies, headers } from 'next/headers'
import type { Metadata } from 'next'
import { auth } from '@/auth'
import { registrarCliqueAchadinho } from '@/lib/cliques'

// Rota antiga do botão dos achadinhos. Desde 2026-12-19 os cartões apontam direto ao anúncio (components/BuyLink +
// /api/click); esta rota continua viva para URLs antigas: registra o clique em achadinho_clicks e redireciona.
// Link oficial do Gerador só para clique humano; robô ou sem sinal humano vai ao anúncio limpo (ver lib/cliques.ts).
export const metadata: Metadata = { robots: { index: false, follow: false } }
export const dynamic = 'force-dynamic'

export default async function IrAchadinhoPage({
  params,
  searchParams,
}: {
  params: Promise<{ item_id: string }>
  searchParams: Promise<{ o?: string }>
}) {
  const [{ item_id }, sp, hdrs, session, cookieStore] = await Promise.all([params, searchParams, headers(), auth(), cookies()])
  const r = await registrarCliqueAchadinho(
    { headers: hdrs, cookie: n => cookieStore.get(n)?.value, isAdmin: session?.user?.email === process.env.ADMIN_EMAIL },
    item_id,
    sp.o ?? null,
  )
  if (!r.ok) {
    if (r.motivo === 'rate_limit') notFound()
    // Anúncio que saiu da tabela ou não é do ML (cartão antigo em cache): leva para a lista em vez de dar 404.
    redirect('/achadinhos')
  }
  redirect(r.destino)
}
