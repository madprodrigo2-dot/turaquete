-- ml_url: URL limpa do anúncio no Mercado Livre (sem matt_*). O affiliate_url passa a guardar só o link do Gerador de link
-- oficial do ML (link curto: mercadolivre.com/sec/..., mercadolivre.com.br/social/..., meli.la/...), que o GeckoAPI não
-- consegue ler; o sync de preços e o casamento com achadinhos usam ml_url (fallback: affiliate_url).
-- Aditiva: não altera affiliate_url. Reverter: alter table public.rackets drop column ml_url;
alter table public.rackets add column if not exists ml_url text;

-- Backfill: tira todo parâmetro matt_* do affiliate_url atual e mantém os demais (ex.: pdp_filters).
update public.rackets
set ml_url = nullif(
  regexp_replace(
    regexp_replace(
      regexp_replace(affiliate_url, '([?&])matt_[^=&#]*(=[^&#]*)?', '\1', 'g'),  -- remove cada matt_*=valor
      '([?&])&+', '\1', 'g'),                                                     -- colapsa && / ?&
    '[?&]+$', ''),                                                                -- tira ? ou & no fim
  '')
where affiliate_url is not null
  and ml_url is null
  and affiliate_url ~* 'mercadolivre\.com\.br/';
