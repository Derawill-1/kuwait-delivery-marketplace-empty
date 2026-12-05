import { M3Button } from './components/ui/M3Components';
import { useCallback, useEffect, useState } from 'react'
import { supabase } from './lib/supabase'
import { translateAdmin } from './admin-i18n'
import { checkNote, contactActions, outcomeFromFlag, type CheckOutcome } from './contactVerification'
import { fmtDateTime } from './formatDate'

type Row = Record<string, unknown>
type Edit = { whatsapp: CheckOutcome; call: CheckOutcome; note: string }

const value = (v: unknown) => v === null || v === undefined || v === '' ? '—' : typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v)
const idOf = (r: Row) => String(r.user_id ?? r.id ?? '')
const labelOf = (r: Row) => String(r.business_name ?? r.full_name ?? r.name ?? r.mobile ?? r.phone ?? idOf(r) ?? 'Record')
const safeEntries = (r: Row) => Object.entries(r).filter(([k]) =>
  !k.endsWith('_id') && !k.toLowerCase().includes('path') &&
  !k.toLowerCase().includes('civil_id_number') &&
  !k.toLowerCase().includes('document')
)

export default function AdminVerification({ canReviewRiders, canViewVendors, canManageVendors, language = 'en' }: {
  canReviewRiders: boolean
  canViewVendors: boolean
  canManageVendors: boolean
  language?: 'en' | 'ar'
}) {
  const t = (value: string) => translateAdmin(value, language)
  const [riders, setRiders] = useState<Row[]>([])
  const [vendors, setVendors] = useState<Row[]>([])
  const [edits, setEdits] = useState<Record<string, Edit>>({})
  const [expandedVendor, setExpandedVendor] = useState('')
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [links, setLinks] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [history, setHistory] = useState<Record<string, Row[]>>({})
  const [riderEdits, setRiderEdits] = useState<Record<string, Edit>>({})

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    setNotice('')
    const problems: string[] = []

    if (canReviewRiders) {
      const { data, error: e } = await supabase.rpc('rabta_admin_list_rider_verification_queue')
      if (e) problems.push(`Rider queue: ${e.message}`)
      else {
        const list = (data ?? []) as Row[]
        setRiders(list)
        const signed: Record<string, string> = {}
        for (const r of list) {
          const uid = idOf(r)
          for (const [key, path] of Object.entries(r)) {
            if (typeof path === 'string' && path && key.toLowerCase().includes('path')) {
              const { data: file, error: fileError } = await supabase.storage
                .from('rider-private-documents').createSignedUrl(path, 300)
              if (!fileError && file?.signedUrl) signed[`${uid}:${key}`] = file.signedUrl
            }
          }
        }
        setLinks(signed)
      }
    } else setRiders([])

    if (canViewVendors) {
      const { data, error: e } = await supabase.rpc('rabta_admin_list_vendor_contact_checks')
      if (e) problems.push(`Vendor checks: ${e.message}`)
      else {
        const list = (data ?? []) as Row[]
        setVendors(list)
        setEdits(previous => {
          const next = { ...previous }
          for (const r of list) {
            const uid = idOf(r)
            if (!next[uid]) next[uid] = {
              whatsapp: outcomeFromFlag(r.whatsapp_contact_checked),
              call: outcomeFromFlag(r.local_call_checked),
              note: ''
            }
          }
          return next
        })
      }
    } else setVendors([])

    setError(problems.join(' · '))
    setLoading(false)
  }, [canReviewRiders, canViewVendors])

  useEffect(() => { void load() }, [load])

  const riderEdit = (r: Row): Edit => riderEdits[idOf(r)] ?? {
    whatsapp: outcomeFromFlag(r.whatsapp_contact_checked), call: outcomeFromFlag(r.local_call_checked), note: ''
  }
  const vendorEdit = (r: Row): Edit => edits[idOf(r)] ?? {
    whatsapp: outcomeFromFlag(r.whatsapp_contact_checked), call: outcomeFromFlag(r.local_call_checked), note: ''
  }

  async function loadHistory(uid: string) {
    const { data, error: e } = await supabase.rpc('rabta_admin_contact_check_history', { p_user_id: uid })
    if (e) setError(e.message)
    else setHistory(old => ({ ...old, [uid]: (data ?? []) as Row[] }))
  }

  // Records the WhatsApp and local-call results separately. Nothing is verified or requested by this action.
  async function saveRiderChecks(r: Row) {
    const uid = idOf(r); const edit = riderEdit(r)
    setBusy(uid); setError(''); setNotice('')
    const { error: e } = await supabase.rpc('rabta_admin_update_rider_contact_check', {
      p_user_id: uid, p_whatsapp_checked: edit.whatsapp === 'passed', p_call_checked: edit.call === 'passed',
      p_note: checkNote(edit.whatsapp, edit.call, edit.note) || null
    })
    setBusy('')
    if (e) setError(e.message)
    else { setNotice('Contact checks recorded.'); await load() }
  }

  async function reviewRider(r: Row, decision: string) {
    const uid = idOf(r)
    if (!uid) return setError('Rider record has no user ID.')
    const note = notes[uid] ?? ''
    if ((decision === 'rejected' || decision === 'request_resubmission') && !note.trim()) {
      setError('Enter a reason before rejecting or requesting resubmission.')
      return
    }
    const edit = riderEdit(r)
    if (decision === 'approved' && (edit.whatsapp !== 'passed' || edit.call !== 'passed' ||
        !Boolean(r.whatsapp_contact_checked) || !Boolean(r.local_call_checked))) {
      setError('Record both the WhatsApp and the local-call check as passed (and save them) before approving.')
      return
    }
    setBusy(uid); setError(''); setNotice('')
    const { error: e } = await supabase.rpc('rabta_admin_review_rider_verification', {
      p_user_id: uid, p_decision: decision, p_note: note.trim() || null
    })
    setBusy('')
    if (e) setError(e.message)
    else {
      setNotice(decision === 'approved' ? 'Rider verification approved.' :
        decision === 'rejected' ? 'Rider verification rejected.' : 'Resubmission requested. The rider has been notified.')
      await load()
    }
  }

  async function saveVendor(r: Row, status: 'pending' | 'verified' | 'update_requested') {
    const uid = idOf(r); const edit = vendorEdit(r)
    if (status === 'verified' && (edit.whatsapp !== 'passed' || edit.call !== 'passed')) {
      return setError('Both the WhatsApp and the local-call check must pass before verification.')
    }
    if (status === 'update_requested' && !edit.note.trim()) return setError('Enter the reason for the update request.')
    setBusy(uid); setError(''); setNotice('')
    const { error: e } = await supabase.rpc('rabta_admin_update_vendor_contact_check', {
      p_user_id: uid,
      p_whatsapp_checked: edit.whatsapp === 'passed', p_call_checked: edit.call === 'passed',
      p_status: status, p_note: checkNote(edit.whatsapp, edit.call, edit.note) || null
    })
    setBusy('')
    if (e) { setError(e.message); return }
    setEdits(old => { const next = { ...old }; delete next[uid]; return next })
    setNotice(status === 'verified' ? 'Contact verified. The vendor has been notified.' :
      status === 'update_requested' ? 'Update requested. The vendor has been notified.' : 'Contact checks recorded.')
    await load()
    if (history[uid]) await loadHistory(uid)
  }

  const CheckSelect = ({ label, value: v, onChange, disabled }: { label: string; value: CheckOutcome; onChange: (x: CheckOutcome) => void; disabled: boolean }) =>
    <label>{label}
      <select value={v} disabled={disabled} onChange={e => onChange(e.target.value as CheckOutcome)}>
        <option value="unchecked">{t('Not checked yet')}</option>
        <option value="passed">{t('Passed')}</option>
        <option value="failed">{t('Failed')}</option>
      </select>
    </label>

  const HistoryList = ({ uid }: { uid: string }) => <div className="admin-verification-history">
    <M3Button className="admin-secondary" onClick={() => void loadHistory(uid)}>{t('Show decision history')}</M3Button>
    {(history[uid] ?? []).map((h, i) => <div key={i} className="admin-muted" dir="auto">
      <bdi>{fmtDateTime(String(h.created_at))}</bdi> · {String(h.action).replaceAll('_', ' ')}
      {(h.details as Row | null)?.note ? ' · ' + String((h.details as Row).note) : ''}
      {((h.details as Row | null)?.after as Row | undefined)?.note ? ' · ' + String(((h.details as Row).after as Row).note) : ''}
    </div>)}
  </div>

  return <div className="admin-verification">
    <div className="admin-verification-heading">
      <p className="admin-muted">{t('Verification actions are permission-controlled and recorded in the administrator audit history.')}</p>
      <M3Button className="admin-secondary" onClick={() => void load()} disabled={loading}>
        {loading ? 'Refreshing…' : 'Refresh verification queues'}
      </M3Button>
    </div>
    {error && <div className="admin-error">{error}</div>}
    {notice && <div className="admin-success">{notice}</div>}

    {canReviewRiders && <section className="admin-panel">
      <h2>{t('Rider Civil ID review')}</h2>
      <p className="admin-muted">{t('Review submitted identity documents. Approving enables the rider to accept delivery tasks.')}</p>
      {!riders.length && <p className="admin-muted">{t('No rider verification records awaiting review.')}</p>}
      <div className="admin-verification-grid">
        {riders.map((r, index) => {
          const uid = idOf(r)
          return <article className="admin-verification-card" key={uid || index}>
            <h3>{labelOf(r)}</h3>
            <div className="admin-verification-details">
              {safeEntries(r).map(([k, v]) => <div key={k}><strong>{k.replaceAll('_', ' ')}:</strong> {value(v)}</div>)}
            </div>
            <div className="admin-document-links">
              {Object.entries(r).filter(([k, v]) => k.toLowerCase().includes('path') && typeof v === 'string' && v).map(([k]) =>
                links[`${uid}:${k}`] ?
                  <a key={k} href={links[`${uid}:${k}`]} target="_blank" rel="noreferrer">{k.replaceAll('_', ' ')}</a> :
                  <span key={k} className="admin-muted">{k.replaceAll('_', ' ')} unavailable</span>
              )}
            </div>
            {(() => {
              const edit = riderEdit(r)
              const saved = Boolean(r.whatsapp_contact_checked) && Boolean(r.local_call_checked)
              const act = contactActions(edit.whatsapp, edit.call, false, notes[uid] ?? '')
              const dirty = edit.whatsapp !== outcomeFromFlag(r.whatsapp_contact_checked) || edit.call !== outcomeFromFlag(r.local_call_checked)
              return <>
                <div className="admin-check-grid">
                  <CheckSelect label={t('WhatsApp check')} value={edit.whatsapp} disabled={busy === uid} onChange={x => setRiderEdits(old => ({ ...old, [uid]: { ...edit, whatsapp: x } }))} />
                  <CheckSelect label={t('Local call check')} value={edit.call} disabled={busy === uid} onChange={x => setRiderEdits(old => ({ ...old, [uid]: { ...edit, call: x } }))} />
                </div>
                <div className="admin-actions">
                  <M3Button className="admin-secondary" disabled={busy === uid || !act.recorded || !dirty} onClick={() => void saveRiderChecks(r)}>{t('Record checks')}</M3Button>
                </div>
                <label>{t('Review note')}<textarea value={notes[uid] ?? ''} onChange={e => setNotes(old => ({ ...old, [uid]: e.target.value }))} placeholder={t('Reason for rejection or resubmission, if applicable')} />
                </label>
                <div className="admin-actions">
                  <M3Button className="admin-button" disabled={busy === uid || !saved || dirty || !act.canVerify} onClick={() => void reviewRider(r, 'approved')}>{t('Approve')}</M3Button>
                  <M3Button className="admin-secondary" disabled={busy === uid || !act.canRequestUpdate} onClick={() => void reviewRider(r, 'request_resubmission')}>{t('Request resubmission')}</M3Button>
                  <M3Button className="admin-secondary danger" disabled={busy === uid || !(notes[uid] ?? '').trim()} onClick={() => void reviewRider(r, 'rejected')}>{t('Reject')}</M3Button>
                </div>
                <HistoryList uid={uid} />
              </>
            })()}
            {busy === uid && <small>{t('Processing review…')}</small>}
          </article>
        })}
      </div>
    </section>}


    {canViewVendors && <section className="admin-panel">
      <h2>{t('Vendor contact verification')}</h2>
      <p className="admin-muted">
        {t('Verify that the supplied business mobile number is reachable through WhatsApp and a local phone call. This is contact verification, not business-registration verification.')}
      </p>

      <p className="admin-muted">{vendors.length} {t('vendor(s)')}</p>

      {!vendors.length && <p className="admin-muted">{t('No vendor contact records found.')}</p>}

      {vendors.length > 0 && <div style={{width:'100%',overflowX:'auto'}}>
        <div style={{minWidth:'300px'}}>
          <div style={{
            display:'grid',
            gridTemplateColumns:'minmax(0,1fr) minmax(100px,0.55fr) 76px',
            gap:'10px',padding:'10px 12px',
            borderBottom:'1px solid var(--md-sys-color-outline-variant, #777)',
            fontWeight:600
          }}>
            <span>{t('Vendor name')}</span>
            <span>{t('RABTA vendor number')}</span>
            <span>{t('Details')}</span>
          </div>

          {vendors.map((r, index) => {
            const uid = idOf(r)
            const edit = vendorEdit(r)
            const expanded = expandedVendor === uid
            const vendorNumber = value(r.vendor_number)

            return <article key={uid || index} style={{
              borderBottom:'1px solid var(--md-sys-color-outline-variant, #777)'
            }}>
              <div style={{
                display:'grid',
                gridTemplateColumns:'minmax(0,1fr) minmax(100px,0.55fr) 76px',
                gap:'10px',alignItems:'center',padding:'12px'
              }}>
                <strong style={{overflowWrap:'anywhere'}}>{labelOf(r)}</strong>
                <span style={{overflowWrap:'anywhere'}}>{vendorNumber}</span>
                <M3Button
                  className="admin-secondary"
                  onClick={() => setExpandedVendor(expanded ? '' : uid)}
                >
                  {expanded ? 'Close' : 'Open'}
                </M3Button>
              </div>

              {expanded && <div style={{
                padding:'14px',
                background:'var(--md-sys-color-surface-container-low, rgba(127,127,127,.08))',
                display:'grid',gap:'14px'
              }}>
                <div className="admin-verification-details">
                  {safeEntries(r).map(([k, v]) =>
                    <div key={k}>
                      <strong>{k.replaceAll('_', ' ')}:</strong> {value(v)}
                    </div>
                  )}
                </div>

                {(() => {
                  const verified = String(r.contact_verification_status) === 'verified'
                  const act = contactActions(edit.whatsapp, edit.call, verified, edit.note)
                  const disabled = !canManageVendors || busy !== ''
                  return <>
                    <p className="admin-muted">{t('Status')}: <strong>{t(String(r.contact_verification_status ?? 'pending'))}</strong></p>
                    <div className="admin-check-grid">
                      <CheckSelect label={t('WhatsApp check')} value={edit.whatsapp} disabled={disabled} onChange={x => setEdits(old => ({ ...old, [uid]: { ...edit, whatsapp: x } }))} />
                      <CheckSelect label={t('Local call check')} value={edit.call} disabled={disabled} onChange={x => setEdits(old => ({ ...old, [uid]: { ...edit, call: x } }))} />
                    </div>
                    <label>
                      {t('Verification note')}
                      <textarea value={edit.note} disabled={disabled}
                        onChange={e => setEdits(old => ({ ...old, [uid]: { ...edit, note: e.target.value } }))}
                        placeholder={t('Reason is required to request an update')} />
                    </label>
                    <div className="admin-actions">
                      <M3Button className="admin-secondary" disabled={disabled || !act.recorded} onClick={() => void saveVendor(r, 'pending')}>{t('Record checks')}</M3Button>
                      {act.showVerify && <M3Button className="admin-button" disabled={disabled || !act.canVerify} onClick={() => void saveVendor(r, 'verified')}>{t('Verify contact')}</M3Button>}
                      <M3Button className="admin-secondary" disabled={disabled || !act.canRequestUpdate} onClick={() => void saveVendor(r, 'update_requested')}>{t('Request update')}</M3Button>
                    </div>
                    <HistoryList uid={uid} />
                  </>
                })()}
              </div>}
            </article>
          })}
        </div>
      </div>}
    </section>}

  </div>
}
