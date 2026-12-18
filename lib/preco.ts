// Regras de exibição de preço e de link de afiliado das raquetes do catálogo.
//
// Por que existe (2026-12-18, aviso do programa ML Afiliados): mostrar um preço que já não é o do anúncio é
// propaganda enganosa aos olhos do programa, e mandar ao link de afiliado uma raquete que saiu de linha leva
// o usuário a um anúncio morto. Então:
//  - Preço só aparece se o sync (cron sync-precos) confirmou o valor nos últimos PRECO_MAX_DIAS (10) dias, o último
//    sync não falhou e a raquete está ativa e em linha. Fora disso o site mostra "ver preço no Mercado Livre".
//  - Link de afiliado só se for link do Gerador oficial do ML (isLinkOficialMl) e a raquete estiver ativa
//    (is_active !== false) e em linha (fora_de_linha !== true). affiliate_url antigo montado à mão (?matt_...) nunca é
//    usado: o /ir/[slug] leva ao anúncio limpo (fallback) até o Rodrigo gerar o link oficial.
//
// O cron roda 1x/dia com ~60 raquetes por execução (ciclo de ~5 dias); 10 dias = janela de elegibilidade do cron (TEN_DAYS_MS).

import { isLinkOficialMl } from './ml-afiliado'

export const PRECO_MAX_DIAS = 10
const DIA_MS = 24 * 60 * 60 * 1000

type RacketPreco = {
  price: number | null
  price_updated_at: string | null
  last_sync_status: string | null
  is_active?: boolean | null
  fora_de_linha?: boolean | null
}

export function precoExibivel(r: RacketPreco, agora: number = Date.now()): boolean {
  if (r.price == null || !(Number(r.price) > 0)) return false
  if (r.is_active === false || r.fora_de_linha === true) return false
  // null conta como ok (mesma regra de temLinkEPrecoValidos): só erro explícito do sync esconde.
  if (r.last_sync_status != null && r.last_sync_status !== 'ok') return false
  // Sem data de atualização não há como provar que o preço é atual: não mostra.
  if (!r.price_updated_at) return false
  const t = new Date(r.price_updated_at).getTime()
  if (Number.isNaN(t)) return false
  return agora - t <= PRECO_MAX_DIAS * DIA_MS
}

export function linkAfiliadoPermitido(r: {
  affiliate_url: string | null
  is_active?: boolean | null
  fora_de_linha?: boolean | null
}): boolean {
  return isLinkOficialMl(r.affiliate_url) && r.is_active !== false && r.fora_de_linha !== true
}
