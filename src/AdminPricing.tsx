/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useMemo, useState } from 'react';
import { supabase } from './lib/supabase';
import { M3Button } from './components/ui/M3Components';
import { M3RecordCard } from './components/ui/M3RecordCard';
import { M3Toast } from './components/ui/M3Toast';
import { fmtDateTime } from './formatDate'

type Row = {
  key: string; label: string; group_name: string; unit: string; value: number;
  min_value: number | null; max_value: number | null; description: string | null; updated_at: string;
};

const WINDOWS: [string, string, string][] = [
  ['08:00', 'slot_factor_08_11', '08:00 – 11:00'],
  ['11:00', 'slot_factor_11_14', '11:00 – 14:00'],
  ['14:00', 'slot_factor_14_17', '14:00 – 17:00'],
  ['17:00', 'slot_factor_17_20', '17:00 – 20:00'],
  ['21:00', 'slot_factor_21_00', '21:00 – 00:00'],
];

const round3 = (n: number) => Math.round(n * 1000) / 1000;
const isShare = (r: Row) => r.unit === 'share';
const toDisplay = (r: Row, v: number) => (isShare(r) ? Math.round(v * 10000) / 100 : v);
const fromDisplay = (r: Row, v: number) => (isShare(r) ? v / 100 : v);
const unitText = (r: Row) => (r.unit === 'share' ? '%' : r.unit === 'x' ? '×' : r.unit);
const rangeText = (r: Row) => {
  if (r.unit === 'switch' || (r.min_value == null && r.max_value == null)) return '';
  const lo = r.min_value == null ? '' : toDisplay(r, Number(r.min_value));
  const hi = r.max_value == null ? '' : toDisplay(r, Number(r.max_value));
  return `Allowed: ${lo} to ${hi} ${unitText(r)}`;
};

function priceLeg(first: boolean, km: number, min: number, type: string, factor: number, P: Record<string, number>) {
  const raw = (first ? P.base_first_stop : P.base_extra_stop) + P.per_km * km + P.per_minute * min;
  let rider = Math.max(first ? P.min_rider_first : P.min_rider_extra, raw * factor);
  let fee = first ? Math.max(P.fee_min_first, P.fee_pct_first * rider) : Math.max(P.fee_min_extra, P.fee_pct_extra * rider);
  if (first && type === 'instant') rider += P.instant_bonus;
  if (first && type === 'scheduled') fee = Math.max(fee - P.scheduled_fee_discount, P.fee_min_extra);
  return { rider: round3(rider), fee: round3(fee) };
}

function computeQuote(P: Record<string, number>, c: Record<string, string>) {
  if (P.per_km === undefined) return null;
  const km = Math.max(0, Number(c.km) || 0);
  const min = Math.max(0, Number(c.min) || 0);
  const stops = Math.min(7, Math.max(1, Math.round(Number(c.stops) || 1)));
  const slotKey = WINDOWS.find(w => w[0] === c.window)?.[1] || '';
  const slot = slotKey && P[slotKey] ? P[slotKey] : 1;
  const traffic = Math.max(1, Number(c.traffic) || 1);
  const cap = P.traffic_factor_cap || 1.6;
  const factor = Math.min(c.type === 'instant' ? Math.max(slot, traffic) : slot, cap);
  const legs: { rider: number; fee: number }[] = [];
  for (let i = 0; i < stops; i++) {
    const first = i === 0;
    legs.push(priceLeg(first, first ? km : Math.max(0, Number(c.xkm) || 0), first ? min : Math.max(0, Number(c.xmin) || 0), c.type, factor, P));
  }
  const rider = round3(legs.reduce((a, l) => a + l.rider, 0));
  const fee = round3(legs.reduce((a, l) => a + l.fee, 0));
  return { legs, rider, fee, total: round3(rider + fee), factor };
}

type PricingProps = { canEdit?: boolean; canView?: boolean; canManage?: boolean; language?: string };

