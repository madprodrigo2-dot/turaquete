import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { buscarCandidatos } from '@/lib/achadinhos'
import { analisarFotosDosCandidatos } from '@/lib/achadinhos-imagens'
import { getAchadinhosTop } from '@/lib/achadinhos-home'
import { sendTelegram } from '@/lib/telegram'

// Busca no Mercado Livre (GeckoAPI, tipo plp) os achadinhos de beach tennis (raquetes, overgrips, bolas, raqueteiras)
// com >= 20% de desconto declarado, e guarda os candidatos na tabela `achadinhos`.
// Custo: 1 crédito GeckoAPI por página (48 itens); PAGINAS = 8 => 8 créditos por execução (~60 s com a pausa de 1,2 s).
// Agendado 1x/dia em vercel.json (08:30 UTC). Hobby: 1 execução/dia por cron é compatível.
// Telegram (mesmo padrão do sync-precos): resumo curto após cada corrida e alerta imediato se a corrida falhar ou se
// sobrarem menos de 4 achadinhos elegíveis (com menos que isso a seção da home some).
// ?dry=true  => só devolve os candidatos, não grava nem avisa.   ?paginas=N => sobrescreve o nº de páginas (1 a 10).
export const maxDuration = 120

const PAGINAS = 8   // 8 páginas x 48 itens = 8 créditos GeckoAPI por execução (alimenta o carrossel e a página /achadinhos)
const MINIMO_PARA_EXIBIR = 4   // igual ao de lib/achadinhos-home.ts

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

async function avisar(linhas: string[]) {
  try {
    await sendTelegram(linhas.join('\n'))
  } catch (e) {
    console.error('[achadinhos] telegram falhou:', e instanceof Error ? e.message : String(e))
  }
}

