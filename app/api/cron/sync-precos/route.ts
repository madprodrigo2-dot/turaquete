import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { sendTelegram } from '@/lib/telegram'

export const dynamic    = 'force-dynamic'
// DEPENDE DO PLANO PRO: maxDuration 800 s (~13 min) é o teto do Pro com Fluid Compute.
// Se voltar ao Hobby: o teto cai para 300 s. Reverter assim: maxDuration = 300, BUDGET_MS = 200_000 e
// CHUNK_SIZE = 25 (o valor antigo; ~7 s/raquete => ~3 min por execução), o que faz o job cobrir o
// catálogo em mais execuções (cada execução pega as raquetes com price_updated_at mais antigo, então o catálogo se completa ao longo dos dias).
// Ver "Dependências do plano Vercel" no CLAUDE.md.
export const maxDuration = 800

const GECKO_URL          = 'https://api.geckoapi.com.br/v1/extract'
const DELAY_MS           = 1200
const RETRY_DELAYS_MS    = [2000, 4000, 6000] // só para 429
const CHUNK_SIZE         = 60       // ~7s/raquete (1,2s de pausa + ~5-6s do GeckoAPI) => ~7 min
const BUDGET_MS          = 600_000  // 200s de margem antes do kill de 800s do Vercel
const TEN_DAYS_MS        = 10 * 24 * 60 * 60 * 1000 // janela de elegibilidade
// Rotação: ~236 raquetes no pool / 60 por dia => ~4 dias por ciclo (era ~9,4 com 25/dia).
// Se o total passar de ~600 raquetes, o ciclo estica além de 10 dias e a janela
// precisa subir junto — senão as raquetes do fim do ciclo nunca sincronizam.
// Se o Telegram mostrar salto de gecko_429 / error_429, baixar CHUNK_SIZE (era 25).

function stripParams(url: string): string {
  try { const u = new URL(url); return u.origin + u.pathname } catch { return url }
}

function isSpecificMlUrl(url: string | null): boolean {
  if (!url) return false
  return (
    url.includes('/up/MLBU') ||
    url.includes('/p/MLB')   ||
    url.includes('produto.mercadolivre.com.br/MLB')
  )
}

function extractPrice(body: unknown): number | null {
  if (!body || typeof body !== 'object') return null
  const b = body as Record<string, unknown>
  if (typeof b.price === 'number' && b.price > 0) return b.price
  if (b.data && typeof b.data === 'object') {
    const d = b.data as Record<string, unknown>
    if (typeof d.price === 'number' && d.price > 0) return d.price
  }
  return null
}

function extractSeller(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null
  const b = body as Record<string, unknown>
  if (typeof b.sellerName === 'string' && b.sellerName.trim()) return b.sellerName.trim()
  if (b.data && typeof b.data === 'object') {
    const d = b.data as Record<string, unknown>
    if (typeof d.sellerName === 'string' && d.sellerName.trim()) return d.sellerName.trim()
  }
  return null
}

function extractStringField(body: unknown, field: string): string | null {
  if (!body || typeof body !== 'object') return null
  const b = body as Record<string, unknown>
  if (typeof b[field] === 'string' && (b[field] as string).trim()) return (b[field] as string).trim()
  if (b.data && typeof b.data === 'object') {
    const d = b.data as Record<string, unknown>
    if (typeof d[field] === 'string' && (d[field] as string).trim()) return (d[field] as string).trim()
  }
  return null
}

// Linha do historico de precos (tabela price_history): so campos que o GeckoAPI ja devolve; ausente = null.
function buildHistoryRow(racketId: number, affiliateUrl: string, price: number, body: unknown) {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const d = (b.data && typeof b.data === 'object' ? b.data : b) as Record<string, unknown>
  const redirect = (d.redirect && typeof d.redirect === 'object' ? d.redirect : {}) as Record<string, unknown>
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
  const bool = (v: unknown) => (typeof v === 'boolean' ? v : null)
  return {
    racket_id:       racketId,
    price,
    regular_price:   num(d.regularPrice),
    discount_pct:    num(d.discountPercentage),
    item_id:         str(d.itemId),
    user_product_id: str(d.userProductId),
    affiliate_url:   affiliateUrl,
    seller_name:     str(d.sellerName),
    availability:    str(d.availability),
    stock_quantity:  num(d.stockQuantity),
    offer_changed:   bool(redirect.offerChanged),
    product_changed: bool(redirect.productChanged),
    source:          'geckoapi',
  }
}

