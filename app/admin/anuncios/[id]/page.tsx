import { LiveRefresh } from '../../live'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { etsyDescription, etsyEditUrl, etsyTags, etsyTitle } from '@/lib/etsy'
import { displayName, driveDownload, driveFolder, driveThumb, getListing, sheetsCopy } from '@/lib/listings'
import { sendOne, setStatus, syncOne } from '../../actions'
import { Badge, Flash, money, when } from '../../ui'
import { Submit } from '../../submit'

export const maxDuration = 300

export default async function ListingDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ ok?: string; error?: string }>
}) {
  const { id } = await params
  const { ok, error } = await searchParams
  const l = await getListing(id)
  if (!l) notFound()

  const title = etsyTitle(l.title)
  const tags = etsyTags(l.tags)
  const canSend = l.status === 'ready' || l.status === 'failed'

  return (
    <>
      <div className="crumbs"><Link href="/admin/anuncios">Anúncios</Link> / {l.slug}</div>
      <div className="page-head">
        <div>
          <h1>{displayName(l)}</h1>
          <p><Badge status={l.status} /> <span className="muted">· criado {when(l.created_at)}{l.sent_at ? ` · enviado ${when(l.sent_at)}` : ''}</span></p>
        </div>
        <div className="actions">
          {l.etsy_listing_id && <a className="btn accent" href={etsyEditUrl(l.etsy_listing_id)} target="_blank" rel="noreferrer">Abrir no Etsy</a>}
          {l.etsy_listing_id && <form action={syncOne}><input type="hidden" name="id" value={l.id} /><Submit pending="A atualizar…">Atualizar estado</Submit></form>}
          {canSend && (
            <form action={sendOne}>
              <input type="hidden" name="id" value={l.id} />
              <Submit className="btn primary" pending="A criar rascunho no Etsy…">{l.status === 'failed' ? 'Tentar outra vez' : 'Enviar para o Etsy'}</Submit>
            </form>
          )}
        </div>
      </div>

      <Flash ok={ok} error={error} />
      <LiveRefresh active={l.status === 'sending'} />
      {l.etsy_error && l.status === 'failed' && <div className="error-box" style={{ marginBottom: 16 }}>{l.etsy_error}</div>}

      <div className="detail">
        <div>
          <section className="panel">
            <div className="body">
              {l.image_drive_ids[0] && <img className="gallery-main" src={driveThumb(l.image_drive_ids[0], 1200)} alt="Capa" />}
              <div className="gallery-strip">
                {l.image_drive_ids.slice(1).map((img) => <img key={img} src={driveThumb(img, 400)} alt="" loading="lazy" />)}
              </div>
            </div>
          </section>

          <section className="panel">
            <header><h2>Descrição (como vai para o Etsy)</h2></header>
            <div className="body"><div className="desc-box">{etsyDescription(l.description)}</div></div>
          </section>
        </div>

        <div>
          <section className="panel">
            <div className="body">
              <div className="field"><span>Preço</span><div className="big">{money(l.price)}</div></div>
              <div className="field"><span>Título ({title.length}/140)</span>{title}</div>
              <div className="field"><span>Tags ({tags.length}/13)</span><div className="chips">{tags.map((t) => <span key={t} className="chip">{t}</span>)}</div></div>
              {l.niche && <div className="field"><span>Nicho</span>{l.niche}</div>}
              {l.problem && <div className="field"><span>Problema que resolve</span>{l.problem}</div>}
            </div>
          </section>

          <section className="panel">
            <header><h2>Entrega ao comprador</h2></header>
            <div className="body links">
              <a href={`/api/admin/delivery/${l.id}`} target="_blank" rel="noreferrer">Ver o PDF de entrega →</a>
              {l.sheets_drive_id && <a href={sheetsCopy(l.sheets_drive_id)} target="_blank" rel="noreferrer">Testar “Make my copy” (Sheets)</a>}
              {l.xlsx_drive_id && <a href={driveDownload(l.xlsx_drive_id)} target="_blank" rel="noreferrer">Testar download do .xlsx</a>}
              {l.drive_folder_id && <a href={driveFolder(l.drive_folder_id)} target="_blank" rel="noreferrer">Pasta no Google Drive</a>}
            </div>
          </section>

          <section className="panel">
            <header><h2>Fila</h2></header>
            <div className="body actions">
              {l.status !== 'archived' ? (
                <form action={setStatus}><input type="hidden" name="id" value={l.id} /><input type="hidden" name="status" value="archived" /><button className="btn danger">Arquivar</button></form>
              ) : (
                <form action={setStatus}><input type="hidden" name="id" value={l.id} /><input type="hidden" name="status" value="ready" /><button className="btn">Voltar à fila</button></form>
              )}
            </div>
          </section>
        </div>
      </div>
    </>
  )
}
