/* eslint-disable @typescript-eslint/no-explicit-any */
import { normStatus } from './orderStatus';
const WAIT = ['pending', 'confirmed'];
const WAY = ['assigned', 'picked_up', 'in_transit'];
const CLOSED = ['cancelled', 'returned'];

export const ORDER_FILTERS: [string, string][] = [
  ['all', 'All'], ['waiting', 'Waiting for a rider'], ['onway', 'On the way'], ['delivered', 'Delivered'], ['closed', 'Cancelled'],
];

export function orderMatches(filter: string, rawStatus: string): boolean {
  const status = normStatus(rawStatus);
  switch (filter) {
    case 'waiting': return WAIT.includes(status);
    case 'onway': return WAY.includes(status);
    case 'delivered': return status === 'delivered';
    case 'closed': return CLOSED.includes(status);
    default: return true;
  }
}

export function filterOrderGroups(groups: any[], filter: string): any[] {
  if (filter === 'all') return groups;
  return groups.filter(g => g.orders.some((o: any) => orderMatches(filter, o.status)));
}

export function VendorOrdersFilter({ filter, onChange, orders }: { filter: string; onChange: (f: string) => void; orders: any[] }) {
  return (
    <div className="vendor-chips">
      {ORDER_FILTERS.map(([f, label]) => (
        <button key={f} type="button" className={`vendor-chip${filter === f ? ' is-active' : ''}`} onClick={() => onChange(f)}>
          {label}<span>{orders.filter(o => orderMatches(f, o.status)).length}</span>
        </button>
      ))}
    </div>
  );
}
