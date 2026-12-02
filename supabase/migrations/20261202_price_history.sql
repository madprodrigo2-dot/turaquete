-- Historico de precos: 1 linha por sincronizacao bem-sucedida de uma raqueta (sync-precos / GeckoAPI).
-- Serve para comparar o preco de hoje contra a mediana dos pontos anteriores (secao de ofertas, ~30 dias de dados).
-- item_id / user_product_id / affiliate_url / offer_changed permitem separar "o mesmo anuncio baixou" de
-- "o link foi trocado por outro anuncio" (ex.: K-Doze Grafite 899,98 -> 1.499 ao trocar o link).
create table if not exists public.price_history (
  id               bigint generated always as identity primary key,
  racket_id        bigint not null references public.rackets(id) on delete cascade,
  price            numeric not null,
  regular_price    numeric,
  discount_pct     numeric,
  item_id          text,        -- anuncio de ML (data.itemId, ex.: MLB6984135136)
  user_product_id  text,        -- produto de ML (data.userProductId, ex.: MLBU4111390131)
  affiliate_url    text,        -- affiliate_url vigente da raqueta nesse momento
  seller_name      text,
  availability     text,        -- data.availability (ex.: InStock)
  stock_quantity   integer,
  offer_changed    boolean,     -- data.redirect.offerChanged (GeckoAPI resolveu outra oferta que a do link)
  product_changed  boolean,     -- data.redirect.productChanged
  source           text not null default 'geckoapi',
  recorded_at      timestamptz not null default now()
);

create index if not exists price_history_racket_recorded_idx on public.price_history (racket_id, recorded_at desc);

alter table public.price_history enable row level security;  -- sem policies: so service_role acessa
grant select, insert, delete on public.price_history to service_role;
grant usage, select on sequence public.price_history_id_seq to service_role;

-- Ponto inicial: preco atual de cada raqueta publicada com link, com a data do ultimo sync.
insert into public.price_history (racket_id, price, affiliate_url, source, recorded_at)
select id, price, affiliate_url, 'seed_inicial', coalesce(price_updated_at, now())
from public.rackets
where publicada = true and price is not null and affiliate_url is not null;
