import type { Metadata } from 'next'
import Link from 'next/link'
import './globals.css'

const store = process.env.STORE_NAME || 'Motor Digital'

export const metadata: Metadata = {
  title: { default: `${store} — Excel & Google Sheets templates`, template: `%s · ${store}` },
  description: 'Ready-to-use spreadsheet templates for Excel and Google Sheets. Instant download.',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="site-header">
          <div className="wrap">
            <Link href="/" className="logo">{store}<span>.</span></Link>
            <span style={{ color: 'var(--muted)', fontSize: 14 }}>Excel · Google Sheets</span>
          </div>
        </header>
        <main className="wrap">{children}</main>
        <footer className="site-footer">
          <div className="wrap">
            <span>© {new Date().getFullYear()} {store}</span>
            <Link href="/termos">Terms & refunds</Link>
          </div>
        </footer>
      </body>
    </html>
  )
}
