import { M3Chevron } from './components/ui/M3Chevron';
import { M3Button } from './components/ui/M3Components';
import { useCallback, useEffect, useState } from 'react'
import { supabase } from './lib/supabase'
import { translateAdmin } from './admin-i18n'
import { fmtDateTime } from './formatDate'

type Row = Record<string, any>
const rows = (v: any): Row[] => Array.isArray(v) ? v : v ? [v] : []

const dateText = (v: any) => v ? fmtDateTime(v) : '—'
const pretty = (v: any) => {
  if (v === null || v === undefined) return '—'
  if (typeof v !== 'object') return String(v)
  return JSON.stringify(v, null, 2)
}

export default function AdminPayoutPolicy({ canManage, language = 'en' }: { canManage: boolean; language?: 'en' | 'ar' }) {
  const t = (value: string) => translateAdmin(value, language)
  const [requests, setRequests] = useState<Row[]>([])
  const [staff, setStaff] = useState<Row[]>([])
  const [access, setAccess] = useState<Row>({})
  const [workingDays, setWorkingDays] = useState('3')
  const [interval, setInterval] = useState('48')
  const [minimum, setMinimum] = useState('0')
  const [cutoff, setCutoff] = useState('')
  const [selectedStaff, setSelectedStaff] = useState('')
  const [expiry, setExpiry] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(false)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [rejectReason, setRejectReason] = useState('')

  const pending = requests.filter(r => r.status === 'pending')
  const selectedPending = selected.filter(id => pending.some(r => r.id === id))

  const load = useCallback(async () => {
    setLoading(true)
    const [s, r, a] = await Promise.all([
      supabase.rpc('rabta_admin_list_payout_settings'),
      supabase.rpc('rabta_list_payout_policy_requests'),
      supabase.rpc('rabta_payout_policy_approval_access')
    ])

    if (!s.error) {
      const x = rows(s.data)[0] || s.data || {}
      setWorkingDays(String(x.working_days_per_cycle ?? 3))
      setInterval(String(x.register_interval_hours ?? 48))
      setMinimum(String(x.minimum_payout_amount ?? 0))
      setCutoff(x.cutoff_time || '')
    } else setNotice(s.error.message)

    if (!r.error) {
      setRequests(rows(r.data))
    } else setNotice(r.error.message)

    if (!a.error) setAccess(a.data || {})
    else setNotice(a.error.message)

    if (!a.error && a.data?.is_owner) {
      const d = await supabase.rpc('rabta_list_payout_policy_staff')
      if (!d.error) {
        const list = rows(d.data)
        setStaff(list)
        setSelectedStaff(current => current || list.find(x => x.is_active && x.role_key !== 'owner')?.user_id || '')
      } else setNotice(d.error.message)
    }
    setLoading(false)
  }, [])

  useEffect(() => { void load() }, [load])

  const run = async (name: string, args: Row = {}) => {
    setLoading(true)
    setNotice('')
    const { error, data } = await supabase.rpc(name, args)
    if (error) setNotice(error.message)
    else setNotice(typeof data === 'string' ? data : 'Action completed successfully.')
    await load()
    setLoading(false)
  }

  const submit = () => {
    if (!canManage && !access.is_owner) {
      setNotice('You do not have permission to request payout policy changes.')
      return
    }
    void run('rabta_request_payout_policy_change', {
      p_working_days: Number(workingDays),
      p_register_interval_hours: Number(interval),
      p_minimum_payout_amount: Number(minimum),
      p_cutoff_time: cutoff || null
    })
  }

  const delegate = (enabled: boolean) => {
    if (!selectedStaff) {
      setNotice('Select an active staff account first.')
      return
    }
    void run('rabta_set_payout_policy_delegation', {
      p_user_id: selectedStaff,
      p_enabled: enabled,
      p_expires_at: enabled && expiry ? new Date(expiry).toISOString() : null
    })
  }

  const toggleSelected = (id: string) => {
    setSelected(old => old.includes(id) ? old.filter(x => x !== id) : [...old, id])
  }

  const processSelected = async (kind: 'approve' | 'reject') => {
    const ids = selectedPending
    if (!ids.length) {
      setNotice('Expand a pending request and select at least one request first.')
      return
    }
    if (kind === 'reject' && rejectReason.trim().length < 3) {
      setNotice('Enter a rejection reason of at least 3 characters.')
      return
    }

    const confirmed = window.confirm(
      kind === 'approve'
        ? `Approve and apply ${ids.length} selected policy request(s)?`
        : `Reject ${ids.length} selected policy request(s)?`
    )
    if (!confirmed) return

    setLoading(true)
    setNotice('')
    let completed = 0
    let failure = ''

    for (const id of ids) {
      const result = kind === 'approve'
        ? await supabase.rpc('rabta_approve_payout_policy_change', { p_request_id: id })
        : await supabase.rpc('rabta_reject_payout_policy_change', {
            p_request_id: id,
            p_reason: rejectReason.trim()
          })

      if (result.error) {
        failure = result.error.message
        break
      }
      completed++
    }

    setSelected([])
    if (kind === 'reject' && completed) setRejectReason('')
    setNotice(failure
      ? `${completed} request(s) processed. Stopped because: ${failure}`
      : `${completed} policy request(s) ${kind === 'approve' ? 'approved and applied' : 'rejected'}.`
    )
    await load()
    setLoading(false)
  }

  return (
    <section className="rp-panel rp-policy">
      <div className="rp-section-heading">
        <div>
          <h3>{t('Payout policy change approvals')}</h3>
          <p>{t('Review proposed changes before they take effect.')}</p>
        </div>
        <M3Button className="rp-secondary-btn" disabled={loading} onClick={() => void load()}>{t('Refresh')}</M3Button>
      </div>

      {(canManage || access.is_owner) && (
        <div className="rp-subpanel">
          <h4>{t('Request a policy change')}</h4>
          <div className="rp-form-grid">
            <label>
              <span>{t('Automatic eligibility cycle')}</span>
              <small>{t('Kuwait working days')}</small>
              <input type="number" min="1" max="31" value={workingDays}
                onChange={e => setWorkingDays(e.target.value)} />
            </label>
            <label>
              <span>{t('Register compilation interval')}</span>
              <small>{t('Hours')}</small>
              <input type="number" min="1" max="720" value={interval}
                onChange={e => setInterval(e.target.value)} />
            </label>
            <label>
              <span>{t('Minimum payout')}</span>
              <small>{t('Kuwaiti dinar (KD)')}</small>
              <input type="number" min="0" step="0.001" value={minimum}
                onChange={e => setMinimum(e.target.value)} />
            </label>
            <label>
              <span>{t('Optional cutoff time')}</span>
              <small>{t('Leave blank if not applicable')}</small>
              <input type="time" value={cutoff}
                onChange={e => setCutoff(e.target.value)} />
            </label>
          </div>
          <div className="rp-form-footer">
            <M3Button className="rp-primary-btn" disabled={loading} onClick={submit}>{t('Submit policy change for approval')}</M3Button>
          </div>
        </div>
      )}

      {access.can_approve && (
        <div className="rp-subpanel">
          <div className="rp-section-heading">
            <div>
              <h4>{t('Pending policy requests')}</h4>
              <p>{t('Open a request to review its details and select it for action.')}</p>
            </div>
            <span className="rp-count">{pending.length} pending</span>
          </div>

          {pending.length === 0 ? (
            <div className="rp-empty">{t('There are no pending policy requests.')}</div>
          ) : (
            <div className="rp-request-list">
              {pending.map((r, index) => {
                const isOpen = expanded === r.id
                const isSelected = selected.includes(r.id)
                return (
                  <article className={`rp-request-item ${isOpen ? 'is-open' : ''}`} key={r.id}>
                    <M3Button className="rp-request-summary" type="button"
                      aria-expanded={isOpen}
                      onClick={() => setExpanded(isOpen ? null : r.id)}>
                      <span className="rp-request-index">{index + 1}</span>
                      <span className="rp-request-summary-text">
                        <strong>{t('Policy request')}</strong>
                        <small>{dateText(r.requested_at)}</small>
                      </span>
                      <span className="rp-status-pending">{t('Pending')}</span>
                      <M3Chevron open={isOpen} />
                    </M3Button>
                    {isOpen && (
                      <div className="rp-request-details">
                        <label className="rp-select-request">
                          <input type="checkbox" checked={isSelected}
                            onChange={() => toggleSelected(r.id)} />
                          <span>{t('Select this request for approval or rejection')}</span>
                        </label>
                        <div className="rp-change-grid">
                          <div>
                            <strong>{t('Previous settings')}</strong>
                            <pre>{pretty(r.previous_settings)}</pre>
                          </div>
                          <div>
                            <strong>{t('Proposed settings')}</strong>
                            <pre>{pretty(r.requested_settings)}</pre>
                          </div>
                        </div>
                        <div className="rp-request-meta">
                          <span>Request ID: {r.id}</span>
                          <span>Submitted: {dateText(r.requested_at)}</span>
                        </div>
                      </div>
                    )}
                  </article>
                )
              })}
            </div>
          )}

          {pending.length > 0 && (
            <div className="rp-bulk-actions">
              <div className="rp-bulk-topline">
                <span>{selectedPending.length} request(s) selected</span>
                <M3Button className="rp-text-btn" type="button"
                  onClick={() => setSelected(pending.map(r => r.id))}>
                  Select all pending
                </M3Button>
                <M3Button className="rp-text-btn" type="button" onClick={() => setSelected([])}>
                  Clear selection
                </M3Button>
              </div>
              <textarea value={rejectReason} onChange={e => setRejectReason(e.target.value)}
                rows={2} placeholder={t('Rejection reason (required when rejecting selected requests)')} />
              <div className="rp-bulk-buttons">
                <M3Button className="rp-primary-btn" disabled={loading || !selectedPending.length}
                  onClick={() => void processSelected('approve')}>
                  Approve selected
                </M3Button>
                <M3Button className="rp-danger-btn" disabled={loading || !selectedPending.length || rejectReason.trim().length < 3}
                  onClick={() => void processSelected('reject')}>
                  Reject selected
                </M3Button>
              </div>
            </div>
          )}
        </div>
      )}

      {access.is_owner && (
        <div className="rp-subpanel">
          <h4>{t('Delegated approval authority')}</h4>
          <p>{t('Only the Owner can grant or revoke this authority.')}</p>
          <div className="rp-form-grid rp-delegation-grid">
            <label>
              <span>{t('Active staff account')}</span>
              <select value={selectedStaff} onChange={e => setSelectedStaff(e.target.value)}>
                <option value="">{t('Select staff')}</option>
                {staff.filter(s => s.is_active && s.role_key !== 'owner').map(s => (
                  <option key={s.user_id} value={s.user_id}>
                    {s.full_name} — {s.role_key}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>{t('Optional delegation expiry')}</span>
              <small>{t('Leave blank for no expiry')}</small>
              <input type="datetime-local" value={expiry}
                onChange={e => setExpiry(e.target.value)} />
            </label>
          </div>
          <div className="rp-form-footer rp-delegation-actions">
            <M3Button className="rp-primary-btn" disabled={loading || !selectedStaff}
              onClick={() => delegate(true)}>{t('Grant approval authority')}</M3Button>
            <M3Button className="rp-danger-btn" disabled={loading || !selectedStaff}
              onClick={() => delegate(false)}>{t('Revoke authority')}</M3Button>
          </div>
          <h4 className="rp-subheading">{t('Current delegated staff')}</h4>
          <div className="rp-delegated-list">
            {staff.filter(s => s.delegated).map(s => (
              <div key={s.user_id}>
                <strong>{s.full_name}</strong>
                <span>{s.role_key}</span>
                <small>{s.expires_at ? `${t('Expires')} ${dateText(s.expires_at)}` : t('No expiry')}</small>
              </div>
            ))}
            {!staff.some(s => s.delegated) && <p className="rp-empty">{t('No active delegated approvers.')}</p>}
          </div>
        </div>
      )}

      <div className="rp-subpanel rp-history">
        <div className="rp-section-heading">
          <div>
            <h4>{t('Policy request history')}</h4>
            <p>{t('Open any entry to inspect its details and outcome.')}</p>
          </div>
          <span className="rp-count">{requests.length} records</span>
        </div>
        {requests.length === 0 ? <div className="rp-empty">{t('No policy request history yet.')}</div> : (
          <div className="rp-request-list">
            {requests.map((r, index) => {
              const isOpen = expanded === `history-${r.id}`
              return (
                <article className={`rp-request-item ${isOpen ? 'is-open' : ''}`} key={`history-${r.id}`}>
                  <M3Button className="rp-request-summary" type="button"
                    aria-expanded={isOpen}
                    onClick={() => setExpanded(isOpen ? null : `history-${r.id}`)}>
                    <span className="rp-request-index">{index + 1}</span>
                    <span className="rp-request-summary-text">
                      <strong>{t('Policy request')}</strong>
                      <small>{dateText(r.requested_at)}</small>
                    </span>
                    <span className={`rp-status-${String(r.status || 'unknown').toLowerCase()}`}>
                      {String(r.status || 'unknown').replaceAll('_', ' ')}
                    </span>
                    <M3Chevron open={isOpen} />
                  </M3Button>
                  {isOpen && (
                    <div className="rp-request-details">
                      <div className="rp-change-grid">
                        <div><strong>{t('Previous settings')}</strong><pre>{pretty(r.previous_settings)}</pre></div>
                        <div><strong>{t('Requested settings')}</strong><pre>{pretty(r.requested_settings)}</pre></div>
                      </div>
                      <div className="rp-request-meta">
                        <span>Requested: {dateText(r.requested_at)}</span>
                        {r.approved_at && <span>Approved: {dateText(r.approved_at)}</span>}
                        {r.rejected_at && <span>Rejected: {dateText(r.rejected_at)}</span>}
                      </div>
                      {r.rejection_reason && <p className="rp-rejection-note">Rejection reason: {r.rejection_reason}</p>}
                    </div>
                  )}
                </article>
              )
            })}
          </div>
        )}
      </div>

      {notice && <p className="rp-message" role="status">{notice}</p>}
      <div className="rp-form-footer">
        <M3Button className="rp-secondary-btn" disabled={loading} onClick={() => void load()}>
          {loading ? 'Working…' : 'Refresh policy records'}
        </M3Button>
      </div>
    </section>
  )
}
