/* eslint-disable @typescript-eslint/no-explicit-any */
const kd = (n: unknown) => Number(n ?? 0).toFixed(3);

export function VendorReceipt({ order }: { order: any }) {
  const label = order.vendor_order_number || (order.vendor_serial ? '#' + String(order.vendor_serial).padStart(6, '0') : order.order_number);
  const lines = [
    'RABTA receipt',
    'Order ' + label + ' · ' + order.order_number,
    'Delivery price: ' + kd(order.rabta_service_fee) + ' KWD',
    'Paid from credit: ' + kd(order.credit_applied) + ' KWD',
    'Date: ' + (order.paid_at ? new Date(order.paid_at).toLocaleString() : new Date(order.created_at).toLocaleString()),
    'Status: Paid',
  ];
  const share = 'https://wa.me/?text=' + encodeURIComponent(lines.join('\n'));
  return (
    <div className="vendor-receipt">
      <h4>Receipt</h4>
      <dl className="m3-details">
        <div><dt>Order</dt><dd>{label}</dd></div>
        <div><dt>RABTA number</dt><dd>{order.order_number}</dd></div>
        <div><dt>Delivery price</dt><dd>{kd(order.rabta_service_fee)} KWD</dd></div>
        <div><dt>Paid from credit</dt><dd>{kd(order.credit_applied)} KWD</dd></div>
        <div><dt>Date</dt><dd>{order.paid_at ? new Date(order.paid_at).toLocaleString() : new Date(order.created_at).toLocaleString()}</dd></div>
        <div><dt>Status</dt><dd>Paid</dd></div>
      </dl>
      <div className="vendor-orderbody__actions">
        <a className="m3-link" href={share} target="_blank" rel="noopener noreferrer">Share on WhatsApp</a>
      </div>
    </div>
  );
}
