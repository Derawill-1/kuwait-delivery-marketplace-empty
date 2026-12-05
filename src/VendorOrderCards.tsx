/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from 'react';
import { M3Pill, M3RecordCard, statusTone } from './components/ui/M3RecordCard';
import { VendorReceipt } from './VendorReceipt';
import { BULK_LABEL, BULK_TONE, bulkAggregate, canCancelOrder, canPayOrder, normStatus } from './orderStatus';
import { fmtDateTime } from './formatDate'

type Props = {
  groups: any[];
  getSchedule: (o: any) => { label: string; details?: string };
  onCancel: (order: any) => void;
  onPay?: (order: any) => void;
  busyIds?: string[];
};

const wa = (mobile: string) => { const d = String(mobile || '').replace(/\D/g, ''); return d.startsWith('965') ? d : `965${d}`; };
const mapUrl = (addr: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addr || '')}`;
const clean = (s: string) => String(s || '').replace(/_/g, ' ');
const serial = (o: any) => o.vendor_order_number || (o.vendor_serial ? '#' + String(o.vendor_serial).padStart(6, '0') : o.order_number);
const singleTitle = (o: any) => ((o.vendor_order_number || o.vendor_serial) ? <>{serial(o)}<span className="m3-muted">{o.order_number}</span></> : o.order_number);
const payTone = (s: string): 'success' | 'attention' | 'neutral' => (s === 'paid' ? 'success' : s === 'awaiting_verification' ? 'attention' : 'neutral');
const payText = (s: string) => (s === 'paid' ? 'Paid' : s === 'refunded' ? 'Refunded' : s === 'awaiting_verification' ? 'Awaiting verification' : 'Unpaid');
const typeTone = (o: any) => (o.schedule_type === 'instant' ? 'attention' : 'neutral');

function OrderBody({ order, schedule, showRef, onCancel, onPay, busy }: {
  order: any; schedule: { label: string; details?: string }; showRef?: boolean; onCancel: (order: any) => void; onPay?: (order: any) => void; busy?: boolean;
}) {
  const canCancel = canCancelOrder(order);
  return (
    <div className="vendor-orderbody">
      <dl className="m3-details">
        {showRef ? <div><dt>RABTA number</dt><dd>{order.order_number}</dd></div> : null}
        <div><dt>Delivery</dt><dd>{schedule.label}{schedule.details ? <small>{schedule.details}</small> : null}</dd></div>
        <div><dt>Customer</dt><dd>{order.customer_name}</dd></div>
        <div><dt>Mobile number</dt><dd>{order.customer_mobile}</dd></div>
        {order.rabta_service_fee ? <div><dt>Delivery price</dt><dd>{Number(order.rabta_service_fee).toFixed(3)} KWD</dd></div> : null}
        <div className="m3-details__wide"><dt>Delivery address</dt><dd>{order.delivery_address}</dd></div>
        <div><dt>Payment</dt><dd>{payText(order.payment_status)}</dd></div>
        <div><dt>Placed</dt><dd>{fmtDateTime(order.created_at)}</dd></div>
      </dl>
      {order.payment_status === 'paid' && order.rabta_service_fee ? <VendorReceipt order={order} /> : null}
      <div className="vendor-orderbody__actions">
        <a className="m3-link" href={`tel:${order.customer_mobile}`}>Call</a>
        <a className="m3-link" href={`https://wa.me/${wa(order.customer_mobile)}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>
        <a className="m3-link" href={mapUrl(order.delivery_address)} target="_blank" rel="noopener noreferrer">Open location</a>
        {onPay && canPayOrder(order) && <button type="button" className="vendor-primary-btn" disabled={busy} onClick={() => onPay(order)}>{busy ? 'Applying…' : 'Pay now'}</button>}
        {canCancel && <button type="button" className="vendor-danger-btn" disabled={busy} onClick={() => onCancel(order)}>Cancel order</button>}
      </div>
    </div>
  );
}

export function VendorOrderList({ groups, getSchedule, onCancel, onPay, busyIds = [] }: Props) {
  const [count, setCount] = useState(20);
  if (!groups.length) return <p className="vendor-empty">Nothing here yet.</p>;
  return (
    <div className="m3-record-list">
      {groups.slice(0, count).map((group: any) => {
        if (group.batchId && group.orders.length > 1) {
          const first = getSchedule(group.orders[0]);
          const agg = bulkAggregate(group.orders);
          return (
            <M3RecordCard
              key={group.batchId}
              title={<>Bulk order{(group.batchNumber || group.orders[0]?.order_number) ? <span className="m3-muted">{group.batchNumber || group.orders[0]?.order_number}</span> : null}</>}
              subtitle={<><M3Pill tone={typeTone(group.orders[0])}>{first.label}</M3Pill><span>{group.orders.length} deliveries</span></>}
              status={<M3Pill tone={BULK_TONE[agg]}>{BULK_LABEL[agg]}</M3Pill>}
            >
              <div className="m3-record-list m3-record-list--nested">
                {group.orders.map((o: any) => (
                  <M3RecordCard
                    key={o.id}
                    compact
                    title={singleTitle(o)}
                    subtitle={<span>{o.customer_name}</span>}
                    status={<M3Pill tone={statusTone(normStatus(o.status))}>{clean(normStatus(o.status))}</M3Pill>}
                  >
                    <OrderBody order={o} schedule={getSchedule(o)} onCancel={onCancel} onPay={onPay} busy={busyIds.includes(o.id)} />
                  </M3RecordCard>
                ))}
              </div>
            </M3RecordCard>
          );
        }
        const o = group.orders[0];
        const sch = getSchedule(o);
        return (
          <M3RecordCard
            key={o.id}
            title={singleTitle(o)}
            subtitle={<><M3Pill tone={typeTone(o)}>{sch.label}</M3Pill><span>{o.customer_name}</span></>}
            status={<><M3Pill tone={statusTone(normStatus(o.status))}>{clean(normStatus(o.status))}</M3Pill>{(normStatus(o.status) !== 'cancelled' || o.payment_status === 'refunded') && o.rabta_service_fee ? <M3Pill tone={payTone(o.payment_status)}>{payText(o.payment_status)}</M3Pill> : null}</>}
          >
            <OrderBody order={o} schedule={sch} showRef onCancel={onCancel} onPay={onPay} busy={busyIds.includes(o.id)} />
          </M3RecordCard>
        );
      })}
      {groups.length > count && (
        <button type="button" className="vendor-linkbtn vendor-more" onClick={() => setCount(c => c + 20)}>Show more ({groups.length - count} left)</button>
      )}
    </div>
  );
}
