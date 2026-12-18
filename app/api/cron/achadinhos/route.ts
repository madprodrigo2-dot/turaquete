import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { buscarCandidatos } from '@/lib/achadinhos'
import { analisarFotosDosCandidatos } from '@/lib/achadinhos-imagens'
import { verificarFichas } from '@/lib/achadinhos-ficha'
import { criarMatcherMarcas, passaFiltroMarca } from '@/lib/achadinhos-marcas'
import { getAchadinhosTop, alvoDeReviews } from '@/lib/achadinhos-home'
import { atualizarVitrine, type ResumoVitrine } from '@/lib/achadinhos-vitrine'
import { atualizarReviews, type ResumoReviews } from '@/lib/achadinhos-reviews'
import { sendTelegram } from '@/lib/telegram'
import { haFixos, refrescarFixos } from '@/lib/achadinhos-fixos'

// Busca no Mercado Livre (GeckoAPI, tipo plp) os achadinhos de beach tennis (raquetes, overgrips, bolas, raqueteiras)
// com >= 20% de desconto declarado, e guarda os candidatos na tabela `achadinhos`.
// Custo: 1 crédito GeckoAPI por página (48 itens); PAGINAS = 8 => 8 créditos por execução (~60 s com a pausa de 1,2 s).
// Agendado 2x/dia em vercel.json (08:30 UTC = 05:30 BRT e 21:00 UTC = 18:00 BRT; duas entradas, cada uma 1x/dia, compatível com o Hobby).
// Custo por corrida: 8 créditos (páginas) + 0 a 25 (fichas novas de marcas não confiáveis, só anúncios ainda não verificados): ~8-10 no dia a dia, teto 33.
// + opiniões do ML (lib/achadinhos-reviews.ts): 1 crédito por achadinho candidato (os da vitrine, depois acessórios, depois
//   raquetes mais perto de entrar; ver alvoDeReviews) sem opiniões ou com mais de 15 dias (erro: 1 dia), máx. 40 por corrida. Não começa consulta nova depois de t0 + 225 s.
// + vitrine curada (lib/achadinhos-vitrine.ts): escolhe até 6 raquetes, 12 raqueteiras, 9 grips e 9 bolas e escreve até 10 frases da Tury
//   (Claude Haiku, validadas contra os fatos) por corrida. Se falhar, a vitrine anterior fica e o Telegram avisa.
// Telegram (mesmo padrão do sync-precos): resumo curto após cada corrida e alerta imediato se a corrida falhar ou se
// sobrarem menos de 4 achadinhos elegíveis (com menos que isso a seção da home some).
// ?dry=true  => só devolve os candidatos, não grava nem avisa.   ?paginas=N => sobrescreve o nº de páginas (1 a 10).
//
// MODO FIXO (desde 2026-12-18, achadinhos.fixo = true em algum item; ver lib/achadinhos-fixos.ts): NÃO busca nem ranqueia
// anúncios. Só refresca preço/disponibilidade dos fixos (1 crédito por item, máx. 1x/dia cada), as opiniões deles e as frases
// da Tury. Telegram só em alerta (pedido do Rodrigo): corrida falhou, um fixo ficou indisponível, ou sobrou menos de 4.
export const maxDuration = 300

const PAGINAS = 8   // 8 páginas x 48 itens = 8 créditos GeckoAPI por execução (alimenta o carrossel e a página /achadinhos)
const MINIMO_PARA_EXIBIR = 4   // igual ao de lib/achadinhos-home.ts
const REVIEWS_POR_CORRIDA = 40
const REVIEWS_ATE_MS = 225_000   // de maxDuration 300 s: sobra para a vitrine (frases da Tury), o top e o Telegram
const BLURBS_ATE_MS = 270_000    // não começa frase nova da Tury depois disto (cada uma leva ~1-3 s; máx. 10 por corrida)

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

function fichaCampos(f: import('@/lib/achadinhos-ficha').ResultadoFicha | undefined, quando: string) {
  return f ? { ficha_ok: f.ok, ficha_motivo: f.motivo, ficha_esp_mm: f.esp_mm, ficha_peso_g: f.peso_g, ficha_comp_cm: f.comp_cm, ficha_checked_at: quando } : {}
}

