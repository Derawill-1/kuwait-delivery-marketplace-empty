import { M3Button } from './components/ui/M3Components';
import { useCallback, useEffect, useState } from 'react'
import { supabase } from './lib/supabase'
import { fmtDate, fmtDateTime } from './formatDate'

type Row = Record<string, any>

const money = (v: any) => `${Number(v || 0).toFixed(3)} KD`
const rows = (v: any): Row[] => Array.isArray(v) ? v : v ? [v] : []

export default function RiderPayouts() {
  const [overview, setOverview] = useState<Row>({})
  const [history, setHistory] = useState<Row[]>([])
  const [earnings, setEarnings] = useState<Row[]>([])
  const [amount, setAmount] = useState('')
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    const [o, h] = await Promise.all([
      supabase.rpc('rider_payout_overview'),
      supabase.rpc('rider_payout_history')
    ])
    if (!o.error) setOverview(rows(o.data)[0] || {})
    if (!h.error) {
      const list = rows(h.data)
      setHistory(list)
      setEarnings(list)
    }
    if (o.error) setMessage(o.error.message)
    if (h.error) setMessage(h.error.message)
    setLoading(false)
  }, [])

  useEffect(() => { void load() }, [load])

  const request = async () => {
    const value = Number(amount)
    if (!Number.isFinite(value) || value <= 0) {
      setMessage('Enter a valid withdrawal amount.')
      return
    }
    setLoading(true)
    const { error } = await supabase.rpc('rider_request_payout', {
      p_amount: value
    })
    setMessage(error ? error.message : 'Withdrawal request submitted.')
    setAmount('')
    await load()
    setLoading(false)
  }

  const value = (...keys: string[]) => {
    for (const key of keys) if (overview[key] !== undefined) return overview[key]
    return 0
  }

  return <div className="rp-wrap">
    <div className="rp-heading">
      <div><h2>My earnings & payouts</h2><p>Track completed deliveries and payout progress.</p></div>
      <M3Button onClick={() => void load()} disabled={loading}>Refresh</M3Button>
    </div>
    {message && <div className="rp-message">{message}</div>}
    <div className="rp-cards">
      <div><span>Available balance</span><strong>{money(value('available_balance','available_amount','available'))}</strong></div>
      <div><span>Reserved / processing</span><strong>{money(value('reserved_balance','processing_amount','processing'))}</strong></div>
      <div><span>Total paid</span><strong>{money(value('paid_balance','paid_amount','paid'))}</strong></div>
    </div>
    <section className="rp-panel">
      <h3>Request a withdrawal</h3>
      <p>Your payout destination must be saved and verified before Finance can approve payment. Minimum withdrawal rules may apply.</p>
      <div className="rp-request">
        <input type="number" min="0.001" step="0.001" value={amount}
          onChange={e => setAmount(e.target.value)} placeholder="Amount in KD" />
        <M3Button disabled={loading} onClick={() => void request()}>Submit request</M3Button>
      </div>
    </section>
    <section className="rp-panel">
      <h3>Payout history</h3>
      {history.length === 0 ? <p>No payout records yet.</p> :
        <div className="rp-table-wrap"><table className="rp-table">
          <thead><tr><th>Date</th><th>Amount</th><th>Status</th><th>Reference</th></tr></thead>
          <tbody>{history.map((r,i) => <tr key={r.id || i}>
            <td>{r.created_at ? fmtDateTime(r.created_at) : '—'}</td>
            <td>{money(r.amount)}</td><td>{r.status || '—'}</td>
            <td>{r.transfer_reference || r.reference || '—'}</td>
          </tr>)}</tbody>
        </table></div>}
    </section>
    <section className="rp-panel">
      <h3>Earnings records</h3>
      {earnings.length === 0 ? <p>Completed-delivery earnings will appear here when recorded.</p> :
        <div className="rp-table-wrap"><table className="rp-table">
          <thead><tr><th>Date</th><th>Amount</th><th>Status</th><th>Details</th></tr></thead>
          <tbody>{earnings.map((r,i) => <tr key={r.id || i}>
            <td>{r.created_at ? fmtDate(r.created_at) : '—'}</td>
            <td>{money(r.amount)}</td><td>{r.status || '—'}</td>
            <td>{r.description || r.order_number || r.delivery_id || '—'}</td>
          </tr>)}</tbody>
        </table></div>}
    </section>
  </div>
}
