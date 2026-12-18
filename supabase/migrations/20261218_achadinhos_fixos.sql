-- Achadinhos fixos (2026-12-18): a vitrine deixa de ser escolhida automaticamente e passa a mostrar só os itens marcados
-- como fixos (lista escolhida à mão, carregada por scripts/importar-links-achadinhos.ts).
--   link_oficial     : link curto do Gerador oficial do ML (meli.la/...), gerado pelo Rodrigo. Nunca montado por código.
--   fixo / fixo_rank : item da vitrine fixa e sua ordem dentro da categoria.
--   fixo_sync_at / fixo_sync_status : último refresco de preço/disponibilidade pelo cron (GeckoAPI pdp).
alter table achadinhos
  add column if not exists link_oficial text,
  add column if not exists fixo boolean not null default false,
  add column if not exists fixo_rank integer,
  add column if not exists fixo_sync_at timestamptz,
  add column if not exists fixo_sync_status text;

create index if not exists achadinhos_fixo_idx on achadinhos (fixo) where fixo;
