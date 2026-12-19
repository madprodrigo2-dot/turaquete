import { redirect, notFound } from 'next/navigation'
import { cookies, headers } from 'next/headers'
import type { Metadata } from 'next'
import { auth } from '@/auth'
import { registrarCliqueRaquete } from '@/lib/cliques'

// Rota antiga do botão de compra. Desde 2026-12-19 os botões apontam direto ao destino (components/BuyLink + /api/click);
// esta rota continua viva para URLs antigas (indexadas, em cache, compartilhadas): registra o clique e redireciona.
// Robô ou clique sem sinal humano nunca vai ao link de afiliado (ver lib/cliques.ts). Bloqueada em robots.txt.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
}
export const dynamic = 'force-dynamic'

export default async function IrPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ s?: string }>
}) {
  const [{ slug }, sp, hdrs, session, cookieStore] = await Promise.all([params, searchParams, headers(), auth(), cookies()])
  const r = await registrarCliqueRaquete(
    { headers: hdrs, cookie: n => cookieStore.get(n)?.value, isAdmin: session?.user?.email === process.env.ADMIN_EMAIL },
    slug,
    sp.s ?? null,
  )
  if (!r.ok) notFound()
  redirect(r.destino)
}
