/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useState } from 'react';
import { supabase } from './lib/supabase';
import { M3Button } from './components/ui/M3Components';

export type Pos = [number, number] | null;
type StopOut = { result: string; note: string };
type Req =
  | { kind: 'confirm'; message: string; yes?: string; no?: string; resolve: (v: boolean) => void }
  | { kind: 'reason'; title: string; reasons: string[]; resolve: (v: string | null) => void }
  | { kind: 'stop'; title: string; orderId: string; resolve: (v: StopOut | null) => void };

const RETURN_REASONS = ['Customer unreachable', 'Unsafe location', 'Customer wants a new address', 'Wrong order picked up', 'Other'];

export function RiderContact({ orderId, position }: { orderId: string; position: Pos }) {
  const [c, setC] = useState<{ name: string; mobile: string } | null>(null);
  useEffect(() => {
    let alive = true;
    supabase.rpc('rider_order_contact', { p_order_id: orderId }).then(r => {
      if (alive && !r.error && r.data) setC(r.data as any);
    });
    return () => { alive = false; };
  }, [orderId]);
  if (!c?.mobile) return null;
  const digits = c.mobile.replace(/\D/g, '');
  const wa = digits.startsWith('965') ? digits : '965' + digits;
  const log = (channel: string) => {
    void supabase.rpc('rider_log_contact', { p_order_id: orderId, p_channel: channel, p_lat: position?.[0] ?? null, p_lng: position?.[1] ?? null });
  };
  return (
    <span className="rider-contact">
      <a className="m3-link" href={`tel:${c.mobile}`} onClick={() => log('call')}>Call</a>
      <a className="m3-link" href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer" onClick={() => log('whatsapp')}>WhatsApp</a>
    </span>
  );
}

function ConfirmDialog({ message, yes, no, onDone }: { message: string; yes?: string; no?: string; onDone: (v: boolean) => void }) {
  const lines = message.replace(/\\n/g, '\n').split('\n').map(l => l.trim()).filter(Boolean);
  const [first, ...rest] = lines;
  return (
    <div className="m3-dialog-scrim">
      <div className="m3-dialog" role="dialog" aria-modal="true">
        <h3>{first}</h3>
        <div className="rider-rules">{rest.map((l, i) => <p key={i}>{l}</p>)}</div>
        <div className="m3-dialog__actions">
          <M3Button type="button" className="rider-outline" onClick={() => onDone(false)}>{no ?? 'Cancel'}</M3Button>
          <M3Button type="button" className="rider-primary" onClick={() => onDone(true)}>{yes ?? 'Yes, I will deliver now'}</M3Button>
        </div>
      </div>
    </div>
  );
}

function ReasonDialog({ title, reasons, onDone }: { title: string; reasons: string[]; onDone: (v: string | null) => void }) {
  const [pick, setPick] = useState('');
  const [text, setText] = useState('');
  const other = pick === 'Other';
  const ok = !!pick && (!other || text.trim().length >= 5);
  return (
    <div className="m3-dialog-scrim" onClick={() => onDone(null)}>
      <div className="m3-dialog" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
        <h3>{title}</h3>
        <div className="vendor-chips">
          {reasons.map(r => (
            <button key={r} type="button" className={`vendor-chip${pick === r ? ' is-active' : ''}`} onClick={() => setPick(r)}>{r}</button>
          ))}
        </div>
        {other && (
          <label className="vendor-field">
            <span>Explain (at least 5 characters)</span>
            <textarea rows={3} value={text} onChange={e => setText(e.target.value)} />
          </label>
        )}
        <div className="m3-dialog__actions">
          <M3Button type="button" className="rider-outline" onClick={() => onDone(null)}>Cancel</M3Button>
          <M3Button type="button" className="rider-primary" disabled={!ok} onClick={() => onDone(other ? 'Other: ' + text.trim() : pick)}>Continue</M3Button>
        </div>
      </div>
    </div>
  );
}

