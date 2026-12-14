// Prévia da vitrine curada dos achadinhos com os dados reais, SEM gravar nada (lib/achadinhos-vitrine.ts em modo dry).
// Uso: npx tsx scripts/achadinhos-vitrine-preview.ts [--blurbs] [--gravar]
//   --blurbs  também escreve as frases da Tury (Claude Haiku; centavos) para ver como ficam, sem gravar
//   --gravar  grava de verdade (o mesmo que o cron faz depois da coleta)
// Imprime só contagens, títulos e frases (nunca segredos).
import { readFileSync } from 'fs'
import { createClient } from '@supabase/supabase-js'
import { atualizarVitrine } from '../lib/achadinhos-vitrine'

const env: Record<string, string> = {}
readFileSync('.env.local', 'utf8').split('\n').forEach(l => { const i = l.indexOf('='); if (i > 0) env[l.slice(0, i).trim()] = l.slice(i + 1).trim().replace(/^["']|["']$/g, '') })
const sb = createClient(env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

async function main() {
  const gravar = process.argv.includes('--gravar')
  const r = await atualizarVitrine(sb, { dry: !gravar, blurbsNoDry: process.argv.includes('--blurbs'), anthropicKey: env.ANTHROPIC_API_KEY })
  console.log(`${gravar ? 'GRAVADO' : 'DRY (nada gravado)'} | avaliados: ${r.avaliados}`)
  console.log('por seção:', r.porSecao)
  console.log('cortes:', r.cortes)
  console.log(`entraram: ${r.entraram} | saíram: ${r.sairam} | frases: ${r.blurbs.gerados} ok, ${r.blurbs.falhas} rejeitadas, ${r.blurbs.pendentes} pendentes`)
  for (const e of r.exemplos) console.log(`\n[${e.secao} #${e.rank} · ${e.score}] ${e.titulo}\n   orig: ${e.name}\n   tury: ${e.blurb ?? '(sem frase)'}`)
}
main().catch(e => { console.error('erro:', e instanceof Error ? e.message : String(e)); process.exit(1) })
