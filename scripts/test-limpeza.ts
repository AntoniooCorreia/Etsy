import assert from 'node:assert/strict'
import { isPending, pendingListings, savedListings } from '../lib/prune-guard'

const row = (decision: string, auto_renew: boolean, cut_by_us = false, action_at: string | null = null) => ({ decision, auto_renew, cut_by_us, action_at })
const times = <T,>(n: number, v: T) => Array.from({ length: n }, () => v)

async function main() {
  // poupança: a loja a 26/12/2026 (717 cortados, 11 que nasceram desligados, 259 a renovar)
  const shop = [...times(717, row('cut', false, true, '2026-12-09')), ...times(11, row('new', false)), ...times(259, row('keep', true))]
  assert.equal(savedListings(shop).length, 717)
  assert.equal((savedListings(shop).length * 0.2 * 3).toFixed(2), '430.20')
  assert.equal(savedListings([row('cut', true)]).length, 1, 'ainda por cortar conta')
  assert.equal(savedListings([row('keep', false, false, '2026-12-26')]).length, 1, 'cortado à mão conta')
  assert.equal(savedListings([row('keep', true, false, '2026-12-26')]).length, 0, 'religado não conta')

  // encomendas pendentes
  for (const s of ['open', 'paid', 'payment processing', 'partially refunded', 'Paid', 'estado novo', undefined]) assert.ok(isPending({ receipt_id: 1, status: s }), String(s))
  for (const s of ['completed', 'canceled', 'Fully Refunded']) assert.ok(!isPending({ receipt_id: 1, status: s }), s)

  const receipt = (id: number, status: string, ...l: (number | null)[]) => ({ receipt_id: id, status, transactions: l.map((listing_id) => ({ listing_id })) })
  const unshipped = [...times(100, receipt(1, 'completed', 10)), receipt(2, 'paid', 20, null, 21)]
  const unpaid = [receipt(3, 'open', 30)]
  const calls: string[] = []
  const get = async (path: string) => {
    calls.push(path)
    const q = new URL(`https://x${path}`).searchParams
    const all = q.get('was_shipped') === 'false' ? unshipped : unpaid
    assert.equal(q.get('was_canceled'), 'false')
    return { count: all.length, results: all.slice(Number(q.get('offset')), Number(q.get('offset')) + 100) }
  }
  assert.deepEqual([...(await pendingListings(get, 1))].sort(), [20, 21, 30])
  assert.equal(calls.length, 3, 'lê todas as páginas')

  // leitura falhada, vazia ou incompleta: erro, nunca "sem pendentes"
  await assert.rejects(pendingListings(async () => { throw new Error('503') }, 1))
  await assert.rejects(pendingListings(async () => ({}), 1))
  await assert.rejects(pendingListings(async () => ({ count: 150, results: [] }), 1))
  await assert.rejects(pendingListings(async () => ({ count: 1, results: [{ receipt_id: 9, status: 'paid' }] }), 1))
  console.log('limpeza: ok')
}
main().catch((e) => { console.error(e); process.exit(1) })
