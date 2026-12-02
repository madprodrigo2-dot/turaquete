-- Achadinhos de beach tennis: candidatos com desconto trazidos do Mercado Livre (GeckoAPI, tipo plp) pelo cron
-- /api/cron/achadinhos. Uma linha por anuncio (item_id). So raquetes, overgrips, bolas e raqueteiras de beach tennis.
-- ATENCAO (copy): regular_price e o preco de referencia que o ML declara, nao um historico verificado. A tela deve
-- dizer "preco no Mercado Livre" / "visto por R$ X", nunca "promocao real" nem "menor preco".
create table if not exists public.achadinhos (
  item_id            text primary key,          -- anuncio de ML (ex.: MLB6984135136)
  user_product_id    text,
  categoria          text not null check (categoria in ('raquete', 'overgrip', 'bola', 'raqueteira')),
  name               text not null,
  url                text not null,             -- URL do anuncio especifico (sem tag de afiliado; a tag entra na hora de exibir)
  image_url          text,
  price              numeric not null,
  regular_price      numeric not null,          -- referencia declarada pelo ML
  discount_pct       integer not null,          -- calculado por nos: 1 - price/regular_price
  seller_name        text,
  is_official_store  boolean not null default false,
  free_shipping      boolean not null default false,
  is_full            boolean not null default false,
  rating             numeric,
  promotion_type     text,
  installment_text   text,
  first_seen_at      timestamptz not null default now(),
  first_seen_price   numeric not null,          -- preco na primeira vez que o vimos (base do "visto por R$ X")
  last_seen_at       timestamptz not null default now(),
  seen_count         integer not null default 1,
  ativo              boolean not null default true   -- false = nao apareceu na ultima busca
);

create index if not exists achadinhos_ativo_desconto_idx on public.achadinhos (ativo, discount_pct desc);

alter table public.achadinhos enable row level security;  -- sem policies: so service_role acessa
grant select, insert, update, delete on public.achadinhos to service_role;
