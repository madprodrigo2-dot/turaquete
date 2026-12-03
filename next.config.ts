import type { NextConfig } from "next";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const _pkg = require('./package.json') as { version: string }
const _sha = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? ''

// Horário de Brasília: BRT = UTC-3 (sem horário de verão desde 2019)
const _brt  = new Date(Date.now() - 3 * 60 * 60 * 1000)
const _dd   = String(_brt.getUTCDate()).padStart(2, '0')
const _mm   = String(_brt.getUTCMonth() + 1).padStart(2, '0')
const _hhmm = `${String(_brt.getUTCHours()).padStart(2, '0')}:${String(_brt.getUTCMinutes()).padStart(2, '0')}`

// Versão vem direto do package.json — atualizada manualmente a cada deploy
// "v0.3.279 · 17/06 14:30 BRT"
const _buildLabel = `v${_pkg.version} · ${_dd}/${_mm} ${_hhmm} BRT`

const nextConfig: NextConfig = {
  // Slugs renomeados: a URL antiga já foi submetida ao Google, então redireciona de forma permanente (Next usa 308, equivalente ao 301 para o Google).
  async redirects() {
    return [
      { source: '/raquetes/mormaii-vini-font-iii', destination: '/raquetes/mormaii-vini-font-legacy', permanent: true },
      { source: '/ir/mormaii-vini-font-iii', destination: '/ir/mormaii-vini-font-legacy', permanent: true },
    ]
  },
  // O cron dos achadinhos importa o sharp dinamicamente: sem isto o binário nativo (linux-x64) não entra no bundle da função.
  outputFileTracingIncludes: {
    '/api/cron/achadinhos': ['./node_modules/sharp/**/*', './node_modules/@img/**/*'],
  },
  // RacketImageTile uses <img> (not next/image), so no remotePatterns needed.
  // Images uploaded via admin go to Supabase Storage and are served via their public URL.
  env: {
    BUILD_DATE:              _brt.toISOString().slice(0, 10),
    BUILD_SHA:               _sha,
    NEXT_PUBLIC_BUILD_LABEL: _buildLabel,
  },
};

export default nextConfig;
