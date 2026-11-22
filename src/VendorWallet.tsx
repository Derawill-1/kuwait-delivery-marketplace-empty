/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from 'react';
import type { FormEvent } from 'react';
import { M3Button } from './components/ui/M3Components';
import { M3Pill, M3RecordCard } from './components/ui/M3RecordCard';

type Props = {
  balance: number;
  account: Record<string, unknown> | null;
  history: Array<Record<string, unknown>>;
  charges: Array<Record<string, unknown>>;
  payments: Array<Record<string, unknown>>;
  orders: any[];
  amount: string; setAmount: (v: string) => void;
  reference: string; setReference: (v: string) => void;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
};

const kd = (n: unknown) => Number(n ?? 0).toFixed(3);
const when = (v: unknown) => (v ? new Date(String(v)).toLocaleString() : '');
const payTone = (s: string): 'attention' | 'success' | 'danger' => (s === 'confirmed' ? 'success' : s === 'rejected' ? 'danger' : 'attention');
const payText = (s: string) => (s === 'confirmed' ? 'Confirmed' : s === 'rejected' ? 'Rejected' : 'Awaiting verification');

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

export function VendorWallet({ balance, account, history, charges, payments, orders, amount, setAmount, reference, setReference, onSubmit }: Props) {
  const [n, setN] = useState(8);
  const byId = new Map<string, any>(orders.map((o: any) => [String(o.id), o]));
  const refOf = (id: unknown) => {
    const o = id ? byId.get(String(id)) : null;
    if (!o) return '';
    return o.vendor_serial ? '#' + String(o.vendor_serial).padStart(6, '0') : String(o.order_number || '');
  };
  const labelOf = (item: any) => {
    const r = refOf(item.order_id);
    switch (item.transaction_type) {
      case 'wallet_use': return r ? 'Credit used for ' + r : 'Credit used for a delivery request';
      case 'cancellation_charge': return r ? 'Cancellation charge for ' + r : 'Cancellation charge';
      case 'cancellation_credit': return r ? 'Refund for ' + r : 'Cancellation refund';
      case 'payment': return String(item.description ?? 'Payment received');
      default: return String(item.description ?? String(item.transaction_type ?? 'Wallet transaction').replace(/_/g, ' '));
    }
  };
  const owed = charges.reduce((sum: number, c: any) => {
    const a = Number(c.amount ?? 0), p = Number(c.paid_amount ?? 0);
    return sum + Number(c.outstanding_amount ?? Math.max(0, a - p));
  }, 0);
  const rows: [string, string, boolean][] = account ? ([
    ['Account name', String(account.account_label ?? ''), false],
    ['Account holder', String(account.account_holder_name ?? ''), false],
    ['Bank', String(account.bank_name ?? ''), false],
    ['IBAN', String(account.iban ?? ''), true],
    ['WAMD', String(account.wamd_number ?? ''), true],
  ] as [string, string, boolean][]).filter(([, v]) => v && v !== 'undefined' && v !== 'null') : [];
  const instructions = account ? String(account.payment_instructions ?? '') : '';

  return (
    <div className="vendor-section">
      <h2>Wallet</h2>
      <p className="vendor-section-description">Your credit, payments and history in one place.</p>
      <div className="vendor-wallet">
        <section className="vendor-card vendor-wallet__credit">
          <span>Your credit</span>
          <strong>{kd(balance)} KWD</strong>
          <small>Used automatically on your next request.</small>
          {owed > 0 && <p className="vendor-wallet__owed">You owe {kd(owed)} KWD from cancellations. It is taken from your credit or your next request.</p>}
        </section>

        <section className="vendor-card vendor-wallet__pay">
          <h3>Pay RABTA</h3>
          {rows.length === 0 ? <p className="vendor-hint">RABTA payment details are not available yet.</p> : (
            <dl className="vendor-acct">
              {rows.map(([k, v, copy]) => (
                <div key={k}><span><dt>{k}</dt><dd>{v}</dd></span>{copy ? <Copy text={v} /> : null}</div>
              ))}
            </dl>
          )}
          {instructions ? <p className="vendor-hint">{instructions}</p> : null}
          <form className="vendor-wallet__form" onSubmit={onSubmit}>
            <label className="vendor-field">
              <span>Amount (KWD)</span>
              <input type="number" min="0.001" step="0.001" value={amount} onChange={e => setAmount(e.target.value)} required />
            </label>
            <label className="vendor-field">
              <span>Transaction ID</span>
              <input value={reference} onChange={e => setReference(e.target.value)} placeholder="From your bank app after the transfer" required />
            </label>
            <M3Button className="vendor-primary-button" type="submit">Send payment details</M3Button>
          </form>
          <p className="vendor-hint">We will confirm your payment as soon as RABTA verifies the transfer.</p>
        </section>

        <section className="vendor-card vendor-wallet__history">
          <h3>Credit history</h3>
          {history.length === 0 ? <p className="vendor-hint">Nothing here yet.</p> : (
            <div className="vendor-ledger">
              {history.slice(0, n).map((item, i) => {
                const credit = item.direction === 'credit';
                return (
                  <div className="vendor-ledger__row" key={String(item.id ?? i)}>
                    <span>
                      <strong>{labelOf(item)}</strong>
                      <small>{when(item.created_at)}</small>
                    </span>
                    <em className={credit ? 'is-credit' : 'is-debit'}>{credit ? '+' : '−'}{kd(item.amount)} KWD</em>
                  </div>
                );
              })}
              {history.length > n && <button type="button" className="vendor-linkbtn vendor-more" onClick={() => setN(c => c + 8)}>Show more</button>}
            </div>
          )}
        </section>

        <section className="vendor-card vendor-wallet__payments">
          <h3>Payments sent</h3>
          <p className="vendor-hint">Every Transaction ID you have sent, and what RABTA decided.</p>
          {payments.length === 0 ? <p className="vendor-hint">No payments sent yet.</p> : (
            <div className="m3-record-list">
              {payments.map((p: any) => (
                <M3RecordCard compact key={String(p.id)}
                  title={kd(p.amount) + ' KWD'}
                  subtitle={<span>Transaction ID {String(p.payment_reference)}</span>}
                  status={<M3Pill tone={payTone(String(p.status))}>{payText(String(p.status))}</M3Pill>}>
                  <dl className="m3-details">
                    <div><dt>Sent</dt><dd>{when(p.submitted_at)}</dd></div>
                    <div><dt>Decision</dt><dd>{p.reviewed_at ? when(p.reviewed_at) : 'Not yet'}</dd></div>
                    {Number(p.order_count) > 0 ? <div><dt>Covers</dt><dd>{Number(p.order_count)} {Number(p.order_count) === 1 ? 'delivery' : 'deliveries'}</dd></div> : null}
                    {p.review_note ? <div className="m3-details__wide"><dt>Note from RABTA</dt><dd>{String(p.review_note)}</dd></div> : null}
                    {String(p.status) === 'rejected' ? <div className="m3-details__wide"><dt>What to do</dt><dd>Your requests went back to Unpaid. Open Orders and tap Pay now to send the details again.</dd></div> : null}
                  </dl>
                </M3RecordCard>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="vendor-card">
        <h3>Cancellation charges</h3>
        <p className="vendor-hint">Charged when you cancel a delivery after the free-cancellation stage. Any unpaid amount stays outstanding until it is settled.</p>
        {charges.length === 0 ? <p className="vendor-hint">No cancellation charges.</p> : (
          <div className="m3-record-list">
            {charges.map((c: any, i) => {
              const a = Number(c.amount ?? 0), p = Number(c.paid_amount ?? 0);
              const out = Number(c.outstanding_amount ?? Math.max(0, a - p));
              return (
                <M3RecordCard compact key={String(c.id ?? i)}
                  title={`Order ${String(c.order_number ?? '—')}`}
                  subtitle={<span>Charge {kd(a)} KWD</span>}
                  status={<M3Pill tone={out > 0 ? 'attention' : 'success'}>{out > 0 ? 'Outstanding' : 'Settled'}</M3Pill>}>
                  <dl className="m3-details">
                    <div><dt>Service fee</dt><dd>{kd(c.service_fee)} KWD</dd></div>
                    <div><dt>Charge rate</dt><dd>{(Number(c.charge_rate ?? 0) * 100).toFixed(0)}%</dd></div>
                    <div><dt>Charge</dt><dd>{kd(a)} KWD</dd></div>
                    <div><dt>Paid</dt><dd>{kd(p)} KWD</dd></div>
                    <div><dt>Still to pay</dt><dd>{kd(out)} KWD</dd></div>
                    <div><dt>Date</dt><dd>{when(c.created_at)}</dd></div>
                    {c.reason ? <div className="m3-details__wide"><dt>Reason</dt><dd>{String(c.reason)}</dd></div> : null}
                  </dl>
                </M3RecordCard>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
