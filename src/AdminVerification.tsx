import { M3Button } from './components/ui/M3Components';
import { useCallback, useEffect, useState } from 'react'
import { supabase } from './lib/supabase'
import { translateAdmin } from './admin-i18n'

type Row = Record<string, unknown>
type Edit = { whatsapp: boolean; call: boolean; status: string; note: string }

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
              whatsapp: Boolean(r.whatsapp_contact_checked),
              call: Boolean(r.local_call_checked),
              status: String(r.contact_verification_status ?? 'pending'),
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

  async function reviewRider(r: Row, decision: string) {
    const uid = idOf(r)
    if (!uid) return setError('Rider record has no user ID.')
    const note = notes[uid] ?? ''
    if ((decision === 'rejected' || decision === 'request_resubmission') && !note.trim()) {
      setError('Enter a reason before rejecting or requesting resubmission.')
      return
    }
    setBusy(uid)
    setError('')
    setNotice('')
    const { error: e } = await supabase.rpc('rabta_admin_review_rider_verification', {
      p_user_id: uid, p_decision: decision, p_note: note.trim() || null
    })
    setBusy('')
    if (e) setError(e.message)
    else {
      setNotice(decision === 'approved' ? 'Rider verification approved.' :
        decision === 'rejected' ? 'Rider verification rejected.' : 'Resubmission requested.')
      await load()
    }
  }


  const vendorEdit = (r: Row): Edit => edits[idOf(r)] ?? {
    whatsapp: Boolean(r.whatsapp_contact_checked),
    call: Boolean(r.local_call_checked),
    status: String(r.contact_verification_status ?? 'pending'),
    note: ''
  }

  const vendorDirty = (r: Row) => {
    const edit = vendorEdit(r)
    return edit.whatsapp !== Boolean(r.whatsapp_contact_checked) ||
      edit.call !== Boolean(r.local_call_checked) ||
      edit.status !== String(r.contact_verification_status ?? 'pending') ||
      edit.note.trim() !== ''
  }

  async function saveAllVendors() {
    if (!canManageVendors || busy) return

    const changed = vendors.filter(vendorDirty)
    if (!changed.length) {
      setNotice('There are no unsaved vendor changes.')
      return
    }

    const invalid = changed.find(r => {
      const edit = vendorEdit(r)
      return edit.status === 'verified' && (!edit.whatsapp || !edit.call)
    })
    if (invalid) {
      setError(`Complete both contact checks before verifying ${labelOf(invalid)}.`)
      return
    }

    setBusy('all')
    setError('')
    setNotice('')

    const succeeded: string[] = []
    const failed: string[] = []

    for (const r of changed) {
      const uid = idOf(r)
      const edit = vendorEdit(r)
      if (!uid) {
        failed.push(labelOf(r) + ': missing user ID')
        continue
      }

      const { error: e } = await supabase.rpc(
        'rabta_admin_update_vendor_contact_check',
        {
          p_user_id: uid,
          p_whatsapp_checked: edit.whatsapp,
          p_call_checked: edit.call,
          p_status: edit.status,
          p_note: edit.note.trim() || null
        }
      )

      if (e) failed.push(`${labelOf(r)}: ${e.message}`)
      else succeeded.push(uid)
    }

    // Keep failed edits staged; retain successful values as the new baseline.
    if (succeeded.length) {
      setEdits(old => {
        const next = { ...old }
        for (const uid of succeeded) delete next[uid]
        return next
      })
    }

    setBusy('')
    await load()

    if (failed.length) {
      setError(`${succeeded.length} saved; ${failed.length} failed. Failed changes remain staged. ${failed.join(' | ')}`)
    } else {
      setNotice(`All ${succeeded.length} vendor contact record(s) saved successfully.`)
    }
  }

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
            <label>{t('Review note')}<textarea value={notes[uid] ?? ''} onChange={e => setNotes(old => ({ ...old, [uid]: e.target.value }))} placeholder={t('Reason for rejection or resubmission, if applicable')} />
            </label>
            <div className="admin-actions">
              <M3Button className="admin-button" disabled={busy === uid} onClick={() => void reviewRider(r, 'approved')}>{t('Approve')}</M3Button>
              <M3Button className="admin-secondary" disabled={busy === uid} onClick={() => void reviewRider(r, 'request_resubmission')}>{t('Request resubmission')}</M3Button>
              <M3Button className="admin-secondary danger" disabled={busy === uid} onClick={() => void reviewRider(r, 'rejected')}>{t('Reject')}</M3Button>
            </div>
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

      <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:'12px',flexWrap:'wrap',marginBottom:'14px'}}>
        <span className="admin-muted">
          {vendors.length} vendor(s) · {vendors.filter(vendorDirty).length} unsaved change(s)
        </span>
        {canManageVendors && <M3Button
          className="admin-button"
          disabled={busy !== '' || loading || !vendors.some(vendorDirty)}
          onClick={() => void saveAllVendors()}
        >
          {busy === 'all' ? 'Saving all…' : 'Save All Changes'}
        </M3Button>}
      </div>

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
            const dirty = vendorDirty(r)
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

                <label className="admin-check-row">
                  <input type="checkbox" checked={edit.whatsapp}
                    disabled={!canManageVendors || busy !== ''}
                    onChange={e => setEdits(old => ({
                      ...old,
                      [uid]: {...edit, whatsapp:e.target.checked}
                    }))} />
                  {t('WhatsApp contact checked')}
                </label>

                <label className="admin-check-row">
                  <input type="checkbox" checked={edit.call}
                    disabled={!canManageVendors || busy !== ''}
                    onChange={e => setEdits(old => ({
                      ...old,
                      [uid]: {...edit, call:e.target.checked}
                    }))} />
                  {t('Local phone call checked')}
                </label>

                <label>
                  {t('Verification status')}
                  <select value={edit.status} disabled={!canManageVendors || busy !== ''}
                    onChange={e => setEdits(old => ({
                      ...old,
                      [uid]: {...edit, status:e.target.value}
                    }))}>
                    <option value="pending">{t('Pending')}</option>
                    <option value="verified">{t('Verified')}</option>
                    <option value="unreachable">{t('Unreachable')}</option>
                    <option value="update_requested">{t('Updated contact requested')}</option>
                  </select>
                </label>

                <label>
                  {t('Verification note')}
                  <textarea value={edit.note} disabled={!canManageVendors || busy !== ''}
                    onChange={e => setEdits(old => ({
                      ...old,
                      [uid]: {...edit, note:e.target.value}
                    }))}
                    placeholder={t('Optional contact-check outcome or explanation')} />
                </label>

                <span className="admin-muted">
                  {dirty ? 'Unsaved changes' : 'No unsaved changes'}
                </span>
              </div>}
            </article>
          })}
        </div>
      </div>}
    </section>}

  </div>
}
