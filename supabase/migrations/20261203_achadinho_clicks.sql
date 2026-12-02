-- Cliques nos achadinhos (rota /ir/achadinho/[item_id]). Tabela PROPRIA, separada de link_clicks de proposito:
-- os cliques de achadinhos nao podem entrar nas estatisticas das raquetas do catalogo (admin/analise, admin/cliques,
-- admin/ranking, admin/precos, daily-summary leem so link_clicks). Nenhum painel le esta tabela sem pedido explicito.
create table if not exists public.achadinho_clicks (
  id                  bigint generated always as identity primary key,
  created_at          timestamptz not null default now(),
  item_id             text not null,             -- anuncio de ML (ex.: MLB6984135136)
  categoria           text,
  name                text,
  price               numeric,                   -- preco visto no momento do clique
  regular_price       numeric,
  discount_pct        integer,
  seller_name         text,
  destination_url     text,                      -- URL de ML para onde a pessoa foi (com a tag de afiliado)
  origem              text,                      -- 'home' (carrossel) ou 'lista' (/achadinhos)
  is_test             boolean not null default false,   -- admin, bot ou cookie de teste
  referrer            text,
  user_agent          text,
  ip_hash             text,
  pais                text,
  has_ga_cookie       boolean,
  has_session_cookie  boolean
);

create index if not exists achadinho_clicks_item_idx on public.achadinho_clicks (item_id, created_at desc);
create index if not exists achadinho_clicks_created_idx on public.achadinho_clicks (created_at desc);

alter table public.achadinho_clicks enable row level security;  -- sem policies: so service_role acessa
grant select, insert, delete on public.achadinho_clicks to service_role;
grant usage, select on sequence public.achadinho_clicks_id_seq to service_role;
