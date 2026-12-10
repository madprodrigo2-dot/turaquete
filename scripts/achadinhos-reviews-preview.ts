// Preview (sem gravar no banco): busca as avaliações do ML (GeckoAPI, tipo "review") de alguns achadinhos ativos.
// 1 crédito GeckoAPI por achadinho (só a página 0, até 15 avaliações). Saída: tmp/reviews-preview.json
// Uso: npx tsx scripts/achadinhos-reviews-preview.ts [n=6]
import { readFileSync, writeFileSync } from 'fs'
import { createClient } from '@supabase/supabase-js'

const env: Record<string, string> = {}
readFileSync('.env.local', 'utf8').split('\n').forEach(l => { const i = l.indexOf('='); if (i > 0) env[l.slice(0, i).trim()] = l.slice(i + 1).trim().replace(/^["']|["']$/g, '') })
const sb = createClient(env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
const N = Number(process.argv.find(a => /^\d+$/.test(a))) || 6

async function review(url: string) {
  const res = await fetch('https://api.geckoapi.com.br/v1/extract', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.GECKOAPI_KEY}` },
    body: JSON.stringify({ target: 'mercadolivre.com.br', type: 'review', url: url.split('#')[0], page: 0 }),
  })
  const body = await res.json().catch(() => null)
  return { status: res.status, body }
}

async function main() {
  const { data, error } = await sb.from('achadinhos')
    .select('item_id, categoria, name, url, image_url, price, regular_price, discount_pct, rating, seller_name')
    .eq('ativo', true).gte('discount_pct', 30).order('discount_pct', { ascending: false }).limit(60)
  if (error || !data) { console.error(error); process.exit(1) }
  // mistura: as raquetes com rating primeiro, depois 1-2 de outras categorias e 1 sem rating
  const comRating = data.filter(r => r.rating != null)
  const pick = [
    ...comRating.filter(r => r.categoria === 'raquete').slice(0, Math.max(N - 3, 2)),
    ...comRating.filter(r => r.categoria !== 'raquete').slice(0, 2),
    ...data.filter(r => r.rating == null).slice(0, 1),
  ].slice(0, N)
  const out = []
  for (const r of pick) {
    const rv = await review(r.url)
    const d = rv.body?.data
    console.log(`${r.item_id} | http ${rv.status} | rating(plp) ${r.rating ?? '-'} | total ${d?.totalReviews ?? '-'} | reviews ${d?.reviews?.length ?? 0} | ${r.name.slice(0, 60)}`)
    if (rv.status !== 200) console.log('   ', JSON.stringify(rv.body).slice(0, 300))
    out.push({ ...r, review_status: rv.status, review: d ?? null, notFound: rv.body?.notFound ?? null })
    await new Promise(res => setTimeout(res, 1200))
  }
  writeFileSync('tmp/reviews-preview.json', JSON.stringify(out, null, 2))
  console.log(`ok: ${out.length} achadinhos -> tmp/reviews-preview.json (créditos: ${out.length})`)
}
main()
