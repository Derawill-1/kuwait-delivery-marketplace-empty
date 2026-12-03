/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useState } from 'react';
import { supabase } from './lib/supabase';
import { M3Pill } from './components/ui/M3RecordCard';

const kd = (n: unknown) => Number(n ?? 0).toFixed(3);

export default function RiderEarnings() {
  const [o, setO] = useState<any>(null);
  const [rows, setRows] = useState<any[]>([]);
  const [err, setErr] = useState('');
  const [n, setN] = useState(10);

  async function load() {
    const a = await supabase.rpc('rider_earnings_overview');
    if (a.error) setErr(a.error.message); else { setErr(''); setO(a.data); }
    const b = await supabase.rpc('rider_my_earnings', { p_limit: 100 });
    if (!b.error) setRows((b.data ?? []) as any[]);
  }
  useEffect(() => {
    void load();
    const t = window.setInterval(() => void load(), 30000);
    return () => window.clearInterval(t);
  }, []);

  const tiles: [string, unknown][] = [
    ['Today', o?.today], ['This week', o?.week], ['Earned, not yet paid out', o?.unpaid], ['Paid out', o?.paid],
  ];
  return (
    <section className="rearn">
      <h2>Earnings</h2>
      {err && <div className="rider-alert error">{err}</div>}
      <div className="rearn__tiles">
        {tiles.map(([label, v]) => (
          <div className="rearn__tile" key={label}><small>{label}</small><strong>{kd(v)} <span>KWD</span></strong></div>
        ))}
      </div>
      <p className="rider-muted rearn__hint">Each delivery you complete is added here. Earnings become available to withdraw after the payout cycle.</p>
      {rows.length === 0 ? <div className="rider-empty"><p>No earnings yet. Complete a delivery and it will show up here.</p></div> : (
        <div className="rearn__list">
          {rows.slice(0, n).map((r: any) => (
            <div className="rearn__row" key={r.id}>
              <span>
                <strong>{[r.order_number, r.vendor_order_number].filter(Boolean).join(' · ') || (r.vendor_serial ? '#' + String(r.vendor_serial).padStart(6, '0') : 'Delivery')}</strong>
                <small>{[r.vendor_name, new Date(r.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })].filter(Boolean).join(' · ')}</small>
              </span>
              <span className="rearn__amt">
                <em>+{kd(r.amount)} KWD</em>
                <M3Pill tone={r.status === 'unpaid' || r.status === 'batched' ? 'attention' : 'success'}>{r.status === 'unpaid' || r.status === 'batched' ? 'Pending payout' : 'Paid'}</M3Pill>
              </span>
            </div>
          ))}
          {rows.length > n && <button type="button" className="vendor-linkbtn vendor-more" onClick={() => setN(c => c + 10)}>Show more</button>}
        </div>
      )}
    </section>
  );
}
