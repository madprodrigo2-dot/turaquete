// Atualiza à mão as opiniões do ML (achadinho_reviews) dos achadinhos exibíveis que precisam de refresco, como o cron faz.
// 1 crédito GeckoAPI por anúncio consultado. Uso: npx tsx scripts/achadinhos-reviews-sync.ts [limite=5]
// Imprime só contagens (nunca segredos).
import { readFileSync } from 'fs'
import { createClient } from '@supabase/supabase-js'
import { atualizarReviews } from '../lib/achadinhos-reviews'
import { alvoDeReviews } from '../lib/achadinhos-home'

const env: Record<string, string> = {}
readFileSync('.env.local', 'utf8').split('\n').forEach(l => { const i = l.indexOf('='); if (i > 0) env[l.slice(0, i).trim()] = l.slice(i + 1).trim().replace(/^["']|["']$/g, '') })
const sb = createClient(env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
const LIMITE = Number(process.argv.find(a => /^\d+$/.test(a))) || 5

async function main() {
  const corte = new Date(Date.now() - 3 * 86_400_000).toISOString()   // igual ao IDADE_MAXIMA_DIAS da tela
  const { data, error } = await sb.from('achadinhos').select('item_id, url, discount_pct, categoria, is_official_store, is_full, seen_count, vitrine_secao').eq('ativo', true).gte('last_seen_at', corte)
  if (error || !data) { console.error('erro ao ler achadinhos:', error?.message); process.exit(1) }
  const alvo = data.map(e => ({ item_id: e.item_id as string, url: e.url as string, discount_pct: Number(e.discount_pct), ...alvoDeReviews({ categoria: e.categoria as string, discount_pct: Number(e.discount_pct), is_official_store: e.is_official_store, is_full: e.is_full, seen_count: e.seen_count, vitrine_secao: e.vitrine_secao }) })).filter(e => e.entra)
  const r = await atualizarReviews(sb, alvo, env.GECKOAPI_KEY, { limite: LIMITE, pausaMs: 1200 })
  console.log(`exibíveis: ${alvo.length} | consultados: ${r.consultados} (ok ${r.ok}, vazio ${r.vazio}, erro ${r.erro}) | créditos: ${r.creditos} | pendentes: ${r.pendentes}${r.erroGravar ? ` | ERRO tabela: ${r.erroGravar}` : ''}`)
}
main()