export async function GET(req: NextRequest) {
  if (req.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const geckoKey = process.env.GECKOAPI_KEY
  if (!geckoKey) return NextResponse.json({ error: 'GECKOAPI_KEY não configurada' }, { status: 500 })

  const dry = req.nextUrl.searchParams.get('dry') === 'true'
  const paginas = Math.min(10, Math.max(1, parseInt(req.nextUrl.searchParams.get('paginas') ?? String(PAGINAS), 10) || PAGINAS))

  try {
    return await executar(dry, paginas, geckoKey)
  } catch (e) {
    const motivo = e instanceof Error ? e.message : String(e)
    if (!dry) await avisar(['⛔ <b>Achadinhos: a corrida falhou</b>', '', `Motivo: ${esc(motivo)}`, 'A tabela não foi alterada; os dados de hoje seguem os da última corrida boa.'])
    return NextResponse.json({ error: motivo }, { status: 500 })
  }
}

async function executar(dry: boolean, paginas: number, geckoKey: string) {
  const inicio = new Date().toISOString()
  const r = await buscarCandidatos(geckoKey, paginas)

  const resumo = {
    dry, paginas: r.paginas, creditos: r.creditos, vistos: r.vistos, candidatos: r.candidatos.length,
    descartes: r.descartes, erros: r.erros,
  }
  if (dry) return NextResponse.json({ ...resumo, itens: r.candidatos })

  // Falha na busca (nenhuma página ok): não toca na tabela, para não desativar tudo por um erro do GeckoAPI.
  if (r.paginas === 0) {
    await avisar(['⛔ <b>Achadinhos: nenhuma página lida</b>', '', `Erros: ${esc(r.erros.join(' | ') || 'desconhecido')}`, `Créditos gastos: ${r.creditos}`, 'A tabela não foi alterada.'])
    return NextResponse.json({ ...resumo, gravados: 0 }, { status: 502 })
  }

  const sb = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } })

  const ids = r.candidatos.map(c => c.item_id)
  const { data: existentes, error: selErr } = ids.length
    ? await sb.from('achadinhos').select('*').in('item_id', ids)
    : { data: [], error: null }
  if (selErr) {
    await avisar(['⛔ <b>Achadinhos: erro ao ler a tabela</b>', '', esc(selErr.message), `Créditos gastos: ${r.creditos}`])
    return NextResponse.json({ ...resumo, error: `tabela achadinhos: ${selErr.message} (migração aplicada?)` }, { status: 500 })
  }

  const mapa = new Map((existentes ?? []).map(e => [e.item_id as string, e]))

  // Hash do conteúdo da foto (regra A de achadinhos-similares): só baixa as fotos novas ou trocadas.
  const conhecidas = new Map((existentes ?? []).map(e => [
    e.item_id as string,
    { image_url: (e.image_url as string | null) ?? null, image_hash: (e.image_hash as string | null) ?? null, image_sig: (e.image_sig as string | null) ?? null },
  ]))
  const fotos = await analisarFotosDosCandidatos(r.candidatos, conhecidas)
  const hashesNovos = [...fotos.entries()].filter(([id, f]) => f.hash && conhecidas.get(id)?.image_hash !== f.hash).length

  const linhas = r.candidatos.map(c => {
    const ex = mapa.get(c.item_id)
    const f = fotos.get(c.item_id)
    return {
      ...c,
      image_hash: f?.hash ?? (ex?.image_hash as string | null) ?? null,
      image_sig: f?.sig ?? (ex?.image_sig as string | null) ?? null,
      first_seen_at: ex?.first_seen_at ?? inicio,
      first_seen_price: ex?.first_seen_price ?? c.price,
      seen_count: (ex?.seen_count ?? 0) + 1,
      last_seen_at: inicio,
      ativo: true,
    }
  })

  let gravados = 0
  let semColunaHash = false   // migração image_hash/image_sig ainda não aplicada: grava sem as colunas de foto
  for (let i = 0; i < linhas.length; i += 100) {
    const lote = linhas.slice(i, i + 100)
    const semHash = () => lote.map(l => { const { image_hash: _h, image_sig: _s, ...resto } = l; void _h; void _s; return resto })
    let { error } = await sb.from('achadinhos').upsert(semColunaHash ? semHash() : lote, { onConflict: 'item_id' })
    if (error && !semColunaHash && /image_hash|image_sig/.test(error.message)) {
      semColunaHash = true
      ;({ error } = await sb.from('achadinhos').upsert(semHash(), { onConflict: 'item_id' }))
    }
    if (error) {
      await avisar(['⛔ <b>Achadinhos: erro ao gravar</b>', '', esc(error.message), `Gravados antes do erro: ${gravados}`, `Créditos gastos: ${r.creditos}`])
      return NextResponse.json({ ...resumo, gravados, error: error.message }, { status: 500 })
    }
    gravados += linhas.slice(i, i + 100).length
  }

  // Só desativa os que sumiram se TODAS as páginas pedidas foram lidas sem erro.
  let desativados = 0
  if (r.erros.length === 0 && r.paginas === paginas) {
    const { data: off } = await sb.from('achadinhos').update({ ativo: false }).lt('last_seen_at', inicio).eq('ativo', true).select('item_id')
    desativados = off?.length ?? 0
  }

  // Quantos entram no carrossel da home (sem o que já está no catálogo, máx. 2 por marca, top 20).
  const top = await getAchadinhosTop()
  const elegiveis = top.length
  const sumiu = elegiveis < MINIMO_PARA_EXIBIR
  const parcial = r.erros.length > 0 || r.paginas < paginas

  const cab = sumiu
    ? `⚠️ <b>Achadinhos: só ${elegiveis} elegíveis, a seção some da home</b>`
    : parcial
      ? '⚠️ <b>Achadinhos: corrida parcial</b>'
      : `✅ <b>Achadinhos — ${new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' })}</b>`
  const linhasMsg = [cab, '']
  linhasMsg.push(`🔎 ${r.candidatos.length} candidatos (${r.vistos} anúncios vistos em ${r.paginas}/${paginas} páginas) · 💳 ${r.creditos} créditos`)
  linhasMsg.push(`🏆 ${elegiveis} no carrossel da home${sumiu ? ` (mínimo ${MINIMO_PARA_EXIBIR})` : ''}`)
  linhasMsg.push(`📦 ${gravados} gravados · ${desativados} desativados`)
  if (top[0]) linhasMsg.push(`Maior desconto: −${top[0].discount_pct}% ${esc(top[0].name.slice(0, 60))}`)
  linhasMsg.push(semColunaHash ? '⚠️ coluna image_hash/image_sig ausente (rodar as migrações 20261203_achadinhos_image_hash.sql e 20261204_achadinhos_image_sig.sql)' : `🖼️ ${hashesNovos} fotos novas hasheadas`)
  if (r.erros.length) linhasMsg.push('', `Erros: ${esc(r.erros.join(' | '))}`)
  await avisar(linhasMsg)

  return NextResponse.json({ ...resumo, gravados, desativados, elegiveis })
}
