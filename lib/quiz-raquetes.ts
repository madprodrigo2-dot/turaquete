// Raquetes do resultado do quiz (/perfil). Desde 2026-12-19 não há mais lista fixa gerada à mão (a antiga,
// de 2026-11-15, ficava desatualizada e trazia raquetes que o Tury já não recomendaria): a lista é montada
// no servidor (lib/quiz-raquetes-server.ts, ISR 1h) com o MESMO funil do Tury (buscarRaquetas: publicada,
// ativa, model_year >= 2024, link oficial do ML) mais elegivelQuiz abaixo. Este arquivo é puro (vai ao cliente).

import type { ArquetipoSlug } from './quiz-perfil'
import type { RacketWithInsights } from './recommend'
import { isLinkOficialMl } from './ml-afiliado'

export interface QuizRaqueteCard {
  slug:           string
  name:           string
  nome_curto:     string
  marca:          string
  price:          number | null
  image_url:      string | null
  destaques:      Array<{ label: string; v: number }>
  custoBeneficio: boolean
  score:          number
}

export type QuizRaquetes = Record<ArquetipoSlug, QuizRaqueteCard[]>

// Ano mínimo: o mesmo da busca por perfil do Tury (buscarRaquetas em lib/recommend.ts).
export const QUIZ_ANO_MINIMO = 2024

type Perfil = { nivel: 'intermediario'; prioridade: 'controle' | 'potencia' | 'equilibrio' }

// muralha/contra-atacante → controle; canhao/dono-da-rede/finalizador → potência; camaleao → equilíbrio.
export const QUIZ_PERFIS: Record<ArquetipoSlug, Perfil> = {
  muralha:           { nivel: 'intermediario', prioridade: 'controle'   },
  'contra-atacante': { nivel: 'intermediario', prioridade: 'controle'   },
  canhao:            { nivel: 'intermediario', prioridade: 'potencia'   },
  'dono-da-rede':    { nivel: 'intermediario', prioridade: 'potencia'   },
  finalizador:       { nivel: 'intermediario', prioridade: 'potencia'   },
  camaleao:          { nivel: 'intermediario', prioridade: 'equilibrio' },
}

// Mesmas regras de quem pode ser recomendado (Tury + Top 3), checadas de novo aqui para o quiz nunca escapar delas:
// publicada, ativa, não fora de linha, ano >= QUIZ_ANO_MINIMO, link do Gerador oficial do ML,
// preço confirmado pelo sync (mesma regra de temLinkEPrecoValidos) e notas do motor calculadas.
export function elegivelQuiz(r: Pick<RacketWithInsights,
  'publicada' | 'is_active' | 'fora_de_linha' | 'model_year' | 'affiliate_url' | 'price' | 'last_sync_status' | 'racket_insights'>): boolean {
  return r.publicada === true
    && r.is_active === true
    && r.fora_de_linha !== true
    && r.model_year != null && r.model_year >= QUIZ_ANO_MINIMO
    && isLinkOficialMl(r.affiliate_url)
    && r.price != null && (r.last_sync_status == null || r.last_sync_status === 'ok')
    && r.racket_insights?.power != null
}

function nomeCurto(r: RacketWithInsights): string {
  const brand = r.brands?.name ?? ''
  let nome = r.name
  if (brand && nome.toLowerCase().startsWith(brand.toLowerCase())) nome = nome.slice(brand.length).trim()
  nome = nome.replace(/\s+\d{4}$/, '').trim()
  return nome || r.name
}

// Igual ao topDims do RacketCard: sem spin/forgiveness, piso 7, desempate rotacionado pelo id.
function destaques(r: RacketWithInsights) {
  const ins = r.racket_insights
  if (!ins) return []
  const c = [
    { label: 'Potência',     v: ins.power           },
    { label: 'Controle',     v: ins.control         },
    { label: 'Conforto',     v: ins.comfort         },
    { label: 'Manuseio',     v: ins.maneuverability },
    { label: 'Estabilidade', v: ins.stability       },
  ]
  const off = r.id % c.length
  return [...c.slice(off), ...c.slice(0, off)]
    .filter((d): d is { label: string; v: number } => d.v != null && d.v >= 7)
    .sort((a, b) => b.v - a.v)
    .slice(0, 2)
}

// Réplica de custoBeneficioBadge() do ChatMessage.
function custoBeneficio(items: Array<{ match_score: number; price: number | null; id: number }>): boolean[] {
  const scored = items.filter(r => r.match_score != null && r.price != null && r.price > 0)
  if (scored.length < 2) return items.map(() => false)
  const prices = scored.map(r => r.price!)
  if (Math.max(...prices) - Math.min(...prices) < 300) return items.map(() => false)
  const max = Math.max(...scored.map(r => r.match_score))
  if (max <= 0) return items.map(() => false)
  const near = scored.filter(r => max - r.match_score <= 0.3)
  if (near.length === 0) return items.map(() => false)
  const cheapest = near.reduce((p, c) => (c.price! < p.price! ? c : p))
  return items.map(r => r.id === cheapest.id)
}

// Ranking do Tury (já ordenado) → até 6 cartões, 1 por marca, só elegíveis.
export function montarCartoesQuiz(
  ranking: Array<RacketWithInsights & { match_score: number }>,
  nomeExibicao: (r: RacketWithInsights) => string,
): QuizRaqueteCard[] {
  const marcas = new Set<string>()
  const top = ranking.filter(elegivelQuiz).filter(r => {
    const m = r.brands?.name ?? ''
    if (marcas.has(m)) return false
    marcas.add(m)
    return true
  }).slice(0, 6)
  const cb = custoBeneficio(top)
  return top.map((r, i) => ({
    slug: r.slug, name: nomeExibicao(r), nome_curto: nomeCurto(r), marca: r.brands?.name ?? '',
    price: r.price, image_url: r.image_url, destaques: destaques(r), custoBeneficio: cb[i], score: r.match_score,
  }))
}
