// Preview (sem gravar nada): mostra os candidatos de achadinhos que o job traria agora. Gasta 1 crédito GeckoAPI por página.
// Uso: npx tsx scripts/achadinhos-preview.ts [paginas=3] [--descartes]
import { readFileSync } from 'fs'
import { buscarCandidatos, linkAnuncioMl } from '../lib/achadinhos'

const env: Record<string, string> = {}
readFileSync('.env.local', 'utf8').split('\n').forEach(l => { const i = l.indexOf('='); if (i > 0) env[l.slice(0, i).trim()] = l.slice(i + 1).trim() })
const paginas = Number(process.argv.find(a => /^\d+$/.test(a))) || 3

async function main() {
  const r = await buscarCandidatos(env.GECKOAPI_KEY, paginas)
  console.log(`páginas ${r.paginas} | créditos ${r.creditos} | vistos ${r.vistos} | candidatos ${r.candidatos.length} | descartes ${JSON.stringify(r.descartes)} | erros ${JSON.stringify(r.erros)}`)
  if (process.argv.includes('--descartes')) {
    for (const d of r.descartados.filter(d => d.motivo === 'fora_do_escopo' || d.motivo === 'nao_beach_tennis')) {
      console.log(`  [descartado:${d.motivo}] ${d.pct ?? '-'}% R$${d.price} | ${d.name.slice(0, 80)}`)
    }
  }
  const porCat: Record<string, number> = {}
  r.candidatos.forEach(c => { porCat[c.categoria] = (porCat[c.categoria] ?? 0) + 1 })
  console.log('por categoria', JSON.stringify(porCat))
  for (const c of r.candidatos) {
    const brl = (n: number) => 'R$ ' + n.toLocaleString('pt-BR', { minimumFractionDigits: 2 })
    console.log(`${String(c.discount_pct).padStart(3)}% | ${c.categoria.padEnd(10)} | ${brl(c.price).padStart(11)} (ref ${brl(c.regular_price)}) | ${(c.seller_name ?? '-').slice(0, 22).padEnd(22)}${c.is_official_store ? ' [loja oficial]' : ''} | ${c.name.slice(0, 70)}`)
    console.log(`      ${linkAnuncioMl(c.url).replace(/\?pdp_filters.*/, '?…')}`)
  }
}
main()