function delay(ms: number) { return new Promise(r => setTimeout(r, ms)) }

async function fetchGecko(
  cleanUrl: string,
  geckoKey: string,
): Promise<{ ok: boolean; status: number; body: unknown; retries: number; credits: number }> {
  let retries = 0
  for (let attempt = 0; attempt < 1 + RETRY_DELAYS_MS.length; attempt++) {
    const ac = new AbortController()
    const t  = setTimeout(() => ac.abort(), 15_000) // 15s por tentativa
    let res: Response
    try {
      res = await fetch(GECKO_URL, {
        signal:  ac.signal,
        method:  'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${geckoKey}` },
        body:    JSON.stringify({ target: 'mercadolivre.com.br', type: 'pdp', url: cleanUrl }),
      })
      clearTimeout(t)
    } catch (e) {
      clearTimeout(t)
      if (e instanceof Error && e.name === 'AbortError') {
        return { ok: false, status: 408, body: null, retries, credits: retries + 1 }
      }
      throw e
    }
    if (res.status !== 429) {
      const body = res.ok ? await res.json().catch(() => null) : null
      return { ok: res.ok, status: res.status, body, retries, credits: retries + 1 }
    }
    if (attempt < RETRY_DELAYS_MS.length) {
      await delay(RETRY_DELAYS_MS[attempt])
      retries++
    }
  }
  return { ok: false, status: 429, body: null, retries, credits: retries + 1 }
}

