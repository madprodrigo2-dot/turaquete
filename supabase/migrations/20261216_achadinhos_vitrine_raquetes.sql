-- Raquetes de volta na vitrine curada dos achadinhos (seção 'raquete', 6 itens, máx. 2 por marca). Quando o anúncio casa com
-- uma ficha PUBLICADA do catálogo, ficha_slug guarda o slug e o cartão leva à ficha (/raquetes/[slug]).
alter table public.achadinhos drop constraint if exists achadinhos_vitrine_secao_check;
alter table public.achadinhos add constraint achadinhos_vitrine_secao_check
  check (vitrine_secao in ('raquete', 'raqueteira', 'overgrip', 'bola'));
alter table public.achadinhos add column if not exists ficha_slug text;
