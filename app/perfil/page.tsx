import type { Metadata } from 'next'
import QuizPerfilClient, { type ComprasQuiz } from '@/components/QuizPerfilClient'
import { QUIZ_RAQUETES } from '@/lib/quiz-raquetes'
import { getRaquetasPorSlug } from '@/lib/recommend'
import { destinoCompraRaquete } from '@/lib/compra'

// Destinos dos botões das raquetes do resultado (lib/compra.ts): mesmo ISR de 1h das fichas.
export const revalidate = 3600
export const metadata: Metadata = {
  title: 'Qual é o seu perfil de jogador de beach tennis?',
  description:
    'Descubra se você é Muralha, Canhão, Finalizador, Dono da Rede, Contra-Atacante ou Camaleão. Quiz gratuito de 7 perguntas baseado nos estilos de jogo do tênis profissional.',
  openGraph: {
    title: 'Qual é o seu perfil de jogador de beach tennis?',
    description: 'Quiz gratuito · 7 perguntas · resultado na hora.',
    url: 'https://www.turaquete.com.br/perfil',
    siteName: 'Turaquete',
    locale: 'pt_BR',
    type: 'website',
  },
  alternates: {
    canonical: 'https://www.turaquete.com.br/perfil',
  },
}

export default async function PerfilPage() {
  const slugs = [...new Set(Object.values(QUIZ_RAQUETES).flat().map(c => c.slug))]
  const compras: ComprasQuiz = {}
  for (const r of await getRaquetasPorSlug(slugs).catch(() => [])) {
    const d = destinoCompraRaquete(r)
    if (d) compras[r.slug] = { limpo: d.limpo, humano: d.humano, tipo: d.tipo }
  }
  return (
    <div className="min-h-screen sand-texture">
      <div className="w-full md:max-w-[760px] md:mx-auto min-h-screen">
        <QuizPerfilClient compras={compras} />
      </div>
    </div>
  )
}
