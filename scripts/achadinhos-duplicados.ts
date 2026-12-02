// Investigação (só leitura): quantos achadinhos ativos são duplicados ou muito parecidos entre si, e como ficaria o
// agrupamento com a regra proposta. Uso: npx tsx scripts/achadinhos-duplicados.ts
import { readFileSync } from 'fs'
import { createClient } from '@supabase/supabase-js'

const env: Record<string, string> = {}
readFileSync('.env.local', 'utf8').split('\n').forEach(l => { const i = l.indexOf('='); if (i > 0) env[l.slice(0, i).trim()] = l.slice(i + 1).trim() })
const sb = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()
const STOP = new Set(['de', 'da', 'do', 'para', 'com', 'e', 'o', 'a', 'em', 'beach', 'tennis', 'raquete', 'unidades', 'un', 'kit', 'novo', 'original', 'oficial'])
const tok = (s: string) => new Set(norm(s).split(' ').filter(t => t && !STOP.has(t)))
const jac = (a: Set<string>, b: Set<string>) => { let i = 0; a.forEach(x => { if (b.has(x)) i++ }); return i / (a.size + b.size - i || 1) }

async function main() {
  const { data: rows } = await sb.from('achadinhos').select('item_id,categoria,name,price,regular_price,image_url,seller_name').eq('ativo', true)
  const r = rows ?? []
  console.log('linhas ativas', r.length)

  // Regra proposta: mesma categoria E (imagem idêntica OU (título quase igual E preço dentro de ±3%)).
  const pai = r.map((_, i) => i)
  const raiz = (i: number): number => (pai[i] === i ? i : (pai[i] = raiz(pai[i])))
  const uniao = (a: number, b: number) => { pai[raiz(a)] = raiz(b) }
  const toks = r.map(x => tok(x.name))
  for (let i = 0; i < r.length; i++) {
    for (let j = i + 1; j < r.length; j++) {
      if (r[i].categoria !== r[j].categoria) continue
      const mesmaImg = !!r[i].image_url && r[i].image_url === r[j].image_url
      const dp = Math.abs(Number(r[i].price) - Number(r[j].price)) / Math.min(Number(r[i].price), Number(r[j].price))
      const s = jac(toks[i], toks[j])
      // Regra C (só acessórios): mesmo vendedor + preço dentro de ±1% = mesmo produto republicado com outro título/foto.
      const acessorio = r[i].categoria !== 'raquete'
      const mesmoVendedorPreco = acessorio && !!r[i].seller_name && r[i].seller_name === r[j].seller_name && dp <= 0.01
      if (mesmaImg || (s >= 0.8 && dp <= 0.03) || mesmoVendedorPreco) uniao(i, j)
    }
  }
  const grupos = new Map<number, typeof r>()
  r.forEach((x, i) => grupos.set(raiz(i), [...(grupos.get(raiz(i)) ?? []), x]))
  const multi = [...grupos.values()].filter(g => g.length > 1)
  console.log(`\nREGRA A+B+C: ${multi.length} grupos, ${multi.reduce((a, g) => a + g.length - 1, 0)} anúncios a recolher, sobram ${grupos.size} de ${r.length}`)
  multi.forEach(g => {
    console.log('  ' + g.map(x => `${x.name.slice(0, 44)} [${x.seller_name ?? '-'}] R$${x.price}`).join('\n  ') + '\n  --')
  })
  console.log('\nRaqueteiras de ~R$83 a 90 (o caso da captura):')
  r.filter(x => x.categoria === 'raqueteira' && Number(x.price) >= 70 && Number(x.price) <= 95).forEach(x => console.log(`  ${x.name.slice(0, 70)} [${x.seller_name ?? '-'}] R$${x.price} img=${(x.image_url ?? '').slice(-28)}`))
}
main()
