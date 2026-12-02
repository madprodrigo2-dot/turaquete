// Verifica (só leitura) o preenchimento de achadinhos.image_hash e quantos anúncios compartilham a mesma foto (conteúdo).
// Uso: npx tsx scripts/achadinhos-verificar-hash.ts
import { readFileSync } from 'fs'
import { createClient } from '@supabase/supabase-js'

const env: Record<string, string> = {}
readFileSync('.env.local', 'utf8').split('\n').forEach(l => { const i = l.indexOf('='); if (i > 0) env[l.slice(0, i).trim()] = l.slice(i + 1).trim() })
const sb = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

async function main() {
  const { data, error } = await sb.from('achadinhos').select('item_id,name,price,image_url,image_hash,categoria,seller_name').eq('ativo', true)
  if (error) { console.log('erro', error.message); return }
  const r = data ?? []
  const com = r.filter(x => x.image_hash)
  console.log(`ativos ${r.length} | com image_hash ${com.length} | sem ${r.length - com.length}`)
  const porHash = new Map<string, typeof r>()
  com.forEach(x => porHash.set(x.image_hash as string, [...(porHash.get(x.image_hash as string) ?? []), x]))
  const dup = [...porHash.values()].filter(g => g.length > 1)
  const urlsDiferentes = dup.filter(g => new Set(g.map(x => x.image_url)).size > 1)
  console.log(`grupos de anúncios com a MESMA foto (conteúdo): ${dup.length} (${urlsDiferentes.length} deles com URLs de imagem diferentes, que a comparação por URL não pegava)`)
  dup.slice(0, 8).forEach(g => console.log('  ' + g.map(x => `${x.name.slice(0, 34)} R$${x.price} [${x.seller_name ?? '-'}]`).join('\n  ') + '\n  --'))
  const sem = r.filter(x => !x.image_hash)
  if (sem.length) console.log('sem hash (amostra):', sem.slice(0, 5).map(x => x.item_id + ' ' + (x.image_url ? 'url ok' : 'sem url')).join(', '))
}
main()
