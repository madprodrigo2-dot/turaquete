-- Verificação da ficha do anúncio (pdp) para raquetes de marca não confiável: guarda o resultado e as medidas para não consultar de novo.
alter table public.achadinhos
  add column if not exists ficha_ok boolean,
  add column if not exists ficha_motivo text,
  add column if not exists ficha_esp_mm integer,
  add column if not exists ficha_peso_g integer,
  add column if not exists ficha_comp_cm numeric,
  add column if not exists ficha_checked_at timestamptz;
