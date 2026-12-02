// Preenche achadinhos.image_hash dos anúncios ativos que ainda não têm (sem gastar créditos do GeckoAPI: só baixa as fotos).
// O cron já faz isto, mas limita a 200 downloads por corrida; este script completa o resto de uma vez.
// Uso: npx tsx scripts/achadinhos-backfill-hash.ts
import { readFileSync } from 'fs'
import { createClient } from '@supabase/supabase-js'
import { hashesParaCandidatos } from '../lib/achadinhos-imagens'

const env: Record<string, string> = {}
readFileSync('.env.local', 'utf8').split('\n').forEach(l => { const i = l.indexOf('='); if (i > 0) env[l.slice(0, i).trim()] = l.slice(i + 1).trim() })
const sb = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

async function main() {
  const { data } = await sb.from('achadinhos').select('item_id,image_url,image_hash').eq('ativo', true).is('image_hash', null)
  const pend = data ?? []
  console.log('sem hash:', pend.length)
  const hashes = await hashesParaCandidatos(pend, new Map(), { limite: 1000 })
  let ok = 0, falha = 0
  for (const [id, h] of hashes) {
    if (!h) { falha++; continue }
    const { error } = await sb.from('achadinhos').update({ image_hash: h }).eq('item_id', id)
    if (error) falha++; else ok++
  }
  console.log(`hashes gravados ${ok} | falhas (sem foto ou download falhou) ${falha}`)
}
main()
