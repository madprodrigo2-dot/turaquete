import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { auth } from '@/auth'
import { registrarCliqueRaquete, registrarCliqueAchadinho } from '@/lib/cliques'

// Registro do clique de compra enviado por beacon pelo BuyLink (o botão já leva direto ao destino; aqui não há redirect).
// Corpo: { kind: 'raquete', slug, s?, h? } ou { kind: 'achadinho', item_id, o?, h? } (h=false: clique por script, foi ao limpo). Mesmas regras de bot/teste/rate limit do
// antigo /ir (lib/cliques.ts). Sempre responde 204 para o navegador não tentar de novo.
export async function POST(req: NextRequest) {
  let body: Record<string, unknown> = {}
  try {
    body = JSON.parse(await req.text()) as Record<string, unknown>
  } catch {
    return new NextResponse(null, { status: 204 })
  }
  const [session, cookieStore] = await Promise.all([auth(), cookies()])
  const ctx = { headers: req.headers, cookie: (n: string) => cookieStore.get(n)?.value, isAdmin: session?.user?.email === process.env.ADMIN_EMAIL }
  const str = (v: unknown) => (typeof v === 'string' && v.length > 0 && v.length <= 200 ? v : null)

  try {
    if (body.kind === 'raquete' && str(body.slug)) {
      await registrarCliqueRaquete(ctx, str(body.slug)!, str(body.s), body.h !== false)
    } else if (body.kind === 'achadinho' && str(body.item_id)) {
      await registrarCliqueAchadinho(ctx, str(body.item_id)!, str(body.o), body.h !== false)
    }
  } catch (e) {
    console.error('[api/click]', e instanceof Error ? e.message : String(e))
  }
  return new NextResponse(null, { status: 204 })
}
