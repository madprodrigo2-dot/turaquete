-- Vitrine curada dos achadinhos (cron /api/cron/achadinhos, lib/achadinhos-curadoria.ts): o código escolhe até 6 raqueteiras,
-- 4 grips/overgrips e 4 bolas (filtros de qualidade + pontuação + máx. 2 por marca + histerese), limpa o título e
-- gera 1-2 frases da Tury a partir de fatos calculados (validadas: sem número/marca que não esteja nos fatos).
-- Mesma tabela, mesmo RLS (sem policies: só service_role).
alter table public.achadinhos
  add column if not exists titulo_curto     text,
  add column if not exists blurb            text,
  add column if not exists blurb_facts_hash text,
  add column if not exists blurb_at         timestamptz,
  add column if not exists curadoria_score  numeric,
  add column if not exists vitrine_secao    text check (vitrine_secao in ('raqueteira', 'overgrip', 'bola')),
  add column if not exists vitrine_rank     integer,
  add column if not exists vitrine_desde    timestamptz;

create index if not exists achadinhos_vitrine_idx on public.achadinhos (vitrine_secao, vitrine_rank) where vitrine_secao is not null;
