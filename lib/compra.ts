// Destino do botão de compra (puro: roda no servidor e no navegador).
//
// Desde 2026-12-19 (pedido do Rodrigo: "mejor q vaya directo a Meli"), o botão aponta DIRETO para o destino, sem passar
// pela rota /ir/. Para continuar cumprindo a regra do programa ML Afiliados (tráfego não orgânico não pode chegar ao link
// de afiliado), o HTML sai com o destino LIMPO (anúncio sem tag) e o componente BuyLink troca para o link oficial do
// Gerador (meli.la) só quando há interação humana (mouse por cima, foco do teclado, toque). Robô que lê o HTML ou dispara
// click() sem interação vai ao anúncio limpo. O clique é registrado à parte, por beacon, em /api/click.
//
// Mesma prioridade que o /ir/[slug] usava (e ainda usa, para URLs antigas indexadas):
//  a. link do Gerador oficial + ativa e em linha     → humano: link oficial; limpo: ml_url sem matt_ (ou a ficha)
//  b. sem link oficial, ativa e em linha             → anúncio limpo (ml_url, ou o affiliate_url antigo sem matt_)
//  c. com affiliate_url, mas inativa ou fora de linha → busca do ML (sem tag)
//  d. sem affiliate_url + SEARCH_FALLBACK_UNCOVERED    → busca do ML
//  e. source_url                                      → site oficial
//  f. nada                                            → null (sem botão)
import { linkAfiliadoPermitido } from './preco'
import { semParametrosMatt, isLinkOficialMl } from './ml-afiliado'
import { buildMlSearchUrl, SEARCH_FALLBACK_UNCOVERED } from './ml-search'

export type TipoCompra = 'afiliado' | 'oficial' | 'busca'

export interface DestinoCompra {
  humano: string           // href depois de interação humana (link oficial quando há; senão igual a `limpo`)
  limpo: string            // href no HTML e para robôs (nunca tem tag de afiliado)
  tipo: TipoCompra
  destination_type: 'ml' | 'oficial'
}

export interface RaqueteCompra {
  slug: string
  name: string
  affiliate_url: string | null
  ml_url?: string | null
  source_url?: string | null
  is_active?: boolean | null
  fora_de_linha?: boolean | null
  brands?: { name: string; slug?: string } | null
}

export function destinoCompraRaquete(r: RaqueteCompra): DestinoCompra | null {
  if (r.affiliate_url && linkAfiliadoPermitido(r)) {
    const limpo = r.ml_url ? semParametrosMatt(r.ml_url) : `/raquetes/${r.slug}`
    return { humano: r.affiliate_url, limpo, tipo: 'afiliado', destination_type: 'ml' }
  }
  if ((r.ml_url || r.affiliate_url) && r.is_active !== false && r.fora_de_linha !== true) {
    const u = semParametrosMatt((r.ml_url ?? r.affiliate_url) as string)
    return { humano: u, limpo: u, tipo: 'oficial', destination_type: 'ml' }
  }
  if (r.affiliate_url || SEARCH_FALLBACK_UNCOVERED) {
    const u = buildMlSearchUrl(r)
    return { humano: u, limpo: u, tipo: 'busca', destination_type: 'ml' }
  }
  if (r.source_url) {
    return { humano: r.source_url, limpo: r.source_url, tipo: 'oficial', destination_type: r.source_url.includes('mercadolivre.com.br') ? 'ml' : 'oficial' }
  }
  return null
}

// Achadinho: o anúncio vem do banco (url) e o link oficial é o que o Rodrigo gerou (achadinhos.link_oficial).
// Só aceita anúncio do próprio Mercado Livre.
export function destinoCompraAchadinho(a: { url: string; link_oficial?: string | null }): { humano: string; limpo: string } | null {
  let limpo: string
  try {
    const u = new URL(a.url)
    if (!/(^|\.)mercadolivre\.com\.br$/.test(u.hostname)) return null
    limpo = semParametrosMatt(a.url)
  } catch {
    return null
  }
  const oficial = typeof a.link_oficial === 'string' && isLinkOficialMl(a.link_oficial) ? a.link_oficial : null
  return { humano: oficial ?? limpo, limpo }
}
