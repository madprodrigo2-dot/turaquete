// Desativa as RAQUETES ativas cuja marca não está no catálogo (tabela brands). O cron já faz isso sozinho na próxima corrida limpa;
// este script aplica na hora. Só lê brands + achadinhos e só escreve `ativo=false`. Uso: npx tsx scripts/achadinhos-filtrar-marcas.ts [--dry]
import { readFileSync } from 'fs'
import { createClient } from '@supabase/supabase-js'
import { criarMatcherMarcas, passaFiltroMarca } from '../lib/achadinhos-marcas'

const env: Record<string, string> = {}
readFileSync('.env.local', 'utf8').split('\n').forEach(l => { const i = l.indexOf('='); if (i > 0) env[l.slice(0, i).trim()] = l.slice(i + 1).trim() })

async function main() {
  const dry = process.argv.includes('--dry')
  const sb = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
  const { data: marcas } = await sb.from('brands').select('name,slug')
  const { data: rows } = await sb.from('achadinhos').select('item_id,categoria,name,seller_name').eq('ativo', true)
  const matcher = criarMatcherMarcas(marcas ?? [])
  const fora = (rows ?? []).filter(r => !passaFiltroMarca(r, matcher))
  console.log(`marcas ${matcher.total} | ativos ${rows?.length} | fora do catálogo ${fora.length}`)
  fora.forEach(r => console.log(' ', r.item_id, r.name.slice(0, 70)))
  if (dry || !fora.length) return
  const { error } = await sb.from('achadinhos').update({ ativo: false }).in('item_id', fora.map(r => r.item_id))
  console.log(error ? 'erro: ' + error.message : `desativados ${fora.length}`)
  const { count } = await sb.from('achadinhos').select('*', { count: 'exact', head: true }).eq('ativo', true)
  console.log('ativos agora', count)
}
main()
