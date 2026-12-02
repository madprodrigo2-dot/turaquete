import type { Metadata } from 'next'
import Link from 'next/link'
import SiteNav from '@/components/SiteNav'
import AchadinhosLista from '@/components/AchadinhosLista'
import { getAchadinhosTodos } from '@/lib/achadinhos-home'

// Lista completa dos achadinhos de beach tennis (Mercado Livre) com filtros na URL. noindex por enquanto (decisão do
// Rodrigo): conteúdo volátil, links de afiliado e quase tudo vem do ML.
export const revalidate = 300

export const metadata: Metadata = {
  title: 'Achadinhos de beach tennis no Mercado Livre',
  description: 'Raquetes, overgrips, bolas e raqueteiras de beach tennis com preço abaixo do preço de referência dos anúncios no Mercado Livre.',
  robots: { index: false, follow: true },
}

export default async function AchadinhosPage() {
  const items = await getAchadinhosTodos()
  return (
    <div className="min-h-screen sand-texture">
      <SiteNav maxWidth="max-w-4xl lg:max-w-7xl" />
      <div className="max-w-4xl lg:max-w-7xl mx-auto px-5 md:px-8 py-8 flex flex-col gap-6">
        <div className="flex flex-col gap-1.5">
          <h1 className="font-heading font-bold text-tinta text-2xl md:text-3xl">Achadinhos de beach tennis</h1>
          <p className="text-tinta/60 text-sm md:text-base">
            Preço atual no Mercado Livre, comparado ao preço de referência que o próprio anúncio informa.
          </p>
          <p className="text-tinta/40 text-xs">
            O percentual é calculado a partir do preço de referência informado em cada anúncio; não verificamos o histórico de preços.
            Preços e estoque mudam a toda hora, confira no anúncio antes de comprar. Links de afiliado. As raquetes que já têm análise
            no Turaquete ficam fora desta lista.
          </p>
        </div>
        {items.length === 0 ? (
          <div className="py-12 text-center flex flex-col items-center gap-2">
            <p className="text-tinta/50 text-sm">Sem achadinhos no momento. Volte daqui a pouco.</p>
            <Link href="/" className="text-xs text-aqua hover:underline font-medium">Voltar para o início</Link>
          </div>
        ) : (
          <AchadinhosLista items={items} />
        )}
      </div>
    </div>
  )
}
