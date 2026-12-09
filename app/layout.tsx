import type { Metadata } from 'next'
import './globals.css'

const store = process.env.STORE_NAME || 'Motor Digital'

export const metadata: Metadata = {
  title: { default: store, template: `%s · ${store}` },
  robots: { index: false, follow: false },
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt">
      <body>{children}</body>
    </html>
  )
}
