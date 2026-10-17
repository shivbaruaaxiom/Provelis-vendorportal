import type { Metadata, Viewport } from 'next'
import { Archivo_Black, JetBrains_Mono } from 'next/font/google'
import { ClerkProvider } from '@clerk/nextjs'
import { Analytics } from '@vercel/analytics/next'
import { ReactQueryProvider } from '@/app/providers/react-query-provider'
import { ThemeProvider } from '@/components/providers/ThemeProvider'
import { Toaster } from '@/components/ui/sonner'
import { isClerkEnabled } from '@/lib/clerk-config'
import './globals.css'

// Typographic system (Shiv): JetBrains Mono for all body/UI text,
// Archivo Black for display headings. Nothing else.
const archivoBlack = Archivo_Black({
  variable: '--font-archivo-black',
  subsets: ['latin'],
  weight: '400',
  display: 'swap',
})

const jetbrainsMono = JetBrains_Mono({
  variable: '--font-jetbrains',
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
})

export const metadata: Metadata = {
  title: 'Vendor Portal - Staffing Billing Management',
  description: 'Centralized vendor portal for managing staffing billing, invoices, documents, and support tickets',
  icons: {
    icon: '/logo-axiom_icon.jpg',
    apple: '/apple-icon.png',
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  themeColor: '#742775',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  const tree = (
    <ReactQueryProvider>
      <ThemeProvider>
        {children}
        <Toaster richColors position="top-right" />
        <Analytics />
      </ThemeProvider>
    </ReactQueryProvider>
  )

  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${archivoBlack.variable} ${jetbrainsMono.variable}`}
    >
      <body className="font-sans antialiased">
        {/* ClerkProvider is mounted only when a publishable key is configured;
            otherwise the app renders exactly as before. */}
        {isClerkEnabled() ? <ClerkProvider>{tree}</ClerkProvider> : tree}
      </body>
    </html>
  )
}
