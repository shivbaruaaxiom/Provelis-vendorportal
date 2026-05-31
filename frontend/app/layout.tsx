import type { Metadata, Viewport } from 'next'
import { Analytics } from '@vercel/analytics/next'
import { ReactQueryProvider } from '@/app/providers/react-query-provider'
import { ThemeProvider } from '@/components/providers/ThemeProvider'
import { Toaster } from '@/components/ui/sonner'
import './globals.css'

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
  themeColor: '#6B2D7B',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="font-sans antialiased">
        <ReactQueryProvider>
          <ThemeProvider>
            {children}
            <Toaster richColors position="top-right" />
            <Analytics />
          </ThemeProvider>
        </ReactQueryProvider>
      </body>
    </html>
  )
}