async function executarFixos(sb: import('@supabase/supabase-js').SupabaseClient, geckoKey: string, t0: number) {
  const fixos = await refrescarFixos(sb, geckoKey, { hasta: t0 + REVIEWS_ATE_MS - 60_000 })

  let reviews: ResumoReviews | null = null
  try {
    const { data: exib } = await sb.from('achadinhos').select('item_id, url, discount_pct, categoria, is_official_store, is_full, seen_count, vitrine_secao').eq('fixo', true).eq('ativo', true)
    const alvo = (exib ?? []).map(e => ({ item_id: e.item_id as string, url: e.url as string, discount_pct: Number(e.discount_pct), entra: true, prioridade: 3 }))
    reviews = await atualizarReviews(sb, alvo, geckoKey, { limite: REVIEWS_POR_CORRIDA, pausaMs: 1200, hasta: t0 + REVIEWS_ATE_MS })
  } catch (e) {
    console.error('[achadinhos] reviews (fixos) falhou:', e instanceof Error ? e.message : String(e))
  }

  let vitrine: ResumoVitrine | null = null
  let vitrineErro: string | null = null
  try {
    vitrine = await atualizarVitrine(sb, { hasta: t0 + BLURBS_ATE_MS })
  } catch (e) {
    vitrineErro = e instanceof Error ? e.message : String(e)
    console.error('[achadinhos] vitrine (fixos) falhou:', vitrineErro)
  }
  const naVitrine = vitrine ? vitrine.porSecao.raquete + vitrine.porSecao.raqueteira + vitrine.porSecao.overgrip + vitrine.porSecao.bola : null

  // Sem resumo de rotina: só alerta.
  const alertas: string[] = []
  if (fixos.sumiram.length) alertas.push(`🚫 ${fixos.sumiram.length} achadinho(s) fixo(s) indisponível(is) no ML, fora da vitrine até voltar:`, ...fixos.sumiram.map(n => `• ${esc(n.slice(0, 80))}`))
  if (fixos.erros > 0 && fixos.erros === fixos.consultados) alertas.push(`⚠️ refresco dos fixos: as ${fixos.erros} consultas ao GeckoAPI falharam (preços não atualizados)`)
  if (vitrineErro) alertas.push(`⛔ vitrine: falhou, ficou a anterior (${esc(vitrineErro.slice(0, 120))})`)
  if (naVitrine != null && naVitrine < MINIMO_PARA_EXIBIR) alertas.push(`⚠️ só ${naVitrine} achadinhos fixos disponíveis: a seção some da home`)
  if (alertas.length) {
    if (fixos.voltaram.length) alertas.push('', `✅ voltaram: ${fixos.voltaram.map(n => esc(n.slice(0, 60))).join(', ')}`)
    await avisar(['⚠️ <b>Achadinhos fixos</b>', '', ...alertas])
  }

  return NextResponse.json({ modo: 'fixo', fixos, reviews, vitrine: vitrine && { porSecao: vitrine.porSecao, entraram: vitrine.entraram, sairam: vitrine.sairam, blurbs: vitrine.blurbs }, vitrineErro })
}