export default function AdminPricing(props: PricingProps) {
  const canEdit = props.canEdit ?? props.canManage ?? false;
  const [rows, setRows] = useState<Row[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [history, setHistory] = useState<any[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [ask, setAsk] = useState(false);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [showHist, setShowHist] = useState(10);
  const [calc, setCalc] = useState<Record<string, string>>({ km: '5', min: '12', type: 'same_day', window: '11:00', traffic: '1', stops: '1', xkm: '2', xmin: '6' });

  async function load() {
    const r = await supabase.rpc('rabta_admin_list_pricing');
    if (r.error) { setError(r.error.message); return; }
    setRows((r.data || []) as Row[]);
    const h = await supabase.rpc('rabta_admin_pricing_history', { p_limit: 100 });
    if (!h.error) setHistory((h.data || []) as any[]);
    try {
      const s = await supabase.rpc('rabta_admin_list_staff');
      const m: Record<string, string> = {};
      ((s.data || []) as any[]).forEach(x => { if (x.user_id) m[String(x.user_id)] = String(x.full_name || x.role_key || ''); });
      setNames(m);
    } catch { /* names are optional */ }
  }
  useEffect(() => { void load(); }, []);

  const dirty = useMemo(
    () => rows.filter(r => drafts[r.key] !== undefined && drafts[r.key] !== '' && Number(drafts[r.key]) !== toDisplay(r, Number(r.value))),
    [rows, drafts]);

  const P = useMemo(() => {
    const m: Record<string, number> = {};
    rows.forEach(r => {
      const d = drafts[r.key];
      m[r.key] = d !== undefined && d !== '' && Number.isFinite(Number(d)) ? fromDisplay(r, Number(d)) : Number(r.value);
    });
    return m;
  }, [rows, drafts]);

  const quote = useMemo(() => computeQuote(P, calc), [P, calc]);
  const groups: string[] = [];
  rows.forEach(r => { if (!groups.includes(r.group_name)) groups.push(r.group_name); });

  function startSave() {
    const bad: string[] = [];
    dirty.forEach(r => {
      const v = Number(drafts[r.key]);
      const real = fromDisplay(r, v);
      if (!Number.isFinite(v) || (r.min_value != null && real < Number(r.min_value) - 1e-9) || (r.max_value != null && real > Number(r.max_value) + 1e-9)) bad.push(r.label);
    });
    if (bad.length) { setError('Check these values: ' + bad.join(', ')); return; }
    setReason('');
    setAsk(true);
  }
  async function confirmSave() {
    if (reason.trim().length < 5) return;
    setSaving(true);
    const ok: string[] = [];
    const failed: string[] = [];
    for (const r of dirty) {
      const real = Math.round(fromDisplay(r, Number(drafts[r.key])) * 1e6) / 1e6;
      const res = await supabase.rpc('rabta_admin_set_pricing_param', { p_key: r.key, p_value: real, p_reason: reason.trim() });
      if (res.error) failed.push(r.label + ' (' + res.error.message + ')'); else ok.push(r.key);
    }
    setSaving(false);
    setAsk(false);
    setDrafts(d => { const n = { ...d }; ok.forEach(k => delete n[k]); return n; });
    if (failed.length) setError('Not saved: ' + failed.join('; '));
    if (ok.length) setMessage(ok.length + (ok.length > 1 ? ' settings saved' : ' setting saved'));
    await load();
  }

  function downloadCsv() {
    const lines = ['key,label,group,unit,value', ...rows.map(r => [r.key, r.label, r.group_name, r.unit, r.value].map(x => '"' + String(x ?? '').replace(/"/g, '""') + '"').join(','))];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'rabta-pricing.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const setC = (k: string, v: string) => setCalc(c => ({ ...c, [k]: v }));

  return (
    <div className="ap">
      <M3Toast kind="error" message={error} onClose={() => setError('')} />
      <M3Toast kind="success" message={message} onClose={() => setMessage('')} />
      <div className="ap-head">
        <div>
          <h2>Pricing and rules</h2>
          <p className="admin-muted">Every price, commission and refund rule. Changes apply to new requests only; an order keeps the price it was given.</p>
        </div>
        <M3Button type="button" className="admin-secondary" onClick={downloadCsv}>Download CSV</M3Button>
      </div>

      <section className="ap-card">
        <h3>Try a price</h3>
        <p className="admin-muted">Uses the values below, including changes you have not saved yet.</p>
        <div className="ap-calc">
          <label className="ap-field"><span>Distance (km)</span><input type="number" min="0" step="0.1" value={calc.km} onChange={e => setC('km', e.target.value)} /></label>
          <label className="ap-field"><span>Time (minutes)</span><input type="number" min="0" step="1" value={calc.min} onChange={e => setC('min', e.target.value)} /></label>
          <label className="ap-field"><span>Delivery type</span>
            <select value={calc.type} onChange={e => setC('type', e.target.value)}>
              <option value="instant">Now</option><option value="same_day">Today</option><option value="scheduled">Later</option>
            </select></label>
          <label className="ap-field"><span>Time of day</span>
            <select value={calc.window} onChange={e => setC('window', e.target.value)}>
              {WINDOWS.map(w => <option key={w[0]} value={w[0]}>{w[2]}</option>)}
            </select></label>
          {calc.type === 'instant' && (
            <label className="ap-field"><span>Live traffic multiplier</span><input type="number" min="1" step="0.1" value={calc.traffic} onChange={e => setC('traffic', e.target.value)} /></label>
          )}
          <label className="ap-field"><span>Number of deliveries</span><input type="number" min="1" max="7" step="1" value={calc.stops} onChange={e => setC('stops', e.target.value)} /></label>
          {Number(calc.stops) > 1 && (<>
            <label className="ap-field"><span>Each extra stop (km)</span><input type="number" min="0" step="0.1" value={calc.xkm} onChange={e => setC('xkm', e.target.value)} /></label>
            <label className="ap-field"><span>Each extra stop (minutes)</span><input type="number" min="0" step="1" value={calc.xmin} onChange={e => setC('xmin', e.target.value)} /></label>
          </>)}
        </div>
        {quote && (
          <div className="ap-result">
            <div><small>Vendor pays</small><strong>{quote.total.toFixed(3)} KWD</strong></div>
            <div><small>Rider receives</small><span>{quote.rider.toFixed(3)} KWD</span></div>
            <div><small>RABTA commission</small><span>{quote.fee.toFixed(3)} KWD</span></div>
            <div><small>Busy-time multiplier</small><span>× {quote.factor.toFixed(2)}</span></div>
          </div>
        )}
      </section>

      {groups.map(g => (
        <section className="ap-card" key={g}>
          <h3>{g}</h3>
          {rows.filter(r => r.group_name === g).map(r => {
            const shown = drafts[r.key] ?? String(toDisplay(r, Number(r.value)));
            const isDirty = dirty.some(d => d.key === r.key);
            return (
              <div className={`ap-row${isDirty ? ' is-dirty' : ''}`} key={r.key}>
                <div className="ap-row__label">
                  <strong>{r.label}</strong>
                  {r.description ? <small>{r.description}</small> : null}
                  {rangeText(r) ? <small>{rangeText(r)}</small> : null}
                </div>
                {r.unit === 'switch' ? (
                  <label className="ap-switch">
                    <input type="checkbox" checked={Number(shown) >= 1} disabled={!canEdit}
                      onChange={e => setDrafts(d => ({ ...d, [r.key]: e.target.checked ? '1' : '0' }))} />
                    <span />
                  </label>
                ) : (
                  <div className="ap-input">
                    <input type="number" inputMode="decimal" step="any" value={shown} disabled={!canEdit}
                      onChange={e => setDrafts(d => ({ ...d, [r.key]: e.target.value }))} />
                    <span>{unitText(r)}</span>
                  </div>
                )}
              </div>
            );
          })}
        </section>
      ))}

      <section className="ap-card">
        <h3>Change history</h3>
        {history.length === 0 ? <p className="admin-muted">No changes yet.</p> : (
          <div className="m3-record-list">
            {history.slice(0, showHist).map((h, i) => (
              <M3RecordCard compact key={i} title={h.label}
                subtitle={<span>{Number(h.old_value)} → {Number(h.new_value)}</span>}
                status={<small>{new Date(h.changed_at).toLocaleDateString(props.language === 'ar' ? 'ar-KW-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short' })}</small>}>
                <dl className="m3-details">
                  <div><dt>When</dt><dd>{fmtDateTime(h.changed_at)}</dd></div>
                  <div><dt>Changed by</dt><dd>{names[h.changed_by] || 'Direct database change'}</dd></div>
                  <div className="m3-details__wide"><dt>Reason</dt><dd>{h.reason}</dd></div>
                </dl>
              </M3RecordCard>
            ))}
            {history.length > showHist && <button type="button" className="vendor-linkbtn vendor-more" onClick={() => setShowHist(n => n + 10)}>Show more</button>}
          </div>
        )}
      </section>

      {canEdit && dirty.length > 0 && (
        <div className="ap-savebar">
          <span>{dirty.length} unsaved {dirty.length === 1 ? 'change' : 'changes'}</span>
          <div>
            <M3Button type="button" className="vendor-text-button" onClick={() => setDrafts({})}>Discard</M3Button>
            <M3Button type="button" className="admin-button" onClick={startSave}>Save changes</M3Button>
          </div>
        </div>
      )}

      {ask && (
        <div className="m3-dialog-scrim" onClick={() => { if (!saving) setAsk(false); }}>
          <div className="m3-dialog" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
            <h3>Save {dirty.length} {dirty.length === 1 ? 'change' : 'changes'}?</h3>
            <ul className="ap-changes">
              {dirty.map(r => <li key={r.key}>{r.label}: {toDisplay(r, Number(r.value))} → {drafts[r.key]} {unitText(r)}</li>)}
            </ul>
            <label className="vendor-field">
              <span>Why are you changing this?</span>
              <textarea rows={3} value={reason} onChange={e => setReason(e.target.value)} placeholder="At least 5 characters" />
            </label>
            <div className="m3-dialog__actions">
              <M3Button type="button" className="vendor-text-button" disabled={saving} onClick={() => setAsk(false)}>Cancel</M3Button>
              <M3Button type="button" className="admin-button" disabled={reason.trim().length < 5 || saving} onClick={() => void confirmSave()}>{saving ? 'Saving…' : 'Save'}</M3Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
