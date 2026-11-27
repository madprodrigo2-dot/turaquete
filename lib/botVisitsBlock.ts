// Bloco "Bots de IA" do resumo diário do Telegram (app/api/cron/daily-summary). Fonte: tabela bot_visits,
// preenchida pelo middleware. Função pura para poder testar sem enviar mensagem.
export function buildBotsBlock(bots: string[], error = false): string {
  if (error) return '\n🤖 <b>Bots de IA (24h)</b>\nnão foi possível ler as visitas (erro ao consultar bot_visits)'
  if (bots.length === 0) return '\n🤖 <b>Bots de IA (24h)</b>\nnenhuma visita de bot de IA nas últimas 24h'
  const counts: Record<string, number> = {}
  for (const b of bots) counts[b] = (counts[b] ?? 0) + 1
  const lines = Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([bot, n]) => `  • ${bot}: ${n}`)
  return `\n🤖 <b>Bots de IA (24h)</b>: <b>${bots.length}</b> visita(s)\n${lines.join('\n')}`
}
