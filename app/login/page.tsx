import { redirect } from 'next/navigation'
import { currentAdmin } from '@/lib/session'
import { PASSWORD_MIN } from '@/lib/password-reset'
import { createAccount, resetPassword, signIn } from './actions'
import '../admin/admin.css'

export const dynamic = 'force-dynamic'
export const metadata = { title: { absolute: 'Entrar · AntonioLabHQ' } }

export default async function Login({
  searchParams,
}: {
  searchParams: Promise<{ erro?: string; ok?: string; modo?: string; next?: string }>
}) {
  const { erro, ok, modo, next } = await searchParams
  if (await currentAdmin()) redirect(next?.startsWith('/admin') ? next : '/admin')
  const creating = modo === 'criar'
  const resetting = modo === 'repor'

  return (
    <div className="auth">
      <aside className="auth-brand">
        <div className="brand-mark">AL</div>
        <div>
          <h1>AntonioLabHQ</h1>
          <p>Produtos digitais, do nicho ao rascunho no Etsy.</p>
        </div>
        <ul className="auth-points">
          <li><span>01</span>Pesquisa de nichos com procura real</li>
          <li><span>02</span>Ficheiros, imagens e PDF de entrega</li>
          <li><span>03</span>Rascunhos no Etsy prontos a publicar</li>
        </ul>
        <small>Acesso restrito.</small>
      </aside>

      <main className="auth-panel">
        <div className="auth-card">
          <h2>{creating ? 'Criar conta' : resetting ? 'Repor password' : 'Entrar'}</h2>
          <p className="muted">
            {creating
              ? 'Primeiro acesso ao painel. Só funciona uma vez.'
              : resetting
                ? 'Só funciona com um pedido aberto. Cada pedido serve uma vez e tem prazo.'
                : 'Usa o teu email e password.'}
          </p>

          {erro && <div className="alert error">{erro}</div>}
          {ok === 'password' && !erro && <div className="alert ok">Password mudada. Entra com a password nova.</div>}

          {creating ? (
            <form action={createAccount} className="form">
              <label>Email<input name="email" type="email" autoComplete="email" required /></label>
              <label>Password<input name="password" type="password" autoComplete="new-password" minLength={PASSWORD_MIN} required /></label>
              <label>Repetir password<input name="confirm" type="password" autoComplete="new-password" minLength={PASSWORD_MIN} required /></label>
              <label>
                Código de configuração
                <input name="code" type="password" autoComplete="off" required />
                <small className="muted">É o valor de ADMIN_PASSWORD que puseste na Vercel.</small>
              </label>
              <button className="btn primary block">Criar conta e entrar</button>
            </form>
          ) : resetting ? (
            <form action={resetPassword} className="form">
              <label>Email<input name="email" type="email" autoComplete="username" required /></label>
              <label>
                Código de configuração
                <input name="code" type="password" autoComplete="off" required />
                <small className="muted">É o valor de ADMIN_PASSWORD na Vercel. Escreve-o só aqui.</small>
              </label>
              <label>
                Password nova
                <input name="password" type="password" autoComplete="new-password" minLength={PASSWORD_MIN} required />
                <small className="muted">Pelo menos {PASSWORD_MIN} caracteres.</small>
              </label>
              <label>Repetir password nova<input name="confirm" type="password" autoComplete="new-password" minLength={PASSWORD_MIN} required /></label>
              <button className="btn primary block">Mudar a password</button>
            </form>
          ) : (
            <form action={signIn} className="form">
              <input type="hidden" name="next" value={next ?? '/admin'} />
              <label>Email<input name="email" type="email" autoComplete="email" required /></label>
              <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
              <button className="btn primary block">Entrar</button>
            </form>
          )}

          {!creating && !resetting && (
            <p className="auth-switch"><a href="/login?modo=repor">Esqueci-me da password</a></p>
          )}
          <p className="auth-switch">
            {creating || resetting ? <a href="/login">{resetting ? 'Voltar a entrar' : 'Já tenho conta'}</a> : <a href="/login?modo=criar">Primeiro acesso? Criar conta</a>}
          </p>
        </div>
      </main>
    </div>
  )
}
