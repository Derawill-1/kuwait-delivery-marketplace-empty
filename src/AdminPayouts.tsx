import { M3Button } from './components/ui/M3Components';
import { useCallback, useEffect, useState } from 'react'
import { supabase } from './lib/supabase'
import { translateAdmin } from './admin-i18n'
import AdminPayoutPolicy from './AdminPayoutPolicy'

type Row = Record<string, any>
const list = (v: any): Row[] => Array.isArray(v) ? v : v ? [v] : []
const kd = (v: any) => `${Number(v || 0).toFixed(3)} KD`

export default function AdminPayouts({ canView, canManage, language = 'en' }: {
  canView: boolean; canManage: boolean; language?: 'en' | 'ar'; }) {
  const t = (value: string) => translateAdmin(value, language)
  const [register, setRegister] = useState<Row[]>([])
  const [settings, setSettings] = useState<Row>({})
  const [batch, setBatch] = useState('')
  const [loading, setLoading] = useState(false)
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    if (!canView) return
    setLoading(true)
    const [s,r] = await Promise.all([
      supabase.rpc('rabta_admin_list_payout_settings'),
      supabase.rpc('rabta_admin_list_rider_payout_register')
    ])
    if (!s.error) {
      const x = list(s.data)[0] || {}
      setSettings(x)
    } else setNotice(s.error.message)
    if (!r.error) setRegister(list(r.data))
    else setNotice(r.error.message)
    setLoading(false)
  }, [canView])

  useEffect(() => { void load() }, [load])

  const action = async (name: string, args: Row = {}) => {
    setLoading(true)
    setNotice('')
    const { error, data } = await supabase.rpc(name, args)
    setNotice(error ? error.message : (typeof data === 'string' ? data : 'Action completed.'))
    await load()
    setLoading(false)
  }

  const compile = async () => {
    setLoading(true)
    const { data, error } = await supabase.rpc('rabta_admin_compile_rider_payout_register')
    if (error) setNotice(error.message)
    else {
      const result = list(data)[0] || data || {}
      const id = result.batch_id || result.id
      if (id) setBatch(String(id))
      setNotice('Register compilation completed. Refreshing records.')
    }
    await load()
    setLoading(false)
  }

  const exportCsv = () => {
    const cols = ['rider_name','rider_id','amount','payout_method','payout_destination','status','requires_manual_review']
    const csv = [cols.join(','), ...register.map(r => cols.map(k =>
      `"${String(r[k] ?? '').replace(/"/g,'""')}"`).join(','))].join('\n')
    const url = URL.createObjectURL(new Blob([csv], {type:'text/csv;charset=utf-8'}))
    const a = document.createElement('a')
    a.href = url; a.download = 'rabta-rider-payment-register.csv'; a.click()
    URL.revokeObjectURL(url)
  }

  if (!canView) return <p>{t('You do not have permission to view rider payouts.')}</p>

  return <div className="rp-wrap">
    <AdminPayoutPolicy language={language} canManage={canManage} />
    <div className="rp-heading">
      <div><h2>{t('Rider payout management')}</h2><p>{t('Payment register, approvals and transfer reconciliation.')}</p></div>
      <M3Button onClick={() => void load()} disabled={loading}>{t('Refresh')}</M3Button>
    </div>
    {notice && <div className="rp-message">{notice}</div>}
    <section className="rp-panel">
      <h3>{t('Payout policy')}</h3>
      <div className="rp-cards">
        <div><span>{t('Automatic eligibility cycle')}</span><strong>{settings.working_days_per_cycle ?? 3} working days</strong></div>
        <div><span>{t('Register compilation interval')}</span><strong>{settings.register_interval_hours ?? 48} hours</strong></div>
        <div><span>{t('Minimum payout')}</span><strong>{kd(settings.minimum_payout_amount)}</strong></div>
      </div>

    </section>
    <section className="rp-panel">
      <div className="rp-heading"><div><h3>{t('Payment register')}</h3><p>{t('Includes eligible automatic payouts and rider withdrawal requests.')}</p></div>
        <div className="rp-request">
          {canManage && <M3Button disabled={loading} onClick={() => void compile()}>{t('Compile register')}</M3Button>}
          <M3Button onClick={exportCsv}>{t('Export CSV')}</M3Button>
        </div>
      </div>
      {batch && <p>Current batch: {batch}</p>}
      <div className="rp-table-wrap"><table className="rp-table">
        <thead><tr><th>{t('Rider')}</th><th>{t('Amount')}</th><th>{t('Destination')}</th><th>{t('Status')}</th><th>{t('Review')}</th><th>{t('Actions')}</th></tr></thead>
        <tbody>{register.map((r,i) => <tr key={r.payout_id || r.id || i}>
          <td>{r.rider_name || r.full_name || r.rider_id || 'Rider'}</td>
          <td>{kd(r.amount)}</td>
          <td>{r.payout_method || ''} {r.payout_destination || r.wamd_number || r.iban || ''}</td>
          <td>{r.status || '—'}</td>
          <td>{r.requires_manual_review ? 'Manual review required' : r.destination_verified === false ? 'Unverified destination' : '—'}</td>
          <td className="rp-actions">
            {canManage && <M3Button disabled={loading || r.requires_manual_review || r.destination_verified === false}
              onClick={() => void action('rabta_admin_approve_rider_payout', {p_payout_id:r.payout_id || r.id})}>{t('Approve')}</M3Button>}
            {canManage && <M3Button disabled={loading}
              onClick={() => { const reason = window.prompt(t('Reason for rejection?')); if (reason) void action('rabta_admin_reject_rider_payout', {p_payout_id:r.payout_id || r.id,p_reason:reason}) }}>{t('Reject')}</M3Button>}
            {canManage && <M3Button disabled={loading}
              onClick={() => { const ref = window.prompt(t('Enter actual WAMD/bank transfer reference:')); if (ref) void action('rabta_admin_mark_rider_payout_paid', {p_payout_id:r.payout_id || r.id,p_transfer_reference:ref}) }}>{t('Mark paid')}</M3Button>}
          </td>
        </tr>)}</tbody>
      </table></div>
      {register.length === 0 && <p>{t('No payment register records found yet.')}</p>}
      {canManage && <M3Button disabled={loading || !batch} onClick={() => void action('rabta_admin_approve_rider_payout_batch',{p_batch_id:batch})}>{t('Approve eligible batch')}</M3Button>}
    </section>
  </div>
}
