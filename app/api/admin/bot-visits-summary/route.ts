import { NextResponse } from 'next/server'
import { getSupabaseAdmin } from '@/lib/supabase'
import { autorizadoAfiliado } from '@/lib/affiliateAuth'

export const dynamic = 'force-dynamic'

/**
 * Resumo das visitas de bots de IA registradas pelo middleware em bot_visits.
 * Chamado pela tarefa agendada diária (aviso de Telegram). Auth: igual a /api/admin/affiliate-last-seen.
 * GET -> { geradoEm, janelas: { '24h': { total, porBot }, '48h': { total, porBot } }, ultimaVisita: { bot: iso } }
 */
const BOTS = [
  'OAI-SearchBot', 'ChatGPT-User', 'PerplexityBot', 'Perplexity-User', 'Google-Extended', 'Applebot-Extended',
  'Claude-SearchBot', 'Claude-User', 'GPTBot', 'ClaudeBot', 'Bytespider',
]

export async function GET(req: Request) {
  if (!autorizadoAfiliado(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const desde48 = new Date(Date.now() - 48 * 3600_000).toISOString()
  const { data, error } = await getSupabaseAdmin()
    .from('bot_visits').select('bot, created_at').gte('created_at', desde48).order('created_at', { ascending: false }).limit(20000)
  if (error) {
    console.error('[bot-visits-summary] leitura falhou:', error.message)
    return NextResponse.json({ error: 'Falha ao ler visitas' }, { status: 500 })
  }

  const corte24 = Date.now() - 24 * 3600_000
  const zero = () => Object.fromEntries(BOTS.map(b => [b, 0])) as Record<string, number>
  const p24 = zero(), p48 = zero()
  const ultima: Record<string, string> = {}
  for (const r of data ?? []) {
    const b = r.bot as string
    p48[b] = (p48[b] ?? 0) + 1
    if (new Date(r.created_at as string).getTime() >= corte24) p24[b] = (p24[b] ?? 0) + 1
    if (!ultima[b]) ultima[b] = r.created_at as string
  }
  const soma = (o: Record<string, number>) => Object.values(o).reduce((a, n) => a + n, 0)
  return NextResponse.json({
    geradoEm: new Date().toISOString(),
    janelas: { '24h': { total: soma(p24), porBot: p24 }, '48h': { total: soma(p48), porBot: p48 } },
    ultimaVisita: ultima,
  })
}
