// Carrega em rackets.affiliate_url os links que o Rodrigo gerou À MÃO no Gerador de link oficial do ML e colou na coluna
// link_oficial da planilha (tmp/links-oficiais-ml.csv, gerada por scripts/exportar-links-oficiais.ts).
// Este script NÃO gera nem monta link: só valida e grava o que veio da ferramenta oficial (regras do programa ML Afiliados).
//
// Uso: npx tsx scripts/importar-links-oficiais.ts [arquivo.csv] [--apply] [--verificar]
//   (padrão: dry-run, nada é gravado)
//   --apply      grava no banco
//   --verificar  abre cada link curto (sem seguir para fora do ML) e confere se leva ao mesmo anúncio (id MLB) do ml_url.
//                Desligado por padrão: cada verificação é uma visita ao link de afiliado, que o ML pode contar como clique.
// Imprime só contagens e slugs; nunca segredos.
import { readFileSync } from 'fs'
import { createClient } from '@supabase/supabase-js'
import { isLinkOficialMl, MSG_LINK_NAO_OFICIAL, idsAnuncioMl } from '../lib/ml-afiliado'

const env: Record<string, string> = {}
readFileSync('.env.local', 'utf8').split('\n').forEach(l => { const i = l.indexOf('='); if (i > 0) env[l.slice(0, i).trim()] = l.slice(i + 1).trim() })
const sb = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

const args = process.argv.slice(2)
const APPLY = args.includes('--apply')
const VERIFICAR = args.includes('--verificar')
const ARQ = args.find(a => !a.startsWith('--')) ?? 'tmp/links-oficiais-ml.csv'

// CSV com ; (ou , se o Excel trocar), aspas duplas opcionais. Devolve linhas como objetos pelo cabeçalho.
function lerCsv(texto: string): Record<string, string>[] {
  const t = texto.replace(/^\uFEFF/, '')
  const sep = (t.split(/\r?\n/)[0].match(/;/g)?.length ?? 0) >= 1 ? ';' : ','
  const rows: string[][] = []
  let campo = '', linha: string[] = [], aspas = false
  for (let i = 0; i < t.length; i++) {
    const c = t[i]
    if (aspas) {
      if (c === '"' && t[i + 1] === '"') { campo += '"'; i++ }
      else if (c === '"') aspas = false
      else campo += c
    } else if (c === '"') aspas = true
    else if (c === sep) { linha.push(campo); campo = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++
      linha.push(campo); rows.push(linha); linha = []; campo = ''
    } else campo += c
  }
  if (campo || linha.length) { linha.push(campo); rows.push(linha) }
  const [cab, ...resto] = rows.filter(r => r.some(x => x.trim()))
  const nomes = cab.map(h => h.trim().toLowerCase())
  return resto.map(r => Object.fromEntries(nomes.map((h, i) => [h, (r[i] ?? '').trim()])))
}

const HOST_ML = /(^|\.)(mercadolivre\.com(\.br)?|mercadolibre\.com|meli\.la)$/i

