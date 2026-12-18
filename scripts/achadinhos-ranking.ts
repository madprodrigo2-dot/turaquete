// Ranking final (top 20) dos achadinhos, sem gravar nada: busca candidatos no ML (3 créditos GeckoAPI), tira o que já
// está no catálogo, limita a 2 por marca/vendedor e ordena pelo % CALCULADO. Uso: npx tsx scripts/achadinhos-ranking.ts
import { readFileSync } from 'fs'
import { createClient } from '@supabase/supabase-js'
import { buscarCandidatos, linkAnuncioMl } from '../lib/achadinhos'
import { montarRanking, type CatalogoRaquete } from '../lib/achadinhos-ranking'

const env: Record<string, string> = {}
readFileSync('.env.local', 'utf8').split('\n').forEach(l => { const i = l.indexOf('='); if (i > 0) env[l.slice(0, i).trim()] = l.slice(i + 1).trim() })

async function main() {
  const sb = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
  const { data: rows } = await sb.from('rackets').select('name, nome_base, slug, affiliate_url, ml_url, brands(name)')
  const catalogo: CatalogoRaquete[] = (rows ?? []).map((r: any) => ({
    name: r.name, nome_base: r.nome_base, slug: r.slug, affiliate_url: r.affiliate_url, ml_url: r.ml_url, brand: r.brands?.name ?? null,
  }))
  const { data: marcasRows } = await sb.from('brands').select('name')
  const marcas = [...new Set([...(marcasRows ?? []).map((b: any) => b.name as string), 'Camewin', 'Wilson', 'Penalty', 'Odissey', 'Yonex', 'Titan', 'Head', 'Emit', 'Xcalante', 'Robin Soderling', 'Ramboo'])]

  const r = await buscarCandidatos(env.GECKOAPI_KEY, 3)
  const { ranking, excluidosCatalogo, cortadosPorMarca } = montarRanking(r.candidatos, catalogo, marcas, { top: 20, porMarca: 2 })
  const brl = (n: number) => 'R$ ' + n.toLocaleString('pt-BR', { minimumFractionDigits: 2 })

  console.log(`candidatos ${r.candidatos.length} (créditos ${r.creditos}) | catálogo ${catalogo.length} raquetes | excluídos por já estarem no catálogo ${excluidosCatalogo.length} | cortados pelo limite por marca ${cortadosPorMarca.length}`)
  console.log('\n=== TOP 20 ===')
  ranking.forEach((c, i) => {
    console.log(`${String(i + 1).padStart(2)}. ${String(c.discount_pct).padStart(2)}% | ${c.categoria.padEnd(10)} | ${brl(c.price).padStart(11)} (ref ${brl(c.regular_price)}) | [${c.chave}] ${(c.seller_name ?? '-').slice(0, 18)}${c.is_official_store ? ' (loja oficial)' : ''}`)
    console.log(`     ${c.name.slice(0, 100)}`)
    console.log(`     ${linkAnuncioMl(c.url)}`)
  })
  console.log('\n=== EXCLUÍDOS: já estão no catálogo ===')
  excluidosCatalogo.forEach(e => console.log(`  ${e.cand.discount_pct}% ${brl(e.cand.price)} | ${e.cand.name.slice(0, 70)}  ==> ${e.catalogo.name} (${e.catalogo.slug})`))
  console.log('\n=== CORTADOS: 3º+ da mesma marca/vendedor (dentro do que sobrou) ===')
  cortadosPorMarca.slice(0, 40).forEach(c => console.log(`  ${c.discount_pct}% [${c.chave}] ${c.name.slice(0, 70)}`))
}
main()
