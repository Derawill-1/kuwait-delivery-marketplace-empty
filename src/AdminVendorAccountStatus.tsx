import { M3Button } from './components/ui/M3Components';
import { useEffect, useState } from 'react'
import { M3Toast } from './components/ui/M3Toast'
import { supabase } from './lib/supabase'
import { translateAdmin } from './admin-i18n'
import { fmtDateTime } from './formatDate'

type Row = Record<string, any>

export default function AdminVendorAccountStatus({
  canManageVendors,
  canViewVendors,
  language = 'en'
}: {
  canManageVendors: boolean
  canViewVendors: boolean
  language?: 'en' | 'ar'
}) {
  const t = (value: string) => translateAdmin(value, language)
  const [requests, setRequests] = useState<Row[]>([])
  const [vendors, setVendors] = useState<Row[]>([])
  const [staff, setStaff] = useState<Row[]>([])
  const [access, setAccess] = useState<Row>({})
  const [vendorId, setVendorId] = useState('')
  const [newStatus, setNewStatus] = useState('active')
  const [reason, setReason] = useState('')
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({})
  const [staffId, setStaffId] = useState('')
  const [expiry, setExpiry] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [shown, setShown] = useState(10)
  const [openId, setOpenId] = useState('')

  const owner = access?.is_owner === true
  const canApprove = access?.can_approve === true

  async function load() {
    setMessage('')
    const [a, r] = await Promise.all([
      supabase.rpc('rabta_vendor_account_status_access'),
      supabase.rpc('rabta_admin_list_vendor_account_status_requests')
    ])
    if (a.error) setMessage(a.error.message)
    else setAccess(a.data || {})
    if (r.error) setMessage(r.error.message)
    else setRequests(Array.isArray(r.data) ? r.data : [])

    if (canViewVendors || canManageVendors || owner) {
      const v = await supabase.rpc('rabta_admin_list_people', {
        p_search: null,
        p_kind: 'vendor'
      })
      if (!v.error) setVendors(Array.isArray(v.data) ? v.data : [])
    }

    if (owner) {
      const s = await supabase.rpc('rabta_admin_list_vendor_status_approval_staff')
      if (!s.error) setStaff(Array.isArray(s.data) ? s.data : [])
    }
  }

  useEffect(() => {
    load()
  }, [canManageVendors, canViewVendors, owner])

  async function requestChange() {
    if (!vendorId || reason.trim().length < 3) {
      setMessage('Select a vendor and enter a reason of at least 3 characters.')
      return
    }
    setBusy(true)
    const result = await supabase.rpc('rabta_admin_request_vendor_account_status', {
      p_vendor_user_id: vendorId,
      p_requested_status: newStatus,
      p_reason: reason.trim()
    })
    setBusy(false)
    if (result.error) {
      setMessage(result.error.message)
      return
    }
    setReason('')
    setMessage('Status change request submitted for approval.')
    await load()
  }

  async function approve(id: string) {
    setBusy(true)
    setMessage('Approving request...')
    try {
      const result = await supabase.rpc('rabta_admin_approve_vendor_account_status', {
        p_request_id: id
      })

      if (result.error) {
        setMessage('Approval failed: ' + result.error.message)
        return
      }

      await load()
      setMessage('Request approved and account status updated.')
    } catch (error) {
      setMessage('Approval failed: ' + (error instanceof Error ? error.message : String(error)))
    } finally {
      setBusy(false)
    }
  }

  async function reject(id: string) {
    const why = (rejectReasons[id] || '').trim()
    if (why.length < 3) {
      setMessage('Enter a rejection reason of at least 3 characters.')
      return
    }
    setBusy(true)
    const result = await supabase.rpc('rabta_admin_reject_vendor_account_status', {
      p_request_id: id,
      p_reason: why
    })
    setBusy(false)
    setMessage(result.error?.message || 'Request rejected.')
    await load()
  }

  async function delegate(enabled: boolean) {
    if (!staffId) {
      setMessage('Select a staff member first.')
      return
    }
    setBusy(true)
    const result = await supabase.rpc('rabta_admin_set_vendor_status_delegation', {
      p_user_id: staffId,
      p_enabled: enabled,
      p_expires_at: enabled && expiry ? new Date(expiry).toISOString() : null
    })
    setBusy(false)
    setMessage(result.error?.message || (enabled ? 'Approval authority delegated.' : 'Delegation revoked.'))
    await load()
  }

  const fieldStyle: React.CSSProperties = {
    padding: '9px', border: '1px solid var(--admin-border, #ccc)',
    borderRadius: '7px', minWidth: '0', maxWidth: '100%'
  }
  const buttonStyle: React.CSSProperties = {
    padding: '9px 13px', borderRadius: '7px', border: '1px solid #999',
    cursor: 'pointer', margin: '3px'
  }
  const panelStyle: React.CSSProperties = {
    padding: '14px', border: '1px solid var(--admin-border, #ddd)',
    borderRadius: '10px', marginTop: '14px'
  }

  if (!canViewVendors && !canManageVendors && !canApprove && !owner) return null

  return <section className="admin-panel vas-panel">
    <h2>{t('Vendor account status approvals')}</h2>
    <p className="admin-muted">
      Account activation and suspension are separate from contact verification.
      Changes take effect only after authorized approval.
    </p>

    <M3Toast kind={/error|fail|denied|not allowed|invalid|required|permission|violat/i.test(message) ? 'error' : 'success'} message={t(message)} onClose={() => setMessage('')}/>

    {(canManageVendors || owner) && <div style={panelStyle}>
      <h3>{t('Request an account-status change')}</h3>
      <select style={fieldStyle} value={vendorId} onChange={e => setVendorId(e.target.value)}>
        <option value="">{t('Select vendor')}</option>
        {vendors.map(v => <option key={v.user_id} value={v.user_id}>
          {v.business_name || v.full_name || 'Vendor'} {v.vendor_number ? `(${v.vendor_number})` : ''}
        </option>)}
      </select>
      <select style={fieldStyle} value={newStatus} onChange={e => setNewStatus(e.target.value)}>
        <option value="active">{t('Activate account')}</option>
        <option value="suspended">{t('Suspend account')}</option>
      </select>
      <textarea
        style={{ ...fieldStyle, display: 'block', width: '100%', marginTop: '9px' }}
        rows={2}
        value={reason}
        onChange={e => setReason(e.target.value)}
        placeholder={t('Reason for this change (required)')}
      />
      <M3Button
        type="button"
        style={buttonStyle}
        disabled={busy}
        onClick={() => {
          void requestChange();
        }}
      >{busy ? 'Submitting...' : t('Submit for approval')}</M3Button>
    </div>}

    <div style={panelStyle}>
      <h3>{t('Account-status requests and history')}</h3>
      {!requests.length && <p className="admin-muted">{t('No account-status requests found.')}</p>}
      <div className="vas-history">
        {[...requests].sort((a, b) => (b.status === 'pending' ? 1 : 0) - (a.status === 'pending' ? 1 : 0)).slice(0, shown).map(r => {
          const vendor = vendors.find(v => v.user_id === r.vendor_user_id)
          const isOpen = openId === String(r.id)
          const st = String(r.status || '')
          return <div key={r.id} className="vas-item">
            <button type="button" className="vas-item-head" aria-expanded={isOpen} onClick={() => setOpenId(isOpen ? '' : String(r.id))}>
              <strong>{vendor?.business_name || r.business_name || 'Vendor account'}</strong>
              <span className={'vas-chip vas-chip--' + st}>{st ? t(st.charAt(0).toUpperCase() + st.slice(1)) : '—'}</span>
            </button>
            {isOpen && <div className="vas-item-body">
              <div><span className="admin-muted">{t('Change')}</span><div>{r.previous_status} → {r.requested_status}</div></div>
              <div><span className="admin-muted">{t('Reason')}</span><div>{r.reason || '—'}</div></div>
              <div><span className="admin-muted">{t('Requested')}</span><div>{r.requested_at ? fmtDateTime(r.requested_at) : '—'}</div></div>
              {r.rejection_reason && <div><span className="admin-muted">{t('Rejection reason')}</span><div>{r.rejection_reason}</div></div>}
              {st === 'pending' && canApprove && <div className="vas-pending">
                <textarea
                  style={{ ...fieldStyle, display: 'block', width: '100%' }}
                  rows={2}
                  value={rejectReasons[r.id] || ''}
                  onChange={e => setRejectReasons(old => ({ ...old, [r.id]: e.target.value }))}
                  placeholder={t('Rejection reason')}
                />
                <div className="vas-actions">
                  <M3Button type="button" style={buttonStyle} disabled={busy}
                    onClick={(event) => { event.preventDefault(); event.stopPropagation(); void approve(r.id); }}>
                    {t('Approve')}
                  </M3Button>
                  <M3Button type="button" style={buttonStyle} disabled={busy}
                    onClick={(event) => { event.preventDefault(); event.stopPropagation(); void reject(r.id); }}>
                    {t('Reject')}
                  </M3Button>
                </div>
              </div>}
            </div>}
          </div>
        })}
      </div>
      {requests.length > shown && <M3Button type="button" variant="outlined" onClick={() => setShown(n => n + 10)}>
        {t('Load more')} ({requests.length - shown} {t('remaining')})
      </M3Button>}
    </div>

    {owner && <div style={panelStyle}>
      <h3>{t('Delegate approval authority')}</h3>
      <p className="admin-muted">
        Only the Owner can grant or revoke this separate authority.
        Delegated staff cannot approve their own requests.
      </p>
      <select style={fieldStyle} value={staffId} onChange={e => setStaffId(e.target.value)}>
        <option value="">{t('Select active staff member')}</option>
        {staff.map(s => <option key={s.user_id} value={s.user_id}>
          {s.full_name || s.mobile || s.user_id}
          {s.is_delegated ? ' — currently delegated' : ''}
        </option>)}
      </select>
      <label style={{ display: 'block', marginTop: '9px' }}>{t('Optional delegation expiry')}</label>
      <input style={fieldStyle} type="datetime-local" value={expiry} onChange={e => setExpiry(e.target.value)} />
      <div className="vas-actions">
        <M3Button style={buttonStyle} disabled={busy} onClick={() => delegate(true)}>{t('Grant approval authority')}</M3Button>
        <M3Button style={buttonStyle} disabled={busy} onClick={() => delegate(false)}>{t('Revoke authority')}</M3Button>
      </div>
      {staff.map(s => <p className="admin-muted" key={s.user_id}>
        {s.full_name || s.mobile || s.user_id}: {s.is_delegated ? 'Delegated' : 'Not delegated'}
        {s.expires_at ? ` · Expires ${fmtDateTime(s.expires_at)}` : ''}
      </p>)}
    </div>}
  </section>
}