async function executar(dry: boolean, paginas: number, geckoKey: string) {
  const t0 = Date.now()
  const inicio = new Date().toISOString()
  {
    const sbFixo = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } })
    if (await haFixos(sbFixo)) {
      if (dry) {
        const { data } = await sbFixo.from('achadinhos').select('item_id, name, ativo, price, fixo_sync_at, fixo_sync_status').eq('fixo', true).order('fixo_rank')
        return NextResponse.json({ modo: 'fixo', dry: true, itens: data ?? [] })
      }
      return executarFixos(sbFixo, geckoKey, t0)
    }
  }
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

  // Raquetes só de marcas do catálogo (tabela brands). Se a leitura das marcas falhar, não filtra (e avisa) em vez de zerar os achadinhos.
  const { data: marcasCat, error: marcasErr } = await sb.from('brands').select('name,slug')
  const matcher = marcasErr || !marcasCat?.length ? null : criarMatcherMarcas(marcasCat)
  const antesMarca = r.candidatos.length
  if (matcher) r.candidatos = r.candidatos.filter(c => passaFiltroMarca(c, matcher))
  const foraDeMarca = antesMarca - r.candidatos.length

  const ids = r.candidatos.map(c => c.item_id)
  const { data: existentes, error: selErr } = ids.length
    ? await sb.from('achadinhos').select('*').in('item_id', ids)
    : { data: [], error: null }
  if (selErr) {
    await avisar(['⛔ <b>Achadinhos: erro ao ler a tabela</b>', '', esc(selErr.message), `Créditos gastos: ${r.creditos}`])
    return NextResponse.json({ ...resumo, error: `tabela achadinhos: ${selErr.message} (migração aplicada?)` }, { status: 500 })
  }

  const mapa = new Map((existentes ?? []).map(e => [e.item_id as string, e]))

  // Ficha do anúncio (marcas não confiáveis): descarta pádel/infantil/brinquedo que se passa por beach tennis. Só roda se a migração
  // das colunas ficha_* estiver aplicada (senão não há onde guardar o resultado e a consulta se repetiria todo dia).
  const colunasFicha = (existentes ?? []).length === 0 || (existentes ?? []).some(e => 'ficha_ok' in e)
  const jaFicha = new Map((existentes ?? []).map(e => [e.item_id as string, (e.ficha_ok as boolean | null) ?? null]))
  const ficha = colunasFicha
    ? await verificarFichas(r.candidatos, jaFicha, geckoKey, { hasta: t0 + 170_000 })   // 170 s de 300: sobra para fotos, gravação e Telegram
    : { novos: new Map<string, import('@/lib/achadinhos-ficha').ResultadoFicha>(), pendentes: [] as string[], falhas: 0 }
  const reprovados = r.candidatos.filter(c => ficha.novos.get(c.item_id)?.ok === false || jaFicha.get(c.item_id) === false)
  const reprovadosIds = new Set(reprovados.map(c => c.item_id))
  const pendentesIds = new Set(ficha.pendentes)   // acima do limite de consultas desta corrida: ficam para a próxima
  r.candidatos = r.candidatos.filter(c => !pendentesIds.has(c.item_id))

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
      ...fichaCampos(ficha.novos.get(c.item_id), inicio),
      first_seen_at: ex?.first_seen_at ?? inicio,
      first_seen_price: ex?.first_seen_price ?? c.price,
      seen_count: (ex?.seen_count ?? 0) + 1,
      last_seen_at: inicio,
      ativo: !reprovadosIds.has(c.item_id),
    }
  })

  let gravados = 0
  let semColunaHash = false   // migração image_hash/image_sig ainda não aplicada: grava sem as colunas de foto
  for (let i = 0; i < linhas.length; i += 100) {
    const lote = linhas.slice(i, i + 100)
    const semHash = () => lote.map(l => { const { image_hash: _h, image_sig: _s, ficha_ok: _a, ficha_motivo: _b, ficha_esp_mm: _c, ficha_peso_g: _d, ficha_comp_cm: _e, ficha_checked_at: _f, ...resto } = l as Record<string, unknown>; void [_h, _s, _a, _b, _c, _d, _e, _f]; return resto })
    let { error } = await sb.from('achadinhos').upsert(semColunaHash ? semHash() : lote, { onConflict: 'item_id' })
    if (error && !semColunaHash && /image_hash|image_sig|ficha_/.test(error.message)) {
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

  // Opiniões do ML dos achadinhos exibíveis (ativos e com desconto >= 30%) que precisam de refresco. Se falhar, não derruba a corrida.
  let reviews: ResumoReviews | null = null
  try {
    const { data: exib } = await sb.from('achadinhos').select('item_id, url, discount_pct, categoria, is_official_store, is_full, seen_count, vitrine_secao').eq('ativo', true).gte('last_seen_at', inicio)
    const alvo = (exib ?? []).map(e => ({ item_id: e.item_id as string, url: e.url as string, discount_pct: Number(e.discount_pct), ...alvoDeReviews({ categoria: e.categoria as string, discount_pct: Number(e.discount_pct), is_official_store: e.is_official_store, is_full: e.is_full, seen_count: e.seen_count, vitrine_secao: e.vitrine_secao }) })).filter(e => e.entra)
    reviews = await atualizarReviews(sb, alvo, geckoKey, { limite: REVIEWS_POR_CORRIDA, pausaMs: 1200, hasta: t0 + REVIEWS_ATE_MS })
  } catch (e) {
    console.error('[achadinhos] reviews falhou:', e instanceof Error ? e.message : String(e))
  }

  // Vitrine curada. Fail-safe: se o cálculo/gravação falhar, a vitrine anterior continua (a tela lê o que está gravado).
  let vitrine: ResumoVitrine | null = null
  let vitrineErro: string | null = null
  try {
    vitrine = await atualizarVitrine(sb, { hasta: t0 + BLURBS_ATE_MS })
  } catch (e) {
    vitrineErro = e instanceof Error ? e.message : String(e)
    console.error('[achadinhos] vitrine falhou:', vitrineErro)
  }

  // Quantos entram no carrossel da home (a vitrine; se ela tiver menos de 4, o ranking antigo por desconto).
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
  linhasMsg.push(!reviews ? '⚠️ opiniões do ML: a etapa falhou nesta corrida' : reviews.erroGravar ? `⚠️ opiniões do ML: erro na tabela achadinho_reviews (${esc(reviews.erroGravar.slice(0, 120))})` : `⭐ opiniões do ML: ${reviews.consultados} consultadas (${reviews.ok} ok, ${reviews.vazio} sem opiniões, ${reviews.erro} erro) · 💳 ${reviews.creditos} créditos${reviews.pendentes ? ` · ${reviews.pendentes} para a próxima` : ''}`)
  linhasMsg.push(`🏆 ${elegiveis} no carrossel da home${sumiu ? ` (mínimo ${MINIMO_PARA_EXIBIR})` : ''}`)
  if (vitrineErro) linhasMsg.push(`⛔ vitrine: falhou, ficou a anterior (${esc(vitrineErro.slice(0, 120))})`)
  else if (vitrine) {
    const tot = vitrine.porSecao.raquete + vitrine.porSecao.raqueteira + vitrine.porSecao.overgrip + vitrine.porSecao.bola
    linhasMsg.push(`🛍️ vitrine: ${vitrine.porSecao.raquete} raquetes, ${vitrine.porSecao.raqueteira} raqueteiras, ${vitrine.porSecao.overgrip} grips, ${vitrine.porSecao.bola} bolas${tot < MINIMO_PARA_EXIBIR ? ' (abaixo do mínimo: a tela usa o ranking por desconto)' : ''} · +${vitrine.entraram} entraram, −${vitrine.sairam} saíram`)
    linhasMsg.push(`✍️ frases da Tury: ${vitrine.blurbs.gerados} escritas, ${vitrine.blurbs.falhas} rejeitadas${vitrine.blurbs.pendentes ? `, ${vitrine.blurbs.pendentes} para a próxima` : ''}`)
  }
  linhasMsg.push(`📦 ${gravados} gravados · ${desativados} desativados`)
  if (top[0]) linhasMsg.push(`Maior desconto: −${top[0].discount_pct}% ${esc(top[0].name.slice(0, 60))}`)
  linhasMsg.push(matcher ? `🏷️ ${foraDeMarca} raquetes fora do catálogo de marcas (${matcher.total} marcas)` : '⚠️ não li a tabela brands: filtro de marca INATIVO nesta corrida')
  linhasMsg.push(!colunasFicha ? '⚠️ colunas ficha_* ausentes: filtro de ficha INATIVO (rodar 20261205_achadinhos_ficha.sql)' : `🧾 fichas: ${ficha.novos.size} verificadas, ${reprovados.length} reprovadas (outro esporte/infantil)${ficha.pendentes.length ? `, ${ficha.pendentes.length} pendentes` : ''}${ficha.falhas ? `, ${ficha.falhas} falhas` : ''}`)
  linhasMsg.push(semColunaHash ? '⚠️ coluna image_hash/image_sig ausente (rodar as migrações 20261203_achadinhos_image_hash.sql e 20261204_achadinhos_image_sig.sql)' : `🖼️ ${hashesNovos} fotos novas hasheadas`)
  if (r.erros.length) linhasMsg.push('', `Erros: ${esc(r.erros.join(' | '))}`)
  await avisar(linhasMsg)

  return NextResponse.json({ ...resumo, gravados, desativados, elegiveis, reviews, vitrine: vitrine && { porSecao: vitrine.porSecao, cortes: vitrine.cortes, entraram: vitrine.entraram, sairam: vitrine.sairam, blurbs: vitrine.blurbs }, vitrineErro })
}