export async function GET(req: NextRequest) {
  const authHeader = req.headers.get('authorization')
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const dry       = req.nextUrl.searchParams.get('dry') === 'true'
  const chunkSize = Math.max(1, parseInt(req.nextUrl.searchParams.get('chunk') ?? String(CHUNK_SIZE), 10) || CHUNK_SIZE)
  const idsParam  = req.nextUrl.searchParams.get('ids')
  const targetIds = idsParam
    ? idsParam.split(',').map(s => parseInt(s.trim(), 10)).filter(n => !isNaN(n))
    : null

  const geckoKey = process.env.GECKOAPI_KEY
  if (!geckoKey) return NextResponse.json({ error: 'GECKOAPI_KEY não configurada' }, { status: 500 })

  const sb = createClient(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  )

  const tenDaysAgo = new Date(Date.now() - TEN_DAYS_MS).toISOString()

  // Busca candidatas ordenadas por desatualização de preço (mais velhas primeiro, NULL first).
  // Filtragem por URL e janela de elegibilidade feita no cliente — dataset pequeno (~266 linhas).
  const { data: all, error: fetchErr } = await sb
    .from('rackets')
    .select('id, name, price, price_updated_at, affiliate_url, ml_url, last_sync_at')
    .eq('publicada', true)
    .not('is_active', 'eq', false)
    .not('affiliate_url', 'is', null)
    .not('fora_de_linha', 'eq', true)
    .order('price_updated_at', { ascending: true, nullsFirst: true })

  if (fetchErr) return NextResponse.json({ error: fetchErr.message }, { status: 500 })

  // URL do produto: ml_url (URL limpa do anúncio). O affiliate_url passa a ser o link curto do Gerador de link oficial do ML
  // (mercadolivre.com/sec/..., meli.la/...), que o GeckoAPI não lê; fallback ao affiliate_url em linhas antigas sem ml_url.
  const pool = (all ?? [])
    .map(r => ({ ...r, product_url: (r.ml_url ?? r.affiliate_url) as string | null }))
    .filter(r => isSpecificMlUrl(r.product_url))

  let items: typeof pool
  let backfilled = 0

  if (targetIds) {
    // Retry dirigido por id — ignora janela de elegibilidade e chunkSize,
    // processa exatamente as raquetes pedidas (ex: reprocessar falhas específicas).
    items = pool.filter(r => targetIds.includes(r.id))
    console.log(`[sync] retry dirigido: ${items.length}/${targetIds.length} ids encontrados no pool`)
  } else {
    const eligible = pool.filter(r =>
      (r.price_updated_at === null || r.price_updated_at < tenDaysAgo) &&
      (r.last_sync_at    === null || r.last_sync_at    < tenDaysAgo)
    )

    // Fallback: se as "vencidas" (>=10 dias) não preenchem o chunk, completa com as
    // próximas mais antigas do pool inteiro (já vem ordenado por price_updated_at
    // ascendente da query acima) — aproveita crédito de API que ficaria ocioso em
    // vez de esperar elas baterem 10 dias. Não muda chunkSize nem o ritmo/retry das
    // chamadas — só amplia de onde os itens do mesmo chunk podem vir.
    // Pedido do Rodrigo (2026-09), confirmado margem de créditos no plano GeckoAPI.
    items = eligible.slice(0, chunkSize)
    if (items.length < chunkSize) {
      const alreadyIn = new Set(items.map(r => r.id))
      const need      = chunkSize - items.length
      const backfill  = pool.filter(r => !alreadyIn.has(r.id)).slice(0, need)
      backfilled = backfill.length
      items = [...items, ...backfill]
    }
    console.log(`[sync] selecionadas: ${items.length} (${items.length - backfilled} vencidas >=10d + ${backfilled} preenchimento)`)
  }

  if (items.length === 0) {
    console.log('[sync] fila vazia — nenhuma raquete com affiliate_url de ML elegível')
    return NextResponse.json({ dry, chunk: 0, processed: 0 })
  }

  const results: {
    id: number; name: string; priceBefore: number | null; priceAfter: number | null
    status: string; retries: number
  }[] = []

  let updated         = 0
  let failed          = 0
  let noPrice         = 0
  let priceChanged    = 0
  let creditsTotal    = 0
  let budgetExhausted = false
  const failedNames: string[] = []
  const startTime = Date.now()

  try {
    for (let i = 0; i < items.length; i++) {
      if (Date.now() - startTime > BUDGET_MS) { budgetExhausted = true; break }

      const racket   = items[i]
      const cleanUrl = stripParams(racket.product_url!)

      // Claim por item, no momento em que entra em processamento — não antes.
      // Se o budget cortar o loop mais adiante, os itens ainda não alcançados ficam
      // com o last_sync_at de antes (ou null) e continuam elegíveis amanhã, em vez de
      // serem marcados como "sincronizados hoje" sem terem sido de fato processados.
      if (!dry) {
        await sb.from('rackets')
          .update({ last_sync_at: new Date().toISOString() })
          .eq('id', racket.id)
      }

      let priceAfter: number | null = null
      let itemStatus     = 'ok'
      let itemRetries    = 0

      try {
        const { ok, status, body, retries, credits } = await fetchGecko(cleanUrl, geckoKey)
        itemRetries   = retries
        creditsTotal += credits

        if (!ok) {
          itemStatus = status === 429 ? `gecko_429_after_${retries}_retries` : `gecko_${status}`
          failed++
          failedNames.push(racket.name)
        } else {
          priceAfter = extractPrice(body)
          if (priceAfter === null) {
            // no_price: NÃO toca price_updated_at — mantém raquete prioritária na próxima janela
            itemStatus = 'no_price'
            noPrice++
          } else {
            if (priceAfter !== racket.price) priceChanged++
            if (!dry) {
              const syncNow    = new Date().toISOString()
              const seller     = extractSeller(body)
              const sellerLvl  = extractStringField(body, 'sellerLevel')
              const powerLvl   = extractStringField(body, 'powerSellerStatusTitle')
              const { error: upsertErr } = await sb
                .from('rackets')
                .update({
                  price_previous:   racket.price,
                  price:            priceAfter,
                  price_updated_at: syncNow,
                  price_source:     'geckoapi',
                  last_sync_status: 'ok',
                  last_sync_at:     syncNow,
                  ...(seller    ? { store: seller }               : {}),
                  ...(sellerLvl ? { seller_level: sellerLvl }      : {}),
                  ...(powerLvl  ? { seller_power_status: powerLvl } : {}),
                })
                .eq('id', racket.id)
              if (upsertErr) {
                itemStatus = `db_err: ${upsertErr.message}`
                failed++
                failedNames.push(racket.name)
              } else {
                updated++
                // Historico de precos (INSERT extra, nao afeta o fluxo do sync se falhar).
                try {
                  const { error: histErr } = await sb
                    .from('price_history')
                    .insert(buildHistoryRow(racket.id, racket.product_url!, priceAfter, body))
                  if (histErr) console.error(`[sync] price_history falhou (id ${racket.id}): ${histErr.message}`)
                } catch (e) {
                  console.error(`[sync] price_history excecao (id ${racket.id}): ${e instanceof Error ? e.message : String(e)}`)
                }
              }
            } else {
              updated++
            }
          }
        }
      } catch (e) {
        itemStatus = `exception: ${e instanceof Error ? e.message : String(e)}`
        failed++
        failedNames.push(racket.name)
        creditsTotal++
      }

      results.push({
        id:          racket.id,
        name:        racket.name,
        priceBefore: racket.price,
        priceAfter,
        status:      itemStatus,
        retries:     itemRetries,
      })

      if (!dry && itemStatus !== 'ok') {
        const syncStatus = itemStatus === 'no_price'        ? 'no_price'
          : itemStatus.startsWith('gecko_429')              ? 'error_429'
          : itemStatus === 'gecko_408'                      ? 'timeout'
          : 'error'
        try {
          await sb.from('rackets')
            .update({ last_sync_status: syncStatus, last_sync_at: new Date().toISOString() })
            .eq('id', racket.id)
        } catch { /* status write failure não afeta o fluxo principal */ }
      }

      if (i < items.length - 1) await delay(DELAY_MS)
    }
  } catch (e) {
    const stoppedAt = items[results.length]?.name ?? '?'
    await sendTelegram([
      '⛔ <b>Sync INTERROMPIDO</b>',
      '',
      `Parou em: <b>${stoppedAt}</b> (item ${results.length + 1} de ${items.length} nesta chunk)`,
      `Motivo: ${e instanceof Error ? e.message : String(e)}`,
      '',
      'Amanhã retoma automaticamente das mais desatualizadas.',
    ].join('\n')).catch((err: unknown) => {
      console.error('[sync] telegram falhou (interrupt):', err instanceof Error ? err.message : String(err))
    })
    throw e
  }

  // Telegram diário: resumo do chunk processado hoje
  if (!dry) {
    const durSec  = Math.round((Date.now() - startTime) / 1000)
    const durLabel = durSec >= 60
      ? `${Math.floor(durSec / 60)}m ${durSec % 60}s`
      : `${durSec}s`
    const dateLabel = new Date().toLocaleDateString('pt-BR', {
      timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric',
    })

    const hasErrors = failed > 0
    const icon = hasErrors ? '⚠️' : '✅'

    const lines = [
      `${icon} <b>Sync diário — ${dateLabel}</b>`,
      '',
      `📦 ${results.length} processadas`,
    ]

    const parts: string[] = []
    if (updated > 0 || (!hasErrors && noPrice === 0)) parts.push(`✓ ${updated} ok`)
    if (noPrice > 0)  parts.push(`⚠️ ${noPrice} no_price`)
    if (failed > 0)   parts.push(`❌ ${failed} erro${failed !== 1 ? 's' : ''}`)
    if (parts.length) lines.push(parts.join('  |  '))

    if (hasErrors && failedNames.length > 0) {
      const shown = failedNames.slice(0, 5)
      const extra = failedNames.length - shown.length
      lines.push(`  → ${shown.join(', ')}${extra > 0 ? ` e mais ${extra}` : ''}`)
    }

    lines.push(`🔄 ${priceChanged} mudaram de preço`)
    lines.push(`🪙 ${creditsTotal} crédito${creditsTotal !== 1 ? 's' : ''}`)
    lines.push(`⏱ ${durLabel}`)
    if (budgetExhausted) lines.push('⏳ tempo esgotado (não é falta de crédito) — resto sincroniza amanhã')

    console.log('[sync] enviando Telegram diário')
    await sendTelegram(lines.join('\n')).catch((e: unknown) => {
      console.error('[sync] telegram falhou:', e instanceof Error ? e.message : String(e))
    })
  }

  console.log('[sync] chunk completo:', { budgetExhausted, processed: results.length, updated, failed, noPrice })

  return NextResponse.json({
    dry,
    chunk:           items.length,
    processed:       results.length,
    budgetExhausted,
    updated,
    failed,
    noPrice,
    priceChanged,
    creditsUsed:     creditsTotal,
    results,
  })
}
