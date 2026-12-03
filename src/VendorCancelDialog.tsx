/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useRef, useState } from 'react';
import { M3Button } from './components/ui/M3Components';

type Props = { order: any; busy: boolean; onClose: () => void; onConfirm: (reason: string) => void };

const QUICK = ['Customer cancelled', 'Customer not available', 'Item unavailable', 'Wrong order', 'Address problem', 'Other'];

export function VendorCancelDialog({ order, busy, onClose, onConfirm }: Props) {
  const [pick, setPick] = useState('');
  const [note, setNote] = useState('');
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [busy]);
  const assigned = String(order.status).toLowerCase() === 'assigned';
  const reason = pick === 'Other' || !pick ? note.trim() : [pick, note.trim()].filter(Boolean).join(' — ');
  const ok = reason.length >= 5;
  const label = order.vendor_order_number || (order.vendor_serial ? '#' + String(order.vendor_serial).padStart(6, '0') : order.order_number);
  return (
    <div className="m3-dialog-scrim" onClick={() => { if (!busy) onClose(); }}>
      <div className="m3-dialog" role="dialog" aria-modal="true" aria-labelledby="cancel-title" onClick={e => e.stopPropagation()}>
        <h3 id="cancel-title">Cancel this order?</h3>
        <p className="m3-dialog__sub">{label} · {order.order_number} · {order.customer_name}</p>
        <p className={`m3-dialog__note${assigned ? ' is-warn' : ''}`}>
          {assigned
            ? 'A rider has already accepted this order. Depending on how far the rider has come, a cancellation charge may apply.'
            : 'No rider has accepted it yet, so there is no charge.'}
        </p>
        {Number(order.credit_applied) > 0 && <p className="m3-dialog__note">You paid {Number(order.credit_applied).toFixed(3)} KWD for this request. It goes back to your credit{assigned ? ', minus any cancellation charge' : ''}.</p>}
        <div className="vendor-field">
          <span>Why are you cancelling?</span>
          <div className="vendor-chips">
            {QUICK.map(q => (
              <button key={q} type="button" className={`vendor-chip${pick === q ? ' is-active' : ''}`} onClick={() => { setPick(pick === q ? '' : q); if (q === 'Other') ref.current?.focus(); }}>{q}</button>
            ))}
          </div>
        </div>
        <label className="vendor-field">
          <span>Add a note (optional)</span>
          <textarea ref={ref} rows={2} value={note} onChange={e => setNote(e.target.value)} placeholder="Anything RABTA should know" />
        </label>
        <div className="m3-dialog__actions">
          <M3Button type="button" className="vendor-text-button" disabled={busy} onClick={onClose}>Keep order</M3Button>
          <M3Button type="button" className="vendor-danger-btn" disabled={!ok || busy} onClick={() => onConfirm(reason)}>{busy ? 'Cancelling…' : 'Cancel order'}</M3Button>
        </div>
      </div>
    </div>
  );
}
