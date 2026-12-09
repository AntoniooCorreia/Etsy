import Link from 'next/link'

const store = process.env.STORE_NAME || 'Motor Digital'

/** Loja pública (plano B). Não está ligada a partir do painel. */
export default function StoreLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="store">
      <header className="site-header">
        <div className="wrap">
          <Link href="/loja" className="logo">{store}<span>.</span></Link>
          <span style={{ color: 'var(--muted)', fontSize: 14 }}>Excel · Google Sheets</span>
        </div>
      </header>
      <main className="wrap">{children}</main>
      <footer className="site-footer">
        <div className="wrap">
          <span>© {new Date().getFullYear()} {store}</span>
          <Link href="/loja/termos">Terms & refunds</Link>
        </div>
      </footer>
    </div>
  )
}
