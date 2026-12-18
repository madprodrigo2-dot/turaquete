// Verifica a tabela `achadinhos` (linhas ativas, sanidade dos campos) e mostra o top 20 calculado a partir dela.
// Só lê. Uso: npx tsx scripts/achadinhos-verificar.ts
import { readFileSync } from 'fs'
import { createClient } from '@supabase/supabase-js'
import { montarRanking, type CatalogoRaquete } from '../lib/achadinhos-ranking'

const env: Record<string, string> = {}
readFileSync('.env.local', 'utf8').split('\n').forEach(l => { const i = l.indexOf('='); if (i > 0) env[l.slice(0, i).trim()] = l.slice(i + 1).trim() })

async function main() {
  const sb = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
  const { data: rows, error } = await sb.from('achadinhos').select('*').eq('ativo', true)
  if (error || !rows) { console.log('erro', error?.message); return }
  const porCat: Record<string, number> = {}
  rows.forEach(r => { porCat[r.categoria] = (porCat[r.categoria] ?? 0) + 1 })
  console.log('linhas ativas', rows.length, JSON.stringify(porCat))
  console.log('sanidade:',
    'price<regular', rows.every(r => Number(r.price) < Number(r.regular_price)),
    '| pct>=20', rows.every(r => r.discount_pct >= 20),
    '| pct bate com o cálculo', rows.every(r => r.discount_pct === Math.round((1 - Number(r.price) / Number(r.regular_price)) * 100)),
    '| first_seen_price=price', rows.every(r => Number(r.first_seen_price) === Number(r.price)),
    '| seen_count=1', rows.every(r => r.seen_count === 1),
    '| com imagem', rows.filter(r => r.image_url).length,
    '| url https', rows.every(r => /^https:\/\//.test(r.url)))
  const { data: cr } = await sb.from('rackets').select('name, nome_base, slug, affiliate_url, ml_url, brands(name)')
  const catalogo: CatalogoRaquete[] = (cr ?? []).map((r: any) => ({ name: r.name, nome_base: r.nome_base, slug: r.slug, affiliate_url: r.affiliate_url, ml_url: r.ml_url, brand: r.brands?.name ?? null }))
  const { data: br } = await sb.from('brands').select('name')
  const marcas = [...new Set([...(br ?? []).map((b: any) => b.name as string), 'Camewin', 'Wilson', 'Penalty', 'Odissey', 'Yonex', 'Titan', 'Head', 'Emit', 'Xcalante', 'Robin Soderling', 'Ramboo'])]
  const cands = rows.map(r => ({ ...r, price: Number(r.price), regular_price: Number(r.regular_price), rating: r.rating == null ? null : Number(r.rating) }))
  const { ranking, excluidosCatalogo } = montarRanking(cands as never, catalogo, marcas, { top: 20, porMarca: 2 })
  console.log('excluídos por já estarem no catálogo', excluidosCatalogo.length, '| ranking', ranking.length)
  ranking.forEach((c, i) => console.log(`${String(i + 1).padStart(2)}. ${c.discount_pct}% ${c.categoria.padEnd(10)} R$${Number(c.price).toFixed(2).padStart(8)} (ref ${Number(c.regular_price).toFixed(2)}) [${c.chave}] ${c.name.slice(0, 60)}`))
}
main()