// Segue redirecionamentos só dentro de hosts do ML (máx. 6) e devolve os ids MLB vistos no caminho.
async function resolverIds(url: string): Promise<{ ids: Set<string>; final: string | null; erro?: string }> {
  const ids = new Set<string>()
  let atual = url
  for (let salto = 0; salto < 6; salto++) {
    let res: Response
    try {
      res = await fetch(atual, { method: 'GET', redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (link-check)' }, signal: AbortSignal.timeout(10_000) })
    } catch (e) {
      return { ids, final: null, erro: e instanceof Error ? e.message : String(e) }
    }
    idsAnuncioMl(atual).forEach(i => ids.add(i))
    const loc = res.headers.get('location')
    if (res.status >= 300 && res.status < 400 && loc) {
      const prox = new URL(loc, atual)
      if (!HOST_ML.test(prox.hostname)) return { ids, final: prox.toString(), erro: `redireciona para fora do ML (${prox.hostname})` }
      atual = prox.toString()
      continue
    }
    if (res.ok) {
      try { const html = await res.text(); idsAnuncioMl(html.slice(0, 200_000)).forEach(i => ids.add(i)) } catch { /* corpo opcional */ }
    }
    return { ids, final: atual }
  }
  return { ids, final: atual, erro: 'redirecionamentos demais' }
}

async function main() {
  const linhas = lerCsv(readFileSync(ARQ, 'utf8'))
  if (linhas.length && !('slug' in linhas[0] && 'link_oficial' in linhas[0])) {
    throw new Error('CSV sem as colunas slug e link_oficial')
  }
  const preenchidas = linhas.filter(l => l.link_oficial)
  const { data: rackets, error } = await sb.from('rackets').select('id, slug, affiliate_url, ml_url')
  if (error) throw new Error(error.message)
  const porSlug = new Map((rackets ?? []).map(r => [r.slug as string, r]))

  const vistos = new Map<string, string>()
  const res = { ok: [] as string[], igual: [] as string[], invalido: [] as string[], semSlug: [] as string[], duplicado: [] as string[], divergente: [] as string[], naoVerificado: [] as string[] }
  const updates: Array<{ id: number; slug: string; url: string }> = []

  for (const l of preenchidas) {
    const url = l.link_oficial.trim()
    const r = porSlug.get(l.slug)
    if (!r) { res.semSlug.push(l.slug); continue }
    if (!isLinkOficialMl(url)) { res.invalido.push(l.slug); continue }
    if (vistos.has(url)) { res.duplicado.push(`${l.slug} (= ${vistos.get(url)})`); continue }
    vistos.set(url, l.slug)
    if (r.affiliate_url === url) { res.igual.push(l.slug); continue }

    if (VERIFICAR) {
      const esperados = idsAnuncioMl(r.ml_url)
      const v = await resolverIds(url)
      if (v.erro && v.ids.size === 0) res.naoVerificado.push(`${l.slug}: ${v.erro}`)
      else if (esperados.size > 0 && v.ids.size > 0 && ![...esperados].some(i => v.ids.has(i))) {
        res.divergente.push(`${l.slug}: esperado ${[...esperados].join('/')} | link leva a ${[...v.ids].slice(0, 3).join('/')}`)
        continue
      } else if (v.ids.size === 0) res.naoVerificado.push(`${l.slug}: sem id MLB no destino`)
      await new Promise(ok => setTimeout(ok, 800))
    }
    updates.push({ id: r.id as number, slug: l.slug, url })
  }

  if (APPLY) {
    for (const u of updates) {
      const { error: e } = await sb.from('rackets').update({ affiliate_url: u.url }).eq('id', u.id)
      if (e) { console.error(`  falhou ${u.slug}: ${e.message}`); continue }
      res.ok.push(u.slug)
    }
  }

  console.log(`${APPLY ? 'APPLY' : 'DRY-RUN (nada gravado; use --apply)'} | arquivo: ${ARQ}`)
  console.log(`linhas: ${linhas.length} | com link_oficial: ${preenchidas.length}`)
  console.log(`${APPLY ? 'gravados' : 'seriam gravados'}: ${APPLY ? res.ok.length : updates.length}`)
  console.log(`já iguais no banco: ${res.igual.length}`)
  const lista = (titulo: string, xs: string[]) => { if (xs.length) { console.log(`${titulo}: ${xs.length}`); xs.forEach(x => console.log(`  - ${x}`)) } }
  lista('INVÁLIDOS (não são do Gerador oficial)', res.invalido)
  if (res.invalido.length) console.log(`  ${MSG_LINK_NAO_OFICIAL}`)
  lista('slug não encontrado', res.semSlug)
  lista('link repetido em outra linha', res.duplicado)
  lista('DIVERGENTES (link leva a outro anúncio; não gravados)', res.divergente)
  lista('não verificados (gravados mesmo assim)', res.naoVerificado)
  if (APPLY && res.ok.length) console.log('Depois: npx tsx scripts/revalidate.ts --todas  (atualiza as fichas em produção)')
}
main().catch(e => { console.error(e instanceof Error ? e.message : e); process.exit(1) })
