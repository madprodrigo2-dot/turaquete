// Links de afiliado do Mercado Livre. Regra do programa ML Afiliados (aviso de 2026-12-18): só valem links gerados nas
// ferramentas oficiais do ML (Gerador de link em afiliados.mercadolivre.com.br > Ferramentas). É proibido montar ou editar
// o link (ex.: colar ?matt_word=...&matt_tool=... numa URL) ou gerar links por método automatizado.
// - rackets.affiliate_url: SÓ o link curto do Gerador oficial (validado aqui, nunca montado no código).
// - rackets.ml_url: a URL limpa do anúncio (sem matt_*), usada pelo sync de preços (GeckoAPI) e pelo casamento com achadinhos.

export const MSG_LINK_NAO_OFICIAL =
  'Link de afiliado inválido: gere o link no Gerador de link oficial do ML (afiliados.mercadolivre.com.br > Ferramentas > Gerador de link) e cole o link curto (mercadolivre.com/sec/..., meli.la/...). Não monte nem edite o link.'

function parse(url: string): URL | null {
  try {
    const u = new URL(url.trim())
    return u.protocol === 'https:' || u.protocol === 'http:' ? u : null
  } catch {
    return null
  }
}

// Link curto do Gerador de link oficial? (mercadolivre.com/sec/..., mercadolivre.com.br/social/..., meli.la/...)
export function isLinkOficialMl(url: string | null | undefined): boolean {
  if (!url) return false
  if (/matt_(word|tool)/i.test(url)) return false
  const u = parse(url)
  if (!u) return false
  const host = u.hostname.toLowerCase().replace(/^www\./, '')
  const path = u.pathname
  if (host === 'meli.la') return path.length > 1
  if (host === 'mercadolivre.com') return /^\/sec\/[^/]+/.test(path)
  if (host === 'mercadolivre.com.br') return /^\/social\/[^/]+/.test(path)
  return false
}

// null = ok (inclui vazio, que apaga o link); string = mensagem de erro.
export function validarLinkOficial(url: string | null | undefined): string | null {
  const t = (url ?? '').trim()
  if (!t) return null
  return isLinkOficialMl(t) ? null : MSG_LINK_NAO_OFICIAL
}

// URL do anúncio no ML sem nenhum parâmetro matt_* (mantém os demais, ex.: pdp_filters).
export function semParametrosMatt(url: string): string {
  const u = parse(url)
  if (!u) return url.trim()
  for (const k of [...u.searchParams.keys()]) if (k.toLowerCase().startsWith('matt_')) u.searchParams.delete(k)
  return u.toString()
}

// Normaliza a URL do produto (ml_url): precisa ser um anúncio em mercadolivre.com.br; tira matt_*.
export function normalizarUrlProdutoMl(url: string | null | undefined): { ok: true; url: string | null } | { ok: false; erro: string } {
  const t = (url ?? '').trim()
  if (!t) return { ok: true, url: null }
  const u = parse(t)
  if (!u || !/(^|\.)mercadolivre\.com\.br$/i.test(u.hostname)) {
    return { ok: false, erro: 'URL do produto inválida: cole a URL do anúncio em mercadolivre.com.br (não o link curto de afiliado).' }
  }
  if (isLinkOficialMl(t)) {
    return { ok: false, erro: 'Isso é um link curto de afiliado: cole aqui a URL do anúncio (a da barra do navegador na página do produto).' }
  }
  return { ok: true, url: semParametrosMatt(t) }
}

// Ids de anúncio/produto do ML (MLB123..., MLBU123..., MLB-123...) presentes numa URL ou texto, sem hífen.
export function idsAnuncioMl(texto: string | null | undefined): Set<string> {
  return new Set(((texto ?? '').match(/MLBU?-?\d{6,}/gi) ?? []).map(s => s.toUpperCase().replace('-', '')))
}
