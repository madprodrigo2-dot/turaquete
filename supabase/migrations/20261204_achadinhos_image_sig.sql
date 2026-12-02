-- Assinatura da foto (16x16 em cinza, 512 caracteres hex) para comparar fotos por diferença de pixels (regra F de agrupamento).
alter table public.achadinhos add column if not exists image_sig text;
