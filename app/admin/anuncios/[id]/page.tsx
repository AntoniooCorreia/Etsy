import { Suspense } from 'react'
import { LiveRefresh } from '../../live'
import { ListingPerformance } from '../../performance'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { etsyDescription, etsyEditUrl, etsyTags, etsyTitle } from '@/lib/etsy'
import { categoryChecks, deliveryOf, displayName, driveFolder, driveThumb, getListing } from '@/lib/listings'
import { categoryLabel } from '@/lib/taxonomy'
import { CRAFT_LOG, type CraftLog } from '@/lib/craft-type'
import { getSetting } from '@/lib/db'
import { buyerFiles } from '@/lib/draft-files'
import { replaceFiles, sendOne, setStatus, syncOne } from '../../actions'
import { Badge, CategoryCheck, Flash, money, when } from '../../ui'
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
  const checked = (await categoryChecks([l.id])).get(l.id)

  const craft = l.etsy_listing_id ? (await getSetting<CraftLog>(CRAFT_LOG))?.[String(l.etsy_listing_id)] : undefined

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
          {l.etsy_listing_id && l.status === 'sending' && <span className="muted">Ainda a enviar. O botão para abrir no Etsy aparece quando o rascunho estiver completo.</span>}
          {l.etsy_listing_id && l.status !== 'sending' && <a className="btn accent" href={etsyEditUrl(l.etsy_listing_id)} target="_blank" rel="noreferrer">Abrir no Etsy</a>}
          {l.etsy_listing_id && <form action={syncOne}><input type="hidden" name="id" value={l.id} /><Submit pending="A atualizar…">Atualizar estado</Submit></form>}
          {l.etsy_listing_id && l.status === 'draft' && buyerFiles(l).length > 0 && (
            <form action={replaceFiles}>
              <input type="hidden" name="id" value={l.id} />
              <Submit className="btn primary" pending="A anexar os ficheiros… (até 2 minutos)">Anexar os {buyerFiles(l).length} ficheiros ao rascunho</Submit>
            </form>
          )}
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
      {l.etsy_error && (l.status === 'failed' || l.status === 'draft') && <div className="error-box" style={{ marginBottom: 16 }}>{l.etsy_error}</div>}

      {l.status === 'draft' && (
        <section className="panel">
          <header><h2>Falta publicar no Etsy</h2></header>
          <div className="body">
            <ul className="steps">
              <li><i>1</i><span>Carrega em <b>Abrir no Etsy</b> e revê o rascunho, incluindo o «Craft type» nos esquemas.</span></li>
              <li><i>2</i><span>Se o produto usou IA, marca «Com gerador de IA» na pergunta sobre como o conteúdo digital foi criado. O painel não consegue marcar isto: a API do Etsy não tem esse campo.</span></li>
              <li><i>3</i><span>Carrega em <b>Publish</b> no Shop Manager. O Etsy cobra $0,20 por anúncio.</span></li>
              <li><i>4</i><span>Volta aqui e carrega em <b>Atualizar estado</b>, para o painel passar a «Publicado».</span></li>
            </ul>
          </div>
        </section>
      )}

      {l.etsy_listing_id && (
        <div style={{ marginBottom: 18 }}>
          <Suspense fallback={<div className="sk sk-panel" style={{ height: 180 }} />}>
            <ListingPerformance listingId={l.etsy_listing_id} />
          </Suspense>
        </div>
      )}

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
              <div className="field"><span>Categoria do Etsy</span>{categoryLabel(l.taxonomy_id)} · <CategoryCheck ok={checked} /></div>
              {craft && <div className="field"><span>Craft type</span>{craft.values.join(', ')} · <span className="muted">confirmado no Etsy {when(craft.at)}, ao enviar o rascunho</span></div>}
              {l.niche && <div className="field"><span>Nicho</span>{l.niche}</div>}
              {l.problem && <div className="field"><span>Problema que resolve</span>{l.problem}</div>}
            </div>
          </section>

          <section className="panel">
            <header><h2>Entrega ao comprador</h2></header>
            <div className="body links">
              <a href={`/api/admin/delivery/${l.id}`} target="_blank" rel="noreferrer">Ver o PDF de entrega →</a>
              {l.format && <span className="muted">Formato: {l.format}</span>}
              {(deliveryOf(l)?.items ?? []).map((d) => (
                <a key={d.url} href={d.url} target="_blank" rel="noreferrer">Testar “{d.button}” ({d.label})</a>
              ))}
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
