-- Hash do conteudo da foto de cada achadinho (SHA-256 dos bytes, primeiros 16 bytes em hex). O ML publica a mesma foto
-- com URLs diferentes; comparar a URL como texto nao detecta "a mesma foto exata". Usado pela regra A de
-- lib/achadinhos-similares.ts. Preenchido pelo cron /api/cron/achadinhos (so baixa as fotos novas).
alter table public.achadinhos add column if not exists image_hash text;
create index if not exists achadinhos_image_hash_idx on public.achadinhos (image_hash);
