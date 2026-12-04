/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from 'react';
import { M3Button } from './components/ui/M3Components';

type Props = {
  amount: number;
  orderIds: string[];
  account: Record<string, unknown> | null;
  busy: boolean;
  onSend: (amount: number, reference: string) => void;
  onLater: () => void;
  title?: string;
  sendLabel?: string;
  laterLabel?: string;
};

const kd = (n: number) => n.toFixed(3);

function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(text); } catch {
      const t = document.createElement('textarea');
      t.value = text; document.body.appendChild(t); t.select();
      try { document.execCommand('copy'); } catch { /* ignore */ }
      document.body.removeChild(t);
    }
    setDone(true);
    window.setTimeout(() => setDone(false), 1600);
  }
  return <button type="button" className="vendor-linkbtn vendor-copy" onClick={copy}>{done ? 'Copied' : 'Copy'}</button>;
}

export function VendorPayDialog({ amount, orderIds, account, busy, onSend, onLater, title = 'Pay for your request', sendLabel = 'Send payment details', laterLabel = 'Pay later' }: Props) {
  const [reference, setReference] = useState('');
  const rows: [string, string, boolean][] = account ? ([
    ['Account holder', String(account.account_holder_name ?? ''), false],
    ['Bank', String(account.bank_name ?? ''), false],
    ['IBAN', String(account.iban ?? ''), true],
    ['WAMD', String(account.wamd_number ?? ''), true],
  ] as [string, string, boolean][]).filter(([, v]) => v && v !== 'undefined' && v !== 'null') : [];
  const note = account ? String(account.payment_instructions ?? '') : '';
  const ok = reference.trim().length >= 3 && amount > 0;
  return (
    <div className="m3-dialog-scrim">
      <div className="m3-dialog" role="dialog" aria-modal="true" aria-labelledby="pay-title">
        <h3 id="pay-title">{title}</h3>
        <div className="vendor-pay__amount">
          <span>Amount to pay</span>
          <strong>{kd(amount)} KWD</strong>
          <small>{orderIds.length > 1 ? 'For ' + orderIds.length + ' deliveries' : 'For this delivery'}, after your credit.</small>
        </div>
        {rows.length > 0 && (
          <dl className="vendor-acct">
            {rows.map(([k, v, c]) => (
              <div key={k}><span><dt>{k}</dt><dd>{v}</dd></span>{c ? <Copy text={v} /> : null}</div>
            ))}
          </dl>
        )}
        {rows.length === 0 && <p className="vendor-hint">RABTA's payment details are not available yet. Please contact RABTA support before you pay.</p>}
        {note ? <p className="vendor-hint">{note}</p> : null}
        <label className="vendor-field">
          <span>Transaction ID</span>
          <input value={reference} onChange={e => setReference(e.target.value)} placeholder="From your bank app after the transfer" />
        </label>
        <div className="m3-dialog__actions">
          <M3Button type="button" className="vendor-text-button" disabled={busy} onClick={onLater}>{laterLabel}</M3Button>
          <M3Button type="button" className="vendor-primary-button" disabled={!ok || busy} onClick={() => onSend(amount, reference.trim())}>{busy ? 'Sending…' : sendLabel}</M3Button>
        </div>
      </div>
    </div>
  );
}
