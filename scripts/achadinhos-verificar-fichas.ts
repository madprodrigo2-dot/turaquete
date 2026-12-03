// Verifica a ficha (pdp) das raquetes ATIVAS de marca não confiável que ainda não foram verificadas, grava o resultado em ficha_*
// e desativa as reprovadas. Rodar UMA vez depois de aplicar supabase/migrations/20261205_achadinhos_ficha.sql (o cron faz o resto).
// Custo: 1 crédito GeckoAPI por anúncio. Uso: npx tsx scripts/achadinhos-verificar-fichas.ts [--dry]
import { readFileSync } from 'fs'
import { createClient } from '@supabase/supabase-js'
import { verificarFichas } from '../lib/achadinhos-ficha'

const env: Record<string, string> = {}
readFileSync('.env.local', 'utf8').split('\n').forEach(l => { const i = l.indexOf('='); if (i > 0) env[l.slice(0, i).trim()] = l.slice(i + 1).trim() })

async function main() {
  const dry = process.argv.includes('--dry')
  const sb = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
  const { data, error } = await sb.from('achadinhos').select('item_id,categoria,name,url,ficha_ok').eq('ativo', true).eq('categoria', 'raquete')
  if (error) { console.log('erro (migração aplicada?):', error.message); return }
  const rows = data ?? []
  const ja = new Map(rows.map(r => [r.item_id as string, (r.ficha_ok as boolean | null) ?? null]))
  const { novos, pendentes, falhas } = await verificarFichas(rows, ja, env.GECKOAPI_KEY, { limite: 150 })
  console.log(`raquetes ativas ${rows.length} | verificadas agora ${novos.size} | pendentes ${pendentes.length} | falhas ${falhas}`)
  const agora = new Date().toISOString()
  for (const [id, f] of novos) {
    const nome = rows.find(r => r.item_id === id)?.name.slice(0, 60)
    console.log(f.ok ? 'ok      ' : 'REPROVA ', id, '|', nome, '|', f.esp_mm ?? '-', 'mm', f.peso_g ?? '-', 'g', f.comp_cm ?? '-', 'cm', f.motivo ?? '')
    if (dry) continue
    const { error: e } = await sb.from('achadinhos').update({ ficha_ok: f.ok, ficha_motivo: f.motivo, ficha_esp_mm: f.esp_mm, ficha_peso_g: f.peso_g, ficha_comp_cm: f.comp_cm, ficha_checked_at: agora, ...(f.ok ? {} : { ativo: false }) }).eq('item_id', id)
    if (e) console.log('  erro ao gravar', id, e.message)
  }
}
main()
