import { isLinkOficialMl } from './ml-afiliado'

// Classificação das raquetes em /admin/afiliados (chips e coluna "Tipo").
export type TipoAfiliado = 'afiliado' | 'inativos' | 'fora_linha' | 'sem_preco' | 'montado' | 'source' | 'sem_link'

export interface LinhaAfiliado {
  is_active: boolean | null
  fora_de_linha?: boolean | null
  affiliate_url: string | null
  source_url: string | null
  price_updated_at: string | null
}

// Sem link oficial do Gerador do ML: se a raquete está inativa ou fora de linha, o /ir já leva à busca do ML sem tag e não
// vale a pena gerar link (fora_linha). Só as ativas e em linha contam como "refazer" (montado): hoje vão ao anúncio limpo
// sem tag (sem comissão) até o Rodrigo gerar o link oficial.
export function tipoAfiliado(r: LinhaAfiliado): TipoAfiliado {
  const foraDeUso = r.is_active === false || r.fora_de_linha === true
  if (foraDeUso && r.affiliate_url && !isLinkOficialMl(r.affiliate_url)) return 'fora_linha'
  if (foraDeUso && r.affiliate_url)                                       return 'inativos'
  if (r.affiliate_url && !isLinkOficialMl(r.affiliate_url))              return 'montado'
  if (r.affiliate_url && !r.price_updated_at)                             return 'sem_preco'
  if (r.affiliate_url)                                                    return 'afiliado'
  if (r.source_url)                                                       return 'source'
  return 'sem_link'
}
