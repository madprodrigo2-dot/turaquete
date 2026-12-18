// Define a lista de ACHADINHOS FIXOS e carrega em achadinhos.link_oficial os links que o Rodrigo gerou À MÃO no Gerador
// oficial do ML (coluna link_oficial da planilha, chave item_id). A ordem das linhas é a ordem na vitrine (fixo_rank,
// contada dentro de cada categoria). Itens da tabela que NÃO estão no CSV deixam de ser fixos.
// Este script NÃO gera nem monta link: só valida o formato (lib/ml-afiliado) e grava. Não abre os links (cada visita
// automática ao link de afiliado seria tráfego não orgânico). Linha sem link_oficial vira fixo mesmo assim
// (o /ir/achadinho leva ao anúncio limpo, sem tag).
//
// Uso: npx tsx scripts/importar-links-achadinhos.ts [tmp/achadinhos-estaticos-30.csv] [--apply]
//   (padrão: dry-run, nada é gravado). Imprime só contagens e item_ids; nunca segredos.
import { readFileSync } from 'fs'
import { createClient } from '@supabase/supabase-js'
import { isLinkOficialMl, MSG_LINK_NAO_OFICIAL } from '../lib/ml-afiliado'

const env: Record<string, string> = {}
readFileSync('.env.local', 'utf8').split('\n').forEach(l => { const i = l.indexOf('='); if (i > 0) env[l.slice(0, i).trim()] = l.slice(i + 1).trim() })
const sb = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

const args = process.argv.slice(2)
const APPLY = args.includes('--apply')
const ARQ = args.find(a => !a.startsWith('--')) ?? 'tmp/achadinhos-estaticos-30.csv'

// CSV simples com ; (gerado por nós; sem aspas com separador dentro).
function lerCsv(texto: string): Record<string, string>[] {
  const linhas = texto.replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim())
  const sep = linhas[0].includes(';') ? ';' : ','
  const cab = linhas[0].split(sep).map(h => h.trim().toLowerCase())
  return linhas.slice(1).map(l => { const c = l.split(sep); return Object.fromEntries(cab.map((h, i) => [h, (c[i] ?? '').trim()])) })
}

async function main() {
  const linhas = lerCsv(readFileSync(ARQ, 'utf8'))
  if (!linhas.length || !('item_id' in linhas[0])) throw new Error('CSV sem coluna item_id')

  const ids = linhas.map(l => l.item_id)
  const { data: existentes, error } = await sb.from('achadinhos').select('item_id, categoria, link_oficial, fixo, fixo_rank').in('item_id', ids)
  if (error) throw new Error(`achadinhos: ${error.message} (migração 20261218_achadinhos_fixos.sql aplicada?)`)
  const porId = new Map((existentes ?? []).map(e => [e.item_id as string, e]))

  const rankPorCat = new Map<string, number>()
  const plano: Array<{ item_id: string; link_oficial: string | null; fixo_rank: number }> = []
  const faltando: string[] = [], invalidos: string[] = [], repetidos: string[] = []
  const vistos = new Set<string>(), linksVistos = new Set<string>()
  for (const l of linhas) {
    const ex = porId.get(l.item_id)
    if (!ex) { faltando.push(l.item_id); continue }
    if (vistos.has(l.item_id)) { repetidos.push(l.item_id); continue }
    vistos.add(l.item_id)
    const link = l.link_oficial || null
    if (link && !isLinkOficialMl(link)) { invalidos.push(l.item_id); continue }
    if (link && linksVistos.has(link)) { repetidos.push(`${l.item_id} (link repetido)`); continue }
    if (link) linksVistos.add(link)
    const cat = String(ex.categoria)
    const rank = (rankPorCat.get(cat) ?? 0) + 1
    rankPorCat.set(cat, rank)
    plano.push({ item_id: l.item_id, link_oficial: link, fixo_rank: rank })
  }

  const { data: fixosAtuais } = await sb.from('achadinhos').select('item_id').eq('fixo', true)
  const deixam = (fixosAtuais ?? []).map(f => f.item_id as string).filter(id => !vistos.has(id))

  console.log(`${APPLY ? 'APPLY' : 'DRY-RUN'} · arquivo ${ARQ}`)
  console.log(`linhas: ${linhas.length} · viram fixos: ${plano.length} (com link oficial: ${plano.filter(p => p.link_oficial).length})`)
  console.log(`por categoria: ${[...rankPorCat.entries()].map(([c, n]) => `${c} ${n}`).join(', ')}`)
  console.log(`deixam de ser fixos: ${deixam.length}`)
  if (faltando.length) console.log(`não estão na tabela achadinhos (ignorados): ${faltando.join(', ')}`)
  if (invalidos.length) console.log(`link não oficial (ignorados): ${invalidos.join(', ')} · ${MSG_LINK_NAO_OFICIAL}`)
  if (repetidos.length) console.log(`repetidos (ignorados): ${repetidos.join(', ')}`)
  if (!APPLY) { console.log('Nada gravado. Rode com --apply para gravar.'); return }

  if (deixam.length) {
    const { error: e } = await sb.from('achadinhos').update({ fixo: false, fixo_rank: null }).in('item_id', deixam)
    if (e) throw new Error(`desmarcar fixos: ${e.message}`)
  }
  let ok = 0
  for (const p of plano) {
    // fixo_sync_at null => o cron refresca preço/disponibilidade na próxima corrida.
    const { error: e } = await sb.from('achadinhos').update({ fixo: true, fixo_rank: p.fixo_rank, link_oficial: p.link_oficial, fixo_sync_at: null }).eq('item_id', p.item_id)
    if (e) { console.log(`erro em ${p.item_id}: ${e.message}`); continue }
    ok++
  }
  console.log(`gravados: ${ok}/${plano.length}`)
}

main().catch(e => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1) })
