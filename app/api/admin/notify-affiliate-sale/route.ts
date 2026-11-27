import { NextResponse } from 'next/server'
import { autorizadoAfiliado } from '@/lib/affiliateAuth'
import { sendTelegram } from '@/lib/telegram'
import { montarMensagemVenda, type ProdutoItem } from '@/lib/affiliateSaleMessage'

export const dynamic = 'force-dynamic'

/**
 * POST /api/admin/notify-affiliate-sale
 * Avisa por Telegram (mesmo bot/chat do resto do site) uma venda de afiliado do Mercado Livre.
 * Quem chama: a tarefa agendada que lê o painel de afiliados do ML (roda fora deste repo).
 *
 * Auth: Authorization: Bearer <AFFILIATE_NOTIFY_SECRET>; se essa env não existir, usa CRON_SECRET
 * (mesmo padrão dos crons). Sem nenhuma das duas configurada, o endpoint recusa tudo.
 *
 * Body JSON: { id, fecha|data, produto, tienda|loja, venta|venda, comision|comissao, estado|status }
 * Só `id` é obrigatório; o resto é opcional e vai em texto simples (escapado). Nada é gravado em banco.
 */

// Aceita string ou número; corta em 200 caracteres.
function campo(body: Record<string, unknown>, ...chaves: string[]): string | null {
  for (const k of chaves) {
    const v = body[k]
    if (typeof v === 'string' && v.trim()) return v.trim().slice(0, 200)
    if (typeof v === 'number' && Number.isFinite(v)) return String(v)
  }
  return null
}

// `produto` aceita: string (um produto); array de strings (um por produto); ou array de objetos
// { nombre, venta, comision } (um por produto, com venda e comissão PRÓPRIAS). Até 20 itens, 200 caracteres cada.
function produtos(b: Record<string, unknown>): string | ProdutoItem[] | null {
  for (const k of ['produto', 'product']) {
    const v = b[k]
    if (!Array.isArray(v)) continue
    const itens: ProdutoItem[] = []
    for (const x of v) {
      if (typeof x === 'string') {
        const t = x.trim().slice(0, 200)
        if (t) itens.push(t)
      } else if (x && typeof x === 'object' && !Array.isArray(x)) {
        const o = x as Record<string, unknown>
        const nome = campo(o, 'nombre', 'nome', 'produto', 'name')
        if (nome) itens.push({ nome, venda: campo(o, 'venta', 'venda'), comissao: campo(o, 'comision', 'comissao', 'comisión', 'comissão') })
      }
      if (itens.length >= 20) break
    }
    if (itens.length > 0) return itens
  }
  return campo(b, 'produto', 'product')
}

export async function POST(req: Request) {
  if (!autorizadoAfiliado(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  // Decodifica o corpo como UTF-8 estrito. Se vier em outra codificação (cliente que manda bytes
  // Windows-1252/Latin-1, ex.: curl no Windows), cai para Windows-1252 em vez de gravar "�" no texto.
  let body: unknown
  try {
    const bytes = await req.arrayBuffer()
    let txt: string
    try { txt = new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
    catch { txt = new TextDecoder('windows-1252').decode(bytes) }
    body = JSON.parse(txt)
  } catch {
    return NextResponse.json({ error: 'Body inválido' }, { status: 400 })
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Body inválido' }, { status: 400 })
  }
  const b = body as Record<string, unknown>

  const id = campo(b, 'id')
  if (!id) return NextResponse.json({ error: 'id é obrigatório' }, { status: 400 })

  const texto = montarMensagemVenda({
    id,
    produto: produtos(b),
    loja: campo(b, 'tienda', 'loja'),
    venda: campo(b, 'venta', 'venda'),
    comissao: campo(b, 'comision', 'comissao', 'comisión', 'comissão'),
    data: campo(b, 'fecha', 'data'),
    status: campo(b, 'estado', 'status'),
  })

  try {
    await sendTelegram(texto)
  } catch (e) {
    // Só mensagem de erro (sem token/chat). Log para diagnosticar falha de Telegram.
    console.error('[notify-affiliate-sale] Telegram falhou:', e instanceof Error ? e.message.replace(/bot\d+:[\w-]+/g, 'bot<redacted>') : 'erro')
    return NextResponse.json({ ok: false, error: 'Falha ao enviar Telegram' }, { status: 502 })
  }

  console.log('[notify-affiliate-sale] enviado: true')
  return NextResponse.json({ ok: true })
}
