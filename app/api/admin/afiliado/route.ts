import { auth } from '@/auth'
import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { validarLinkOficial, normalizarUrlProdutoMl } from '@/lib/ml-afiliado'

function getAdmin() {
  return createClient(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  )
}

// affiliate_url: só o link curto do Gerador de link oficial do ML (regras do programa ML Afiliados; ver lib/ml-afiliado.ts).
// ml_url: URL do anúncio em mercadolivre.com.br (matt_* removidos), usada pelo sync de preços. Campo ausente = não muda.
export async function PATCH(req: Request) {
  const session = await auth()
  if (session?.user?.email !== process.env.ADMIN_EMAIL) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  let body: unknown
  try { body = await req.json() } catch {
    return NextResponse.json({ error: 'Body inválido' }, { status: 400 })
  }

  const { id, affiliate_url, ml_url } = body as { id?: unknown; affiliate_url?: unknown; ml_url?: unknown }

  if (typeof id !== 'number') {
    return NextResponse.json({ error: 'id deve ser número' }, { status: 400 })
  }

  const update: { affiliate_url?: string | null; ml_url?: string | null } = {}

  if (affiliate_url !== undefined) {
    const url = typeof affiliate_url === 'string' ? affiliate_url.trim() : ''
    const erro = validarLinkOficial(url)
    if (erro) return NextResponse.json({ error: erro }, { status: 400 })
    update.affiliate_url = url || null
  }

  if (ml_url !== undefined) {
    const r = normalizarUrlProdutoMl(typeof ml_url === 'string' ? ml_url : null)
    if (!r.ok) return NextResponse.json({ error: r.erro }, { status: 400 })
    update.ml_url = r.url
  }

  if (Object.keys(update).length === 0) {
    return NextResponse.json({ error: 'Nada para atualizar' }, { status: 400 })
  }

  const { error } = await getAdmin()
    .from('rackets')
    .update(update)
    .eq('id', id)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ ok: true, ...update })
}
