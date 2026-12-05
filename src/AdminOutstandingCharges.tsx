/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useState } from 'react';
import { supabase } from './lib/supabase';
import { M3Button } from './components/ui/M3Components';
import { M3Pill, M3RecordCard } from './components/ui/M3RecordCard';
import { M3Toast } from './components/ui/M3Toast';
import { fmtDateTime } from './formatDate'

const money = (n: unknown) => Number(n || 0).toFixed(3) + ' KWD';
const FILTERS: [string, string][] = [['', 'All'], ['outstanding', 'Outstanding'], ['partially_paid', 'Partly paid'], ['paid', 'Paid'], ['waived', 'Waived']];
const toneOf = (s: string) => (s === 'paid' ? 'success' : s === 'outstanding' || s === 'partially_paid' ? 'attention' : 'neutral');
const short = (id: string) => (id ? String(id).slice(0, 8) + '…' : '—');

export default function AdminOutstandingCharges() {
  const [data, setData] = useState<any>(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [vendors, setVendors] = useState<Record<string, string>>({});
  const [orders, setOrders] = useState<Record<string, string>>({});
  const [ask, setAsk] = useState<{ title: string; name: string; args: object; key: string } | null>(null);
  const [reason, setReason] = useState('');

  const load = useCallback(async () => {
    setError('');
    const r = await supabase.rpc('rabta_admin_outstanding_charges_dashboard', { p_status: status || null });
    if (r.error) setError(r.error.message); else setData(r.data);
  }, [status]);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    (async () => {
      try {
        const p = await supabase.rpc('rabta_admin_list_people', { p_search: null, p_kind: null });
        const m: Record<string, string> = {};
        ((p.data || []) as any[]).forEach(x => { if (x.user_id) m[String(x.user_id)] = [x.vendor_number, x.business_name || x.full_name].filter(Boolean).join(' · '); });
        setVendors(m);
      } catch { /* names are optional */ }
      try {
        const o = await supabase.rpc('rabta_admin_list_operations', { p_status: null, p_limit: 150 });
        const m: Record<string, string> = {};
        ((o.data || []) as any[]).forEach(x => { if (x.id) m[String(x.id)] = String(x.order_number || ''); });
        setOrders(m);
      } catch { /* numbers are optional */ }
    })();
  }, []);

  function openAsk(title: string, name: string, args: object, key: string) {
    setReason('');
    setAsk({ title, name, args, key });
  }
  async function run() {
    if (!ask || reason.trim().length < 5) return;
    setBusy(ask.key);
    setError('');
    const r = await supabase.rpc(ask.name, { ...ask.args, p_reason: reason.trim() });
    setBusy('');
    if (r.error) { setError(r.error.message); return; }
    const d: any = r.data;
    const amt = Number(d?.collected ?? d?.collected_amount ?? d?.amount ?? 0);
    setMessage(amt > 0 ? 'Collected ' + money(amt) : 'Collection recorded');
    setAsk(null);
    setReason('');
    await load();
  }

  const summary = data?.summary || {};
  const charges: any[] = data?.charges || [];
  const tiles: [string, unknown][] = [
    ['Total charges', summary.total_charges],
    ['Outstanding', summary.outstanding_charges],
    ['Partly paid', summary.partially_paid_charges],
    ['Total charged', money(summary.total_amount)],
    ['Collected', money(summary.total_collected)],
    ['Still owed', money(summary.total_outstanding)],
    ['Affected vendors', summary.affected_vendors],
  ];

  return (
    <div className="aoc">
      <M3Toast kind="error" message={error} onClose={() => setError('')} />
      <M3Toast kind="success" message={message} onClose={() => setMessage('')} />
      <div className="aoc-head">
        <div>
          <h2>Vendor cancellation charges</h2>
          <p className="admin-muted">Outstanding balances and collection history.</p>
        </div>
        <M3Button type="button" className="admin-secondary" onClick={() => void load()} disabled={!!busy}>Refresh</M3Button>
      </div>
      <div className="aoc-tiles">
        {tiles.map(([label, value]) => (
          <div className="aoc-tile" key={label}><small>{label}</small><strong>{String(value ?? '—')}</strong></div>
        ))}
      </div>
      <div className="vendor-chips">
        {FILTERS.map(([v, label]) => (
          <button key={v || 'all'} type="button" className={`vendor-chip${status === v ? ' is-active' : ''}`} onClick={() => setStatus(v)}>{label}</button>
        ))}
      </div>
      {charges.length === 0 ? (
        <p className="vendor-empty">No charges found.</p>
      ) : (
        <div className="m3-record-list">
          {charges.map(c => {
            const remaining = Math.max(0, Number(c.amount) - Number(c.paid_amount));
            const vendor = vendors[c.vendor_user_id] || short(c.vendor_user_id);
            const order = orders[c.order_id] || short(c.order_id);
            return (
              <M3RecordCard
                key={c.id}
                title={<>{order}<span className="m3-muted">{vendor}</span></>}
                subtitle={<span>Charge {money(c.amount)} · {(Number(c.charge_rate) * 100).toFixed(0)}% of {money(c.service_fee)}</span>}
                status={<M3Pill tone={toneOf(c.status)}>{String(c.status).replace(/_/g, ' ')}</M3Pill>}
              >
                <dl className="m3-details">
                  <div><dt>Vendor</dt><dd>{vendor}</dd></div>
                  <div><dt>Order</dt><dd>{order}</dd></div>
                  <div><dt>Service fee</dt><dd>{money(c.service_fee)}</dd></div>
                  <div><dt>Rate</dt><dd>{(Number(c.charge_rate) * 100).toFixed(0)}%</dd></div>
                  <div><dt>Charge</dt><dd>{money(c.amount)}</dd></div>
                  <div><dt>Collected</dt><dd>{money(c.paid_amount)}</dd></div>
                  <div><dt>Still owed</dt><dd>{money(remaining)}</dd></div>
                  <div><dt>Type</dt><dd>{String(c.charge_type || '').replace(/_/g, ' ')}</dd></div>
                  {c.reason ? <div className="m3-details__wide"><dt>Reason</dt><dd>{c.reason}</dd></div> : null}
                  {c.created_at ? <div><dt>Date</dt><dd>{fmtDateTime(c.created_at)}</dd></div> : null}
                </dl>
                {remaining > 0 && c.status !== 'waived' && (
                  <div className="vendor-orderbody__actions">
                    <M3Button type="button" className="admin-button" disabled={!!busy}
                      onClick={() => openAsk('Collect this charge', 'rabta_admin_settle_vendor_outstanding_charge', { p_charge_id: c.id }, c.id)}>Collect this charge</M3Button>
                    <M3Button type="button" className="admin-secondary" disabled={!!busy}
                      onClick={() => openAsk('Collect everything owed by this vendor', 'rabta_admin_collect_vendor_outstanding_charges', { p_vendor_user_id: c.vendor_user_id }, c.vendor_user_id)}>Collect all for this vendor</M3Button>
                  </div>
                )}
              </M3RecordCard>
            );
          })}
        </div>
      )}
      {ask && (
        <div className="m3-dialog-scrim" onClick={() => { if (!busy) setAsk(null); }}>
          <div className="m3-dialog" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
            <h3>{ask.title}</h3>
            <p className="m3-dialog__sub">This is recorded in the audit history.</p>
            <label className="vendor-field">
              <span>Reason</span>
              <textarea rows={3} value={reason} onChange={e => setReason(e.target.value)} placeholder="At least 5 characters" />
            </label>
            <div className="m3-dialog__actions">
              <M3Button type="button" className="vendor-text-button" disabled={!!busy} onClick={() => setAsk(null)}>Cancel</M3Button>
              <M3Button type="button" className="admin-button" disabled={reason.trim().length < 5 || !!busy} onClick={() => void run()}>{busy ? 'Working…' : 'Confirm'}</M3Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
