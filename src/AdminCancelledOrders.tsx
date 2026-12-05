import { useCallback, useEffect, useState } from 'react'
import { M3Button } from './components/ui/M3Components'
import { supabase } from './lib/supabase'
import { translateAdmin } from './admin-i18n'
import { CASE_STATUSES, canCreateReplacement, money, validateCaseUpdate, type CancelledRow } from './cancelledOrders'
import { fmtDateTime } from './formatDate'

type Row = CancelledRow & Record<string, unknown>
type Hist = { created_at: string; actor_name: string | null; action: string; details: Record<string, unknown> | null }
type Draft = { status: string; note: string }

export default function AdminCancelledOrders({ canView, canManage, language = 'en' }: {
  canView: boolean; canManage: boolean; language?: 'en' | 'ar'
}) {
  const t = (v: string) => translateAdmin(v, language)
  const [rows, setRows] = useState<Row[]>([])
  const [search, setSearch] = useState('')
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [history, setHistory] = useState<Record<string, Hist[]>>({})
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    if (!canView) return
    setLoading(true); setError('')
    const { data, error: e } = await supabase.rpc('rabta_admin_list_cancelled_orders', { p_search: search.trim() || null })
    if (e) setError(e.message); else setRows((data ?? []) as Row[])
    setLoading(false)
  }, [canView, search])
  useEffect(() => { void load() }, [load])

  const draftOf = (r: Row): Draft => drafts[r.order_id] ?? { status: r.case_status, note: String(r.resolution_note ?? '') }

  async function loadHistory(id: string) {
    const { data, error: e } = await supabase.rpc('rabta_admin_cancelled_order_history', { p_order_id: id })
    if (e) setError(e.message); else setHistory(old => ({ ...old, [id]: (data ?? []) as Hist[] }))
  }

  async function saveCase(r: Row) {
    const d = draftOf(r)
    const problem = validateCaseUpdate(d.status, d.note)
    if (problem) { setError(t(problem)); return }
    setBusy(r.order_id); setError(''); setNotice('')
    const { error: e } = await supabase.rpc('rabta_admin_resolve_cancelled_order', {
      p_order_id: r.order_id, p_status: d.status, p_note: d.note.trim() || null })
    setBusy('')
    if (e) { setError(e.message); return }
    setNotice(t('Case saved.'))
    setDrafts(old => { const n = { ...old }; delete n[r.order_id]; return n })
    await load(); if (history[r.order_id]) await loadHistory(r.order_id)
  }

  async function replace(r: Row) {
    if (!window.confirm(t('Create a NEW order from this cancelled order? The cancelled order stays cancelled and the vendor must pay for the new one before riders see it.'))) return
    setBusy(r.order_id); setError(''); setNotice('')
    const { data, error: e } = await supabase.rpc('rabta_admin_create_replacement_order', {
      p_order_id: r.order_id, p_note: draftOf(r).note.trim() || null })
    setBusy('')
    if (e) { setError(e.message); return }
    const out = (data ?? {}) as { order_number?: string; vendor_order_number?: string }
    setNotice(`${t('Replacement order created')}: ${out.vendor_order_number ? out.vendor_order_number + ' · ' : ''}${out.order_number ?? ''}`)
    await load(); if (history[r.order_id]) await loadHistory(r.order_id)
  }

  if (!canView) return null
  const statusLabel = (s: string) => t(s === 'open' ? 'Open' : s === 'reviewing' ? 'Reviewing' : 'Resolved')

  return <section className="admin-panel admin-cancelled">
    <div className="admin-verification-heading">
      <div>
        <h2>{t('Cancelled orders')}</h2>
        <p className="admin-muted">{t('Review cancellations, refunds and replacement requests. A cancelled order is never reopened; a replacement is always a new order.')}</p>
      </div>
      <M3Button className="admin-secondary" onClick={() => void load()} disabled={loading}>{loading ? t('Refreshing…') : t('Refresh')}</M3Button>
    </div>
    <label className="admin-cancelled-search">{t('Search cancelled orders')}
      <input type="search" dir="auto" value={search} onChange={e => setSearch(e.target.value)}
        placeholder={t('RBT number, vendor reference, vendor or customer')} />
    </label>
    {error && <div className="admin-error">{error}</div>}
    {notice && <div className="admin-success">{notice}</div>}
    {!rows.length && !loading && <p className="admin-muted">{t('No cancelled orders found.')}</p>}
    <div className="admin-verification-grid">
      {rows.map(r => {
        const d = draftOf(r); const hist = history[r.order_id]
        return <article className="admin-verification-card" key={r.order_id}>
          <h3><bdi dir="ltr">{String(r.vendor_order_number ?? '—')}</bdi> · <bdi dir="ltr">{String(r.order_number)}</bdi></h3>
          <p className="admin-muted">{String(r.vendor_name ?? '—')} · <bdi dir="ltr">{String(r.vendor_number ?? '')}</bdi></p>
          <dl className="admin-cancelled-facts">
            <div><dt>{t('Customer')}</dt><dd dir="auto">{String(r.customer_name ?? '—')}</dd></div>
            <div><dt>{t('Cancelled')}</dt><dd><bdi dir="ltr">{r.cancelled_at ? fmtDateTime(String(r.cancelled_at)) : '—'}</bdi></dd></div>
            <div><dt>{t('Reason')}</dt><dd dir="auto">{String(r.reason ?? '—')}</dd></div>
            <div><dt>{t('Delivery charge')}</dt><dd><bdi dir="ltr">{money(r.service_fee)} KWD</bdi></dd></div>
            <div><dt>{t('Refund to wallet')}</dt><dd><bdi dir="ltr">{money(r.refund_amount)} KWD</bdi></dd></div>
            <div><dt>{t('Cancellation charge')}</dt><dd><bdi dir="ltr">{money(r.charge_amount)} KWD</bdi></dd></div>
            <div><dt>{t('Payment')}</dt><dd>{String(r.payment_status ?? '—').replaceAll('_', ' ')}</dd></div>
            <div><dt>{t('Case status')}</dt><dd><span className={`admin-pill admin-pill-${r.case_status}`}>{statusLabel(r.case_status)}</span></dd></div>
          </dl>
          {r.replacement_order_id && <p className="admin-success">{t('Replacement order')}: <bdi dir="ltr">{String(r.replacement_vendor_order_number ?? '')} · {String(r.replacement_order_number ?? '')}</bdi></p>}
          {canManage && <>
            <label>{t('Case status')}
              <select value={d.status} disabled={busy === r.order_id} onChange={e => setDrafts(o => ({ ...o, [r.order_id]: { ...d, status: e.target.value } }))}>
                {CASE_STATUSES.map(s => <option key={s} value={s}>{statusLabel(s)}</option>)}
              </select>
            </label>
            <label>{t('Resolution note')}
              <textarea value={d.note} dir="auto" disabled={busy === r.order_id}
                onChange={e => setDrafts(o => ({ ...o, [r.order_id]: { ...d, note: e.target.value } }))}
                placeholder={t('Required to resolve a case')} />
            </label>
            <div className="admin-actions">
              <M3Button className="admin-button" disabled={busy === r.order_id} onClick={() => void saveCase(r)}>{t('Save case')}</M3Button>
              {canCreateReplacement(r, canManage) && <M3Button className="admin-secondary" disabled={busy === r.order_id} onClick={() => void replace(r)}>{t('Create replacement order')}</M3Button>}
            </div>
          </>}
          <div className="admin-verification-history">
            <M3Button className="admin-secondary" onClick={() => void loadHistory(r.order_id)}>{t('Show case history')}</M3Button>
            {hist && !hist.length && <span className="admin-muted">{t('No history yet.')}</span>}
            {(hist ?? []).map((h, i) => <div key={i} className="admin-muted" dir="auto">
              <bdi dir="ltr">{fmtDateTime(h.created_at)}</bdi> · {h.actor_name ?? t('Vendor')} · {String(h.action).replaceAll('_', ' ').replaceAll('.', ' ')}
              {h.details && (h.details.note || h.details.reason) ? ' · ' + String(h.details.note ?? h.details.reason) : ''}
            </div>)}
          </div>
        </article>
      })}
    </div>
  </section>
}
