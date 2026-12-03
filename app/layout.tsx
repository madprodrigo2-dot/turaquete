import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import NavTracker from "@/components/NavTracker";
import { SCRIPT_VOLTAR_NO_SITE } from "@/lib/navStack";
import VercelAnalytics from "@/components/VercelAnalytics";
import VercelSpeedInsights from "@/components/VercelSpeedInsights";
import PresenceTracker from "@/components/PresenceTracker";
import GALoader from "@/components/GALoader";
import SiteFooter from "@/components/SiteFooter";
import "./globals.css";

// Fontes self-hosted (latin, variáveis): sem download do Google no build (cortes transitórios no Vercel).
const display = localFont({
  src: "./fonts/BricolageGrotesque-latin.woff2",
  variable: "--font-display",
  weight: "400 800",
  display: "swap",
})

const sans = localFont({
  src: "./fonts/PlusJakartaSans-latin.woff2",
  variable: "--font-sans",
  weight: "400 600",
  display: "swap",
})

const TITLE       = 'Turaquete | Especialista em raquetes de beach tennis'
const OG_TITLE    = 'Turaquete | A raquete certa de primeira.'
const DESCRIPTION = 'Conta como você joga e Tury indica a raquete ideal para o seu nível, estilo e bolso. De graça, com explicação do porquê.'

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#F7F3EC' },
    { media: '(prefers-color-scheme: dark)',  color: '#0E3A40' },
  ],
}

export const metadata: Metadata = {
  metadataBase: new URL('https://www.turaquete.com.br'),
  title: {
    default:  TITLE,
    template: '%s | Turaquete',
  },
  description: DESCRIPTION,
  openGraph: {
    title:       OG_TITLE,
    description: DESCRIPTION,
    locale:      'pt_BR',
    type:        'website',
    url:         'https://www.turaquete.com.br',
    siteName:    'Turaquete',
    images: [{ url: '/hero-beach-tennis2.png', width: 1200, height: 630, alt: 'Turaquete' }],
  },
  twitter: {
    card:        'summary_large_image',
    title:       OG_TITLE,
    description: DESCRIPTION,
    images:      ['/hero-beach-tennis2.png'],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: SCRIPT_VOLTAR_NO_SITE }} />
      </head>
      <body className={`${display.variable} ${sans.variable} antialiased`}>
        {children}
        <PresenceTracker
          url={process.env.SUPABASE_URL!}
          anonKey={process.env.SUPABASE_ANON_KEY!}
        />
        <SiteFooter />
        <NavTracker />
        <VercelAnalytics />
        <VercelSpeedInsights />
      </body>
      {process.env.NEXT_PUBLIC_GA_ID && (
        <GALoader gaId={process.env.NEXT_PUBLIC_GA_ID} />
      )}
    </html>
  );
}
