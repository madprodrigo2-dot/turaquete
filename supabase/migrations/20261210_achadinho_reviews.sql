-- Opiniões de compradores do Mercado Livre por achadinho (GeckoAPI, tipo review, só a página 0: até 15 avaliações).
-- Preenchida pelo cron /api/cron/achadinhos: 1 crédito por anúncio, refresco a cada 15 dias (erro: tenta de novo após 1 dia).
-- `reviews` guarda só as até 5 escolhidas por lib/achadinhos-reviews.ts (selecionarReviews), já no formato da tela.
-- ATENCAO (copy): sempre "no Mercado Livre" junto da nota; o Turaquete não edita nem escolhe as opiniões pela nota.
create table if not exists public.achadinho_reviews (
  item_id     text primary key,                 -- mesmo item_id de public.achadinhos (sem FK: o achadinho pode sumir e voltar)
  fetched_at  timestamptz not null default now(),
  status      text not null check (status in ('ok', 'vazio', 'erro')),
  n_reviews   integer not null default 0,       -- avaliações lidas na página 0 (não é o total do anúncio)
  has_more    boolean not null default false,   -- o ML tem mais páginas (a tela mostra "15+")
  avg_rating  numeric,                          -- média das notas lidas
  reviews     jsonb not null default '[]'::jsonb
);

alter table public.achadinho_reviews enable row level security;  -- sem policies: só service_role acessa
grant select, insert, update, delete on public.achadinho_reviews to service_role;
