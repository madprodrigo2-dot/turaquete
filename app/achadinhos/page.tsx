import type { Metadata } from 'next'
import Link from 'next/link'
import SiteNav from '@/components/SiteNav'
import AchadinhosLista from '@/components/AchadinhosLista'
import AchadinhosInfo from '@/components/AchadinhosInfo'
import AchadinhoCardView from '@/components/AchadinhoCardView'
import { getAchadinhosTodos, getVitrine } from '@/lib/achadinhos-home'
import { SECOES, type SecaoVitrine } from '@/lib/achadinhos-curadoria'

// Achadinhos de beach tennis (Mercado Livre). Vitrine curada pelo cron (lib/achadinhos-curadoria.ts): raqueteiras, grips e
// bolinhas, com título limpo e frase da Tury. Se a vitrine tiver menos de 4 itens, volta à lista antiga (filtros por URL).
// noindex por enquanto (decisão do Rodrigo): conteúdo volátil, links de afiliado e quase tudo vem do ML.
export const revalidate = 300

export const metadata: Metadata = {
  title: 'Achadinhos de beach tennis no Mercado Livre',
  description: 'Raquetes, raqueteiras, grips e bolinhas de beach tennis bem avaliados no Mercado Livre, escolhidos pelo Turaquete.',
  robots: { index: false, follow: true },
}

const TITULO_SECAO: Record<SecaoVitrine, string> = { raquete: 'Raquetes', raqueteira: 'Raqueteiras', overgrip: 'Grips e overgrips', bola: 'Bolinhas' }

export default async function AchadinhosPage() {
  const vitrine = await getVitrine()
  const curada = vitrine.total >= 4
  const items = curada ? [] : await getAchadinhosTodos()
  return (
    <div className="min-h-screen sand-texture">
      <SiteNav maxWidth="max-w-4xl lg:max-w-7xl" />
      <div className="bg-tinta">
        <div className="max-w-4xl lg:max-w-7xl mx-auto px-5 md:px-8 py-8 flex flex-col gap-1.5">
          <h1 className="flex items-center font-heading font-bold text-white text-[clamp(1.05rem,5.4vw,1.5rem)] md:text-3xl leading-tight">
            <span>Achadinhos de beach tennis</span> <AchadinhosInfo incluiCatalogo curada={curada} claro />
          </h1>
          <p className="text-white/80 text-sm md:text-base">
            {curada
              ? 'Raquetes e acessórios com boa nota no Mercado Livre. Preço atual do anúncio; confira no Mercado Livre antes de comprar.'
              : 'Preço atual no Mercado Livre, comparado ao preço de referência que o próprio anúncio informa.'}
          </p>
        </div>
      </div>
      <div className="max-w-4xl lg:max-w-7xl mx-auto px-5 md:px-8 py-8 flex flex-col gap-6">
        {curada ? (
          <div className="flex flex-col gap-8">
            {SECOES.filter(s => vitrine.secoes[s].length > 0).map(s => (
              <section key={s} className="flex flex-col gap-3" aria-labelledby={`secao-${s}`}>
                <h2 id={`secao-${s}`} className="font-heading font-bold text-tinta text-lg md:text-xl">{TITULO_SECAO[s]}</h2>
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                  {vitrine.secoes[s].map(it => <AchadinhoCardView key={it.item_id} it={it} origem="lista" />)}
                </div>
              </section>
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="py-12 text-center flex flex-col items-center gap-2">
            <p className="text-tinta/80 text-sm">Sem achadinhos no momento. Volte daqui a pouco.</p>
            <Link href="/" className="text-xs text-tinta hover:underline font-medium">Voltar para o início</Link>
          </div>
        ) : (
          <AchadinhosLista items={items} />
        )}
      </div>
    </div>
  )
}
