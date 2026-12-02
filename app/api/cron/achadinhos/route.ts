import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { buscarCandidatos } from '@/lib/achadinhos'

// Busca no Mercado Livre (GeckoAPI, tipo plp) os achadinhos de beach tennis (raquetes, overgrips, bolas, raqueteiras)
// com >= 20% de desconto declarado, e guarda os candidatos na tabela `achadinhos`.
// Custo: 1 crédito GeckoAPI por página (48 itens); PAGINAS = 3 => 3 créditos por execução.
// Ainda NÃO está agendado em vercel.json (aguarda a migração da tabela e a aprovação do preview).
// ?dry=true  => só devolve os candidatos, não grava nada.   ?paginas=N => sobrescreve o nº de páginas (1 a 6).
// Hobby: 1 execução/dia por cron é compatível; 2x/dia exigiria Pro (o projeto está no Pro).
export const maxDuration = 120

const PAGINAS = 3

export async function GET(req: NextRequest) {
  if (req.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const geckoKey = process.env.GECKOAPI_KEY
  if (!geckoKey) return NextResponse.json({ error: 'GECKOAPI_KEY não configurada' }, { status: 500 })

  const dry = req.nextUrl.searchParams.get('dry') === 'true'
  const paginas = Math.min(6, Math.max(1, parseInt(req.nextUrl.searchParams.get('paginas') ?? String(PAGINAS), 10) || PAGINAS))

  const inicio = new Date().toISOString()
  const r = await buscarCandidatos(geckoKey, paginas)

  const resumo = {
    dry, paginas: r.paginas, creditos: r.creditos, vistos: r.vistos, candidatos: r.candidatos.length,
    descartes: r.descartes, erros: r.erros,
  }
  if (dry) return NextResponse.json({ ...resumo, itens: r.candidatos })
  // Falha na busca (nenhuma página ok): não toca na tabela, para não desativar tudo por um erro do GeckoAPI.
  if (r.paginas === 0) return NextResponse.json({ ...resumo, gravados: 0 }, { status: 502 })

  const sb = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } })

  const ids = r.candidatos.map(c => c.item_id)
  const { data: existentes, error: selErr } = ids.length
    ? await sb.from('achadinhos').select('item_id, first_seen_at, first_seen_price, seen_count').in('item_id', ids)
    : { data: [], error: null }
  if (selErr) return NextResponse.json({ ...resumo, error: `tabela achadinhos: ${selErr.message} (migração aplicada?)` }, { status: 500 })

  const mapa = new Map((existentes ?? []).map(e => [e.item_id as string, e]))
  const linhas = r.candidatos.map(c => {
    const ex = mapa.get(c.item_id)
    return {
      ...c,
      first_seen_at: ex?.first_seen_at ?? inicio,
      first_seen_price: ex?.first_seen_price ?? c.price,
      seen_count: (ex?.seen_count ?? 0) + 1,
      last_seen_at: inicio,
      ativo: true,
    }
  })

  let gravados = 0
  for (let i = 0; i < linhas.length; i += 100) {
    const { error } = await sb.from('achadinhos').upsert(linhas.slice(i, i + 100), { onConflict: 'item_id' })
    if (error) return NextResponse.json({ ...resumo, gravados, error: error.message }, { status: 500 })
    gravados += linhas.slice(i, i + 100).length
  }

  // Só desativa os que sumiram se TODAS as páginas pedidas foram lidas sem erro.
  let desativados = 0
  if (r.erros.length === 0 && r.paginas === paginas) {
    const { data: off } = await sb.from('achadinhos').update({ ativo: false }).lt('last_seen_at', inicio).eq('ativo', true).select('item_id')
    desativados = off?.length ?? 0
  }
  return NextResponse.json({ ...resumo, gravados, desativados })
}
