// Achadinhos FIXOS (2026-12-18): a vitrine mostra só a lista escolhida à mão (achadinhos.fixo = true, ordem fixo_rank),
// carregada por scripts/importar-links-achadinhos.ts. O cron /api/cron/achadinhos deixa de buscar e ranquear anúncios
// e só refresca preço/disponibilidade desses itens (GeckoAPI pdp, 1 crédito por item, no máx. 1x por dia por item).
// Item que sumiu do ML (sem preço / 404) fica ativo=false e sai da vitrine até voltar.
import type { SupabaseClient } from '@supabase/supabase-js'
import { SECOES, MOTIVOS, type ItemCuradoria, type ItemVitrine, type ResultadoVitrine } from './achadinhos-curadoria'

const GECKO_URL = 'https://api.geckoapi.com.br/v1/extract'
export const FIXO_REFRESCO_HORAS = 20   // cron roda 2x/dia: refresca cada item só 1x/dia (~30 créditos/dia)
const PAUSA_MS = 1200

export interface PdpGecko { price: number | null; regularPrice: number | null; availability: string | null }

// Mesmo formato lido por app/api/cron/sync-precos (price ou data.price).
export function lerPdp(body: unknown): PdpGecko {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const d = (b.data && typeof b.data === 'object' ? b.data : b) as Record<string, unknown>
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null)
  return {
    price: num(b.price) ?? num(d.price),
    regularPrice: num(d.regularPrice),
    availability: typeof d.availability === 'string' ? d.availability : null,
  }
}

// Campos que o refresco grava a partir da resposta do pdp. price null => anúncio sem preço (sumiu/sem estoque): desativa.
export function camposRefresco(pdp: PdpGecko, agora: string): Record<string, unknown> {
  if (pdp.price == null) return { ativo: false, fixo_sync_at: agora, fixo_sync_status: 'sem_preco' }
  const ref = pdp.regularPrice && pdp.regularPrice > pdp.price ? pdp.regularPrice : null
  return {
    price: pdp.price,
    // sem preço de referência maior que o atual: não há desconto (não inventa um)
    regular_price: ref ?? pdp.price,
    discount_pct: ref ? Math.round((1 - pdp.price / ref) * 100) : 0,
    ativo: true,
    last_seen_at: agora,
    fixo_sync_at: agora,
    fixo_sync_status: 'ok',
  }
}

export function precisaRefresco(fixoSyncAt: string | null, agora = Date.now()): boolean {
  if (!fixoSyncAt) return true
  return agora - new Date(fixoSyncAt).getTime() >= FIXO_REFRESCO_HORAS * 3_600_000
}

export async function haFixos(sb: SupabaseClient): Promise<boolean> {
  const { count, error } = await sb.from('achadinhos').select('item_id', { count: 'exact', head: true }).eq('fixo', true)
  return !error && (count ?? 0) > 0
}

export interface ResumoFixos {
  total: number; consultados: number; ok: number; semPreco: number; erros: number; creditos: number; pendentes: number
  sumiram: string[]   // nomes dos fixos que estavam ativos e ficaram indisponíveis nesta corrida (alerta no Telegram)
  voltaram: string[]  // nomes dos fixos que estavam indisponíveis e voltaram
}

function semParametros(url: string): string {
  try { const u = new URL(url); return u.origin + u.pathname } catch { return url }
}

export async function refrescarFixos(sb: SupabaseClient, geckoKey: string, opts: { hasta?: number } = {}): Promise<ResumoFixos> {
  const { data, error } = await sb.from('achadinhos').select('item_id, url, name, ativo, fixo_sync_at').eq('fixo', true).order('fixo_sync_at', { ascending: true, nullsFirst: true })
  if (error) throw new Error(`achadinhos fixos: ${error.message}`)
  const linhas = data ?? []
  const r: ResumoFixos = { total: linhas.length, consultados: 0, ok: 0, semPreco: 0, erros: 0, creditos: 0, pendentes: 0, sumiram: [], voltaram: [] }
  for (const l of linhas) {
    if (!precisaRefresco(l.fixo_sync_at as string | null)) continue
    if (opts.hasta && Date.now() > opts.hasta) { r.pendentes++; continue }
    if (r.consultados > 0) await new Promise(res => setTimeout(res, PAUSA_MS))
    r.consultados++
    r.creditos++
    const agora = new Date().toISOString()
    try {
      const ac = new AbortController()
      const t = setTimeout(() => ac.abort(), 15_000)
      const res = await fetch(GECKO_URL, {
        signal: ac.signal, method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${geckoKey}` },
        body: JSON.stringify({ target: 'mercadolivre.com.br', type: 'pdp', url: semParametros(String(l.url)) }),
      }).finally(() => clearTimeout(t))
      if (res.status === 404) {
        await sb.from('achadinhos').update({ ativo: false, fixo_sync_at: agora, fixo_sync_status: 'gecko_404' }).eq('item_id', l.item_id)
        r.semPreco++
        if (l.ativo) r.sumiram.push(String(l.name))
        continue
      }
      if (!res.ok) {
        // erro transitório (429/5xx): não mexe em preço nem em ativo; tenta de novo na próxima corrida
        await sb.from('achadinhos').update({ fixo_sync_status: `gecko_${res.status}` }).eq('item_id', l.item_id)
        r.erros++
        continue
      }
      const campos = camposRefresco(lerPdp(await res.json().catch(() => null)), agora)
      const { error: e } = await sb.from('achadinhos').update(campos).eq('item_id', l.item_id)
      if (e) { r.erros++; continue }
      if (campos.fixo_sync_status === 'ok') { r.ok++; if (!l.ativo) r.voltaram.push(String(l.name)) }
      else { r.semPreco++; if (l.ativo) r.sumiram.push(String(l.name)) }
    } catch {
      r.erros++
    }
  }
  return r
}

// Vitrine a partir dos fixos (puro): só os ativos (disponíveis e refrescados nos últimos dias), na ordem fixo_rank dentro
// da categoria. Mesmo formato de montarVitrine, para o resto do pipeline (títulos, frases da Tury, gravação) não mudar.
export function montarVitrineFixa(
  items: ItemCuradoria[],
): ResultadoVitrine {
  const porSecao = Object.fromEntries(SECOES.map(s => [s, 0])) as ResultadoVitrine['porSecao']
  const cortes = Object.fromEntries([...MOTIVOS, 'similar', 'marca', 'fora_do_cupo'].map(m => [m, 0])) as ResultadoVitrine['cortes']
  const cortesPorSecao = Object.fromEntries(SECOES.map(s => [s, {}])) as ResultadoVitrine['cortesPorSecao']
  const vitrine: ItemVitrine[] = []
  for (const s of SECOES) {
    const daSecao = items
      .filter(i => i.fixo === true && i.categoria === s)
      .sort((a, b) => (a.fixo_rank ?? 999) - (b.fixo_rank ?? 999))
    let rank = 0
    for (const it of daSecao) {
      if (!it.ativo) { cortes.inativo++; cortesPorSecao[s].inativo = (cortesPorSecao[s].inativo ?? 0) + 1; continue }
      vitrine.push({ item: it, secao: s, rank: ++rank, score: 0 })
      porSecao[s]++
    }
  }
  const naVitrine = new Set(vitrine.map(v => v.item.item_id))
  return {
    vitrine, porSecao, cortes, cortesPorSecao,
    entraram: vitrine.filter(v => v.item.vitrine_secao !== v.secao).map(v => v.item.item_id),
    sairam: items.filter(i => i.vitrine_secao && !naVitrine.has(i.item_id)).map(i => i.item_id),
    medianas: {},
  }
}
