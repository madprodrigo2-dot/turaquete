// Preenche achadinhos.image_hash e image_sig dos anúncios ativos que ainda não têm (sem gastar créditos do GeckoAPI: só baixa as fotos).
// O cron já faz isto, mas limita a 200 downloads por corrida; este script completa o resto de uma vez.
// Uso: npx tsx scripts/achadinhos-backfill-hash.ts
import { readFileSync } from 'fs'
import { createClient } from '@supabase/supabase-js'
import { analisarFotosDosCandidatos } from '../lib/achadinhos-imagens'

const env: Record<string, string> = {}
readFileSync('.env.local', 'utf8').split('\n').forEach(l => { const i = l.indexOf('='); if (i > 0) env[l.slice(0, i).trim()] = l.slice(i + 1).trim() })
const sb = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

async function main() {
  const { data } = await sb.from('achadinhos').select('item_id,image_url,image_hash,image_sig').eq('ativo', true).or('image_hash.is.null,image_sig.is.null')
  const pend = data ?? []
  console.log('sem hash/sig:', pend.length)
  const fotos = await analisarFotosDosCandidatos(pend, new Map(), { limite: 1000 })
  let ok = 0, falha = 0
  for (const [id, f] of fotos) {
    if (!f.hash && !f.sig) { falha++; continue }
    const { error } = await sb.from('achadinhos').update({ image_hash: f.hash, image_sig: f.sig }).eq('item_id', id)
    if (error) falha++; else ok++
  }
  console.log(`gravados ${ok} | falhas (sem foto ou download falhou) ${falha}`)
}
main()
