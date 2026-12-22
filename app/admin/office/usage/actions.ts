'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { verifiedAdmin } from '@/lib/session'
import { addUsageRecord } from '@/lib/usage'
import { PERIOD_LABEL, PROVIDER_LABEL, parseUsageForm } from '@/lib/usage-shared'

/** O António acrescenta (ou anula) um registo manual. Só com a sessão de administrador confirmada no servidor. */
export async function recordUsage(f: FormData) {
  if (!(await verifiedAdmin())) redirect('/login')
  const parsed = parseUsageForm((k) => String(f.get(k) ?? ''), new Date())
  let error = parsed.ok ? null : parsed.error
  if (parsed.ok) {
    try {
      await addUsageRecord(parsed.record)
    } catch (e) {
      console.error('usage: não consegui gravar', e)
      error = 'Não consegui gravar o registo.'
    }
  }
  if (error) redirect(`/admin/office/usage?error=${encodeURIComponent(error)}`)
  revalidatePath('/admin/office')
  revalidatePath('/admin/office/usage')
  const r = parsed.ok ? parsed.record : null
  redirect(`/admin/office/usage?ok=${encodeURIComponent(r ? `${r.measure === 'anulado' ? 'Registo anulado' : 'Registo guardado'}: ${PROVIDER_LABEL[r.provider]}, ${PERIOD_LABEL[r.period].toLowerCase()}.` : '')}`)
}