function Check({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return <li className={ok ? 'is-ok' : ''}><span aria-hidden="true">{ok ? '✓' : '○'}</span>{children}</li>;
}

function StopDialog({ title, orderId, position, onDone }: { title: string; orderId: string; position: Pos; onDone: (v: StopOut | null) => void }) {
  const [result, setResult] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [elig, setElig] = useState<any>(null);
  const needsCheck = result === 'failed' || result === 'returned';
  const lat = position?.[0] ?? null;
  const lng = position?.[1] ?? null;

  useEffect(() => {
    if (!needsCheck || lat == null || lng == null) return;
    let alive = true;
    const load = () => supabase.rpc('rider_return_eligibility', { p_order_id: orderId, p_lat: lat, p_lng: lng })
      .then(r => { if (alive && !r.error) setElig(r.data); });
    void load();
    const t = window.setInterval(load, 15000);
    return () => { alive = false; window.clearInterval(t); };
  }, [needsCheck, lat, lng, orderId]);

  const unreachable = reason === 'Customer unreachable';
  const ready = elig ? (unreachable ? elig.ready_for_unreachable : elig.ready_for_other_reasons) : false;
  const noteOk = reason !== 'Other' || note.trim().length >= 5;
  const ok = result === 'delivered' || (needsCheck && !!reason && noteOk && ready);
  const finalNote = result === 'delivered' ? note.trim() : [reason, note.trim()].filter(Boolean).join(' — ');

  return (
    <div className="m3-dialog-scrim" onClick={() => onDone(null)}>
      <div className="m3-dialog" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
        <h3>{title}</h3>
        <div className="vendor-chips">
          {[['delivered', 'Delivered'], ['failed', 'Failed'], ['returned', 'Returned']].map(([v, l]) => (
            <button key={v} type="button" className={`vendor-chip${result === v ? ' is-active' : ''}`} onClick={() => setResult(v)}>{l}</button>
          ))}
        </div>
        {result === 'failed' && <p className="m3-dialog__sub">You tried but could not hand it over.</p>}
        {result === 'returned' && <p className="m3-dialog__sub">You are bringing it back to the vendor.</p>}
        {needsCheck && (
          <>
            <div className="vendor-field">
              <span>Why?</span>
              <div className="vendor-chips">
                {RETURN_REASONS.map(r => (
                  <button key={r} type="button" className={`vendor-chip${reason === r ? ' is-active' : ''}`} onClick={() => setReason(r)}>{r}</button>
                ))}
              </div>
            </div>
            {reason === 'Customer wants a new address' && <p className="m3-dialog__note is-warn">Contact RABTA support before you return this order.</p>}
            {reason && (
              <div className="m3-dialog__note">
                {lat == null ? <p style={{ margin: 0 }}>Location is off. Allow location to return an order.</p> : (
                  <ul className="rider-check">
                    {unreachable && <Check ok={!!elig?.called}>You called the customer</Check>}
                    {unreachable && <Check ok={!!elig?.messaged}>You messaged the customer on WhatsApp</Check>}
                    {unreachable && <Check ok={!!elig && elig.called && elig.messaged && Number(elig.wait_minutes_left) <= 0}>
                      Waited {elig ? Number(elig.wait_minutes_needed) : 10} minutes{elig && elig.called && elig.messaged && Number(elig.wait_minutes_left) > 0 ? ' (' + Math.ceil(Number(elig.wait_minutes_left)) + ' min left)' : ''}
                    </Check>}
                    <Check ok={!!elig?.within_range}>
                      You are at the customer's location{elig && elig.distance_m != null ? ' (' + Number(elig.distance_m) + ' m away, need ' + Number(elig.range_m) + ' m or less)' : ''}
                    </Check>
                  </ul>
                )}
                <RiderContact orderId={orderId} position={position} />
              </div>
            )}
          </>
        )}
        {result && (
          <label className="vendor-field">
            <span>{result === 'delivered' ? 'Note (optional)' : reason === 'Other' ? 'Explain (at least 5 characters)' : 'Note (optional)'}</span>
            <textarea rows={2} value={note} onChange={e => setNote(e.target.value)} />
          </label>
        )}
        <div className="m3-dialog__actions">
          <M3Button type="button" className="rider-outline" onClick={() => onDone(null)}>Cancel</M3Button>
          <M3Button type="button" className="rider-primary" disabled={!ok} onClick={() => onDone({ result, note: finalNote })}>
            {result === 'delivered' ? 'Mark as delivered' : result ? 'Confirm' : 'Choose a result'}
          </M3Button>
        </div>
      </div>
    </div>
  );
}

export function useRiderDialogs(position: Pos) {
  const [req, setReq] = useState<Req | null>(null);
  const confirm = useCallback((message: string, yes?: string, no?: string) => new Promise<boolean>(res => setReq({ kind: 'confirm', message, yes, no, resolve: res })), []);
  const reason = useCallback((title: string, reasons: string[]) => new Promise<string | null>(res => setReq({ kind: 'reason', title, reasons, resolve: res })), []);
  const stopResult = useCallback((title: string, orderId: string) => new Promise<StopOut | null>(res => setReq({ kind: 'stop', title, orderId, resolve: res })), []);
  let node: React.ReactNode = null;
  if (req) {
    const done = (v: any) => { (req.resolve as (x: unknown) => void)(v); setReq(null); };
    if (req.kind === 'confirm') node = <ConfirmDialog message={req.message} yes={req.yes} no={req.no} onDone={done} />;
    else if (req.kind === 'reason') node = <ReasonDialog title={req.title} reasons={req.reasons} onDone={done} />;
    else node = <StopDialog title={req.title} orderId={req.orderId} position={position} onDone={done} />;
  }
  return { confirm, reason, stopResult, node };
}
