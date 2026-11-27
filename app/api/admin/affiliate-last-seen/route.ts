import { NextResponse } from 'next/server'
import { getSupabaseAdmin } from '@/lib/supabase'
import { autorizadoAfiliado } from '@/lib/affiliateAuth'

export const dynamic = 'force-dynamic'

/**
 * Guarda no servidor os ids de venda de afiliado ML JÁ NOTIFICADOS, para a tarefa agendada (que roda fora
 * deste repo e não tem memória entre execuções) saber quais vendas são novas.
 *
 * Os ids do ML NÃO crescem com o tempo (um pedido de ontem pode ter id menor que um de semana passada),
 * por isso guardamos uma LISTA dos últimos MAX_IDS ids avisados e a tarefa compara cada pedido visível com a lista.
 * Tabela app_state (key text PK, value text, updated_at; RLS ligado, só service_role acessa).
 *   - affiliate_ml_seen_ids:     JSON string com o array de ids (mais antigo primeiro, no máximo MAX_IDS).
 *   - affiliate_ml_last_sale_id: legado (um só id); segue sendo gravado a cada POST e serve de semente da lista.
 *
 * Auth: igual a /api/admin/notify-affiliate-sale (ver lib/affiliateAuth.ts).
 * GET  -> { ids: string[], id: string | null }   (id = último da lista, compatível com o formato antigo)
 * POST -> body { ids: string[] } e/ou { id: string }: acrescenta à lista os que ainda não estão, descarta os mais
 *         antigos acima de MAX_IDS e devolve { ok: true, ids, id }.
 */
const KEY_LIST = 'affiliate_ml_seen_ids'
const KEY_LEGACY = 'affiliate_ml_last_sale_id'
const MAX_IDS = 20

function normId(v: unknown): string | null {
  const s = typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : ''
  return s && s.length <= 100 ? s : null
}

async function lerLista(): Promise<{ ids: string[]; error: string | null }> {
  const { data, error } = await getSupabaseAdmin()
    .from('app_state').select('key, value').in('key', [KEY_LIST, KEY_LEGACY])
  if (error) return { ids: [], error: error.message }
  const byKey = Object.fromEntries((data ?? []).map(r => [r.key as string, r.value as string | null]))
  let ids: string[] = []
  if (byKey[KEY_LIST]) {
    try {
      const parsed: unknown = JSON.parse(byKey[KEY_LIST] as string)
      if (Array.isArray(parsed)) ids = parsed.map(normId).filter((x): x is string => !!x)
    } catch { /* valor corrompido: cai para a semente legada */ }
  }
  // Semente: enquanto a lista não existir, o id único antigo conta como "já visto".
  if (ids.length === 0 && byKey[KEY_LEGACY]) ids = [byKey[KEY_LEGACY] as string]
  return { ids, error: null }
}

export async function GET(req: Request) {
  if (!autorizadoAfiliado(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { ids, error } = await lerLista()
  if (error) {
    console.error('[affiliate-last-seen] leitura falhou:', error)
    return NextResponse.json({ error: 'Falha ao ler estado' }, { status: 500 })
  }
  return NextResponse.json({ ids, id: ids.length ? ids[ids.length - 1] : null })
}

export async function POST(req: Request) {
  if (!autorizadoAfiliado(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  let body: unknown
  try { body = await req.json() } catch {
    return NextResponse.json({ error: 'Body inválido' }, { status: 400 })
  }
  const b = (body ?? {}) as { id?: unknown; ids?: unknown }
  const novos: string[] = []
  if (b.ids !== undefined) {
    if (!Array.isArray(b.ids) || b.ids.length > 100) {
      return NextResponse.json({ error: 'ids deve ser um array (até 100 itens)' }, { status: 400 })
    }
    for (const v of b.ids) {
      const id = normId(v)
      if (!id) return NextResponse.json({ error: 'cada id deve ser texto/número, até 100 caracteres' }, { status: 400 })
      novos.push(id)
    }
  }
  if (b.id !== undefined) {
    const id = normId(b.id)
    if (!id) return NextResponse.json({ error: 'id é obrigatório (texto, até 100 caracteres)' }, { status: 400 })
    novos.push(id)
  }
  if (novos.length === 0) {
    return NextResponse.json({ error: 'envie id ou ids' }, { status: 400 })
  }

  const atual = await lerLista()
  if (atual.error) {
    console.error('[affiliate-last-seen] leitura falhou:', atual.error)
    return NextResponse.json({ error: 'Falha ao ler estado' }, { status: 500 })
  }
  const lista = [...atual.ids]
  for (const id of novos) if (!lista.includes(id)) lista.push(id)
  const ids = lista.slice(-MAX_IDS)

  const agora = new Date().toISOString()
  const { error } = await getSupabaseAdmin().from('app_state').upsert([
    { key: KEY_LIST, value: JSON.stringify(ids), updated_at: agora },
    { key: KEY_LEGACY, value: novos[novos.length - 1], updated_at: agora },
  ], { onConflict: 'key' })
  if (error) {
    console.error('[affiliate-last-seen] gravação falhou:', error.message)
    return NextResponse.json({ error: 'Falha ao gravar estado' }, { status: 500 })
  }
  return NextResponse.json({ ok: true, ids, id: ids[ids.length - 1] })
}
