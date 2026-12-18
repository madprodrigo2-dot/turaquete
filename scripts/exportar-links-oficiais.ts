// Exporta a planilha para o Rodrigo gerar À MÃO os links de afiliado no Gerador de link oficial do ML
// (afiliados.mercadolivre.com.br > Ferramentas > Gerador de link). Só lê o banco.
// Saída: tmp/links-oficiais-ml.csv (UTF-8 com BOM, separador ;) e tmp/links-oficiais-ml-blocos.txt (URLs em blocos de 25).
// Ordem: publicadas primeiro, depois cliques reais (link_clicks, is_test=false) dos últimos 90 dias, desc.
// Uso: npx tsx scripts/exportar-links-oficiais.ts [--todas]   (--todas inclui as que já têm link oficial)
import { readFileSync, writeFileSync, mkdirSync } from 'fs'
import { createClient } from '@supabase/supabase-js'
import { isLinkOficialMl, semParametrosMatt } from '../lib/ml-afiliado'

const env: Record<string, string> = {}
readFileSync('.env.local', 'utf8').split('\n').forEach(l => { const i = l.indexOf('='); if (i > 0) env[l.slice(0, i).trim()] = l.slice(i + 1).trim() })
const sb = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
const TODAS = process.argv.includes('--todas')
const BLOCO = 25

const csvCampo = (v: unknown) => {
  const s = v == null ? '' : String(v)
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

async function main() {
  const { data: rackets, error } = await sb.from('rackets')
    .select('id, slug, name, publicada, affiliate_url, ml_url')
    .not('affiliate_url', 'is', null)
  if (error) throw new Error(error.message)

  const desde = new Date(Date.now() - 90 * 86_400_000).toISOString()
  const cliques = new Map<number, number>()
  for (let de = 0; ; de += 1000) {
    const { data, error: e } = await sb.from('link_clicks').select('racket_id')
      .eq('is_test', false).gte('created_at', desde).not('racket_id', 'is', null)
      .order('id').range(de, de + 999)
    if (e) throw new Error(e.message)
    for (const c of data ?? []) cliques.set(c.racket_id as number, (cliques.get(c.racket_id as number) ?? 0) + 1)
    if (!data || data.length < 1000) break
  }

  const linhas = (rackets ?? [])
    .filter(r => TODAS || !isLinkOficialMl(r.affiliate_url))
    .map(r => ({ ...r, cliques: cliques.get(r.id) ?? 0, url_produto: r.ml_url ?? semParametrosMatt(r.affiliate_url as string) }))
    .sort((a, b) => Number(b.publicada) - Number(a.publicada) || b.cliques - a.cliques || a.slug.localeCompare(b.slug))

  mkdirSync('tmp', { recursive: true })
  const cab = ['rank', 'slug', 'nome', 'publicada', 'cliques_90d', 'url_produto', 'link_oficial']
  const corpo = linhas.map((r, i) => [i + 1, r.slug, r.name, r.publicada ? 'sim' : 'nao', r.cliques, r.url_produto, ''].map(csvCampo).join(';'))
  writeFileSync('tmp/links-oficiais-ml.csv', '\uFEFF' + [cab.join(';'), ...corpo].join('\r\n') + '\r\n', 'utf8')

  const blocos: string[] = []
  for (let i = 0; i < linhas.length; i += BLOCO) {
    const parte = linhas.slice(i, i + BLOCO)
    blocos.push(`Bloco ${i / BLOCO + 1} (ranks ${i + 1}-${i + parte.length})\n${parte.map(r => r.url_produto).join('\n')}`)
  }
  writeFileSync('tmp/links-oficiais-ml-blocos.txt', blocos.join('\n\n') + '\n', 'utf8')

  console.log(`linhas: ${linhas.length} (publicadas: ${linhas.filter(r => r.publicada).length}) | blocos de ${BLOCO}: ${blocos.length}`)
  console.log('top 10:')
  linhas.slice(0, 10).forEach((r, i) => console.log(`  ${i + 1}. ${r.slug} (${r.cliques} cliques)`))
}
main().catch(e => { console.error(e instanceof Error ? e.message : e); process.exit(1) })
