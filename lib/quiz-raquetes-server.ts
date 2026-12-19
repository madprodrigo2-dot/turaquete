import { buscarRaquetas } from './recommend'
import { getDisplayName } from './displayName'
import { QUIZ_PERFIS, montarCartoesQuiz, type QuizRaquetes } from './quiz-raquetes'
import type { ArquetipoSlug } from './quiz-perfil'

// Lista do quiz montada na hora (ISR da /perfil), com o mesmo funil do Tury: nunca diverge do que ele recomendaria.
export async function getQuizRaquetes(): Promise<QuizRaquetes> {
  const cache = new Map<string, ReturnType<typeof buscarRaquetas>>()
  const out = {} as QuizRaquetes
  for (const slug of Object.keys(QUIZ_PERFIS) as ArquetipoSlug[]) {
    const p = QUIZ_PERFIS[slug]
    const k = JSON.stringify(p)
    if (!cache.has(k)) cache.set(k, buscarRaquetas(p))
    const { raquetes } = await cache.get(k)!
    out[slug] = montarCartoesQuiz(raquetes, getDisplayName)
  }
  return out
}
