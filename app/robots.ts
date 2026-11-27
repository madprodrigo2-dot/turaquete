import type { MetadataRoute } from 'next'

// Um grupo com user-agent nomeado SUBSTITUI o grupo '*' para aquele bot (não herda),
// por isso cada grupo repete os disallow.
const DISALLOW = [
  '/ir/',      // affiliate redirect handler — no crawl value
  '/api/',     // internal API endpoints
  '/admin/',   // admin dashboard
]

// Bots de busca/retrieval de IA (leem a página ao vivo para responder e costumam citar a fonte)
// e tokens de controle de uso (Google-Extended, Applebot-Extended). Permitidos de forma explícita.
const AI_RETRIEVAL = [
  'OAI-SearchBot',
  'ChatGPT-User',
  'PerplexityBot',
  'Perplexity-User',
  'Claude-SearchBot',
  'Claude-User',
  'Google-Extended',
  'Applebot-Extended',
]

// Bots de puro treinamento (GPTBot, ClaudeBot, CCBot...) ficam sem regra própria: herdam o '*' (permitido).
// Bytespider (ByteDance) é bloqueado de forma explícita; a regra serve de sinal, já que ele costuma ignorar robots.txt.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: '*', allow: '/', disallow: DISALLOW },
      { userAgent: AI_RETRIEVAL, allow: '/', disallow: DISALLOW },
      { userAgent: 'Bytespider', disallow: '/' },
    ],
    sitemap: 'https://www.turaquete.com.br/sitemap.xml',
  }
}
