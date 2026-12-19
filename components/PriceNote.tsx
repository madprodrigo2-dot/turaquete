import BuyLink from './BuyLink'
import type { DestinoCompra } from '@/lib/compra'

interface Props {
  updatedAt?: string | null
  compra?: Pick<DestinoCompra, 'limpo' | 'humano' | 'tipo'> | null
  slug?: string | null
  className?: string
}

export default function PriceNote({ updatedAt, compra, slug, className = '' }: Props) {
  const updatedLabel = updatedAt
    ? new Date(updatedAt).toLocaleDateString('pt-BR', {
        day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'America/Sao_Paulo',
      })
    : null

  return (
    <p className={`text-[10px] text-tinta/40 leading-snug ${className}`}>
      Preço de referência.{' '}
      {compra && slug ? (
        <BuyLink
          limpo={compra.limpo}
          humano={compra.humano}
          beacon={{ kind: 'raquete', slug }}
          afiliado={compra.tipo === 'afiliado'}
          className="underline underline-offset-2 hover:text-aqua transition-colors"
        >
          Confira o valor atual no Mercado Livre
        </BuyLink>
      ) : (
        'Confira o valor atual na loja'
      )}
      .
      {updatedLabel && (
        <span className="text-tinta/30"> Atualizado em {updatedLabel}.</span>
      )}
    </p>
  )
}
