import '../styles/index.css'
import '../styles/common.css'

// Fix for TypeScript: declare CSS modules
// Remove if already present globally
declare module '*.css';
import type { Metadata } from 'next'
import { Inter, Geist } from 'next/font/google'
import { DatadogInit } from '@/components/DatadogInit'
import { cn } from "@/lib/utils";
import Providers from '@/components/Providers'
import ImpersonationBanner from '@/components/ImpersonationBanner'

const geist = Geist({ subsets: ['latin'], variable: '--font-sans' });

const inter = Inter({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-inter',
})

export const metadata: Metadata = {
  title: 'Atlas Portal',
  description: 'Customer Portal for MIPS',
  manifest: '/manifest.json',
  icons: {
    icon: '/favicon.ico',
    apple: '/logo192.png',
  },
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" className={cn("font-sans", geist.variable)} suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              try {
                if (location.pathname.indexOf('/embed') === 0) {
                  let embedTheme = new URLSearchParams(location.search).get('theme');
                  if (embedTheme === 'dark' || embedTheme === 'light') {
                    document.documentElement.classList.add(embedTheme);
                  }
                } else {
                  let theme = localStorage.getItem('starling-theme') || 'system';
                  if (theme === 'system') {
                    let isDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
                    document.documentElement.classList.add(isDark ? 'dark' : 'light');
                  } else {
                    document.documentElement.classList.add(theme);
                  }
                }
              } catch (e) {}
            `,
          }}
        />
      </head>
      <body className={inter.className}>
        <DatadogInit />
        <noscript>You need to enable JavaScript to run this app.</noscript>
        <div id="root">
          <Providers>
            <ImpersonationBanner />
            {children}
          </Providers>

        </div>
      </body>
    </html>
  )
}


