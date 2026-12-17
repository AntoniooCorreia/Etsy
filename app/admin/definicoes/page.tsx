import { etsyStatus, redirectUri, resolveTaxonomy, searchTaxonomy } from '@/lib/etsy'
import { chooseTaxonomy, disconnect, telegramConnect, telegramDisconnect, telegramTest } from '../actions'
import { tgConfigured, tgState } from '@/lib/telegram'
import { Flash } from '../ui'

export default async function Settings({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string; etsy?: string; q?: string }>
}) {
  const { ok, error, etsy: etsyParam, q } = await searchParams
  const etsy = await etsyStatus()
  const tg = await tgState()
  const tgOn = tgConfigured()
  const tax = etsy.connected ? await resolveTaxonomy().catch(() => null) : null

  let results: { id: number; path: string; leaf: boolean }[] = []
  let taxError: string | null = null
  if (etsy.configured && q !== undefined) {
    try {
      results = await searchTaxonomy(q)
    } catch (e) {
      taxError = (e as Error).message
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Definições</h1>
          <p>Ligação à loja e regras dos anúncios.</p>
        </div>
      </div>

      <Flash ok={ok ?? (etsyParam === 'ok' ? 'Loja Etsy ligada.' : undefined)} error={error} />

      <section className="panel">
        <header>
          <h2>Loja Etsy</h2>
          {etsy.connected ? <span className="badge active">Ligada</span> : <span className="badge ready">Por ligar</span>}
        </header>
        <div className="body">
          {!etsy.configured ? (
            <>
              <p>Faltam as chaves da tua app de developer do Etsy na Vercel:</p>
              <ul className="steps">
                <li className="todo"><i>1</i><span><code>ETSY_API_KEY</code> = Keystring</span></li>
                <li className="todo"><i>2</i><span><code>ETSY_SHARED_SECRET</code> = Shared secret</span></li>
                <li className="todo"><i>3</i><span>Callback URL na app do Etsy: <code>{redirectUri()}</code></span></li>
              </ul>
            </>
          ) : etsy.connected ? (
            <div className="actions" style={{ alignItems: 'center' }}>
              <span>Loja <b>{etsy.shop_name ?? etsy.shop_id}</b></span>
              <a className="btn" href="/api/etsy/connect">Voltar a ligar</a>
              <form action={disconnect}><button className="btn danger">Desligar</button></form>
            </div>
          ) : (
            <>
              <p className="muted">Callback URL registada na app do Etsy: <code>{redirectUri()}</code></p>
              <a className="btn primary" href="/api/etsy/connect">Ligar a minha loja Etsy</a>
            </>
          )}
        </div>
      </section>

      <section className="panel">
        <header>
          <h2>Categoria dos anúncios</h2>
          {tax && <span className="badge active">{tax.path}</span>}
        </header>
        <div className="body">
          <p className="muted">O motor escolhe sozinho a categoria mais adequada. Só precisas de mexer aqui se quiseres trocar.</p>
          {!etsy.configured ? (
            <p className="muted">Disponível depois de pores as chaves do Etsy.</p>
          ) : (
            <>
              <form className="search" method="get">
                <input name="q" defaultValue={q ?? ''} placeholder="Pesquisar categorias do Etsy…" />
                <button className="btn">Pesquisar</button>
              </form>
              {taxError && <div className="error-box" style={{ marginTop: 12 }}>{taxError}</div>}
              {q !== undefined && !taxError && (
                <ul className="tax-list">
                  {results.length ? (
                    results.map((r) => (
                      <li key={r.id}>
                        <span>{r.path}</span>
                        <form action={chooseTaxonomy}>
                          <input type="hidden" name="id" value={r.id} />
                          <input type="hidden" name="path" value={r.path} />
                          <button className="btn">Usar</button>
                        </form>
                      </li>
                    ))
                  ) : (
                    <li className="muted">Sem resultados.</li>
                  )}
                </ul>
              )}
            </>
          )}
        </div>
      </section>

      <section className="panel">
        <header>
          <h2>Telegram (resumo da manhã)</h2>
          {tg.chat_id ? <span className="badge active">Ligado</span> : <span className="badge ready">Por ligar</span>}
        </header>
        <div className="body">
          {!tgOn ? (
            <p>Falta a variável <code>TELEGRAM_BOT_TOKEN</code> na Vercel (token do @BotFather).</p>
          ) : tg.chat_id ? (
            <div className="actions" style={{ alignItems: 'center' }}>
              <span>Bot <b>@{tg.bot_username}</b> a falar com <b>{tg.chat_name ?? tg.chat_id}</b>. Resumo todos os dias às 9:47.</span>
              <form action={telegramTest}><button className="btn">Enviar resumo agora</button></form>
              <form action={telegramDisconnect}><button className="btn danger">Desligar</button></form>
            </div>
          ) : (
            <>
              <p className="muted">Abre o Telegram pelo botão e carrega em <b>Start</b>. Só esse chat fica a receber o resumo.</p>
              <form action={telegramConnect}><button className="btn primary">Ligar o meu Telegram</button></form>
            </>
          )}
        </div>
      </section>

      <section className="panel">
        <header><h2>Regras fixas</h2></header>
        <div className="body">
          <ul className="steps">
            <li className="done"><i>✓</i><span>O motor <b>publica sozinho</b> os anúncios que passam as regras (autorizado pelo António a 12/12/2026; taxa de $0,20 por anúncio). O rascunho só existe até ao ciclo seguinte do piloto automático.</span></li>
            <li className="done"><i>✓</i><span>A declaração de IA fica só no anúncio; os ficheiros e o PDF de entrega não a mencionam.</span></li>
            <li className="done"><i>✓</i><span>Tipo “download digital”, feito por ti, quantidade 999.</span></li>
          </ul>
        </div>
      </section>
    </>
  )
}
