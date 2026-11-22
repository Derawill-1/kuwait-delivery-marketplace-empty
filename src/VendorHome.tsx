/* eslint-disable @typescript-eslint/no-explicit-any */
import { M3Button } from './components/ui/M3Components';
import { orderMatches } from './VendorOrdersFilter';
import { VendorOrderList } from './VendorOrderCards';

type Props = {
  profile: any; orders: any[]; groups: any[];
  onRequest: () => void; onOpenOrders: (filter: string) => void; onCancel: (order: any) => void; onPay?: (order: any) => void;
  getSchedule: (o: any) => { label: string; details?: string };
};

const newest = (g: any) => Math.max(...g.orders.map((o: any) => new Date(o.created_at).getTime()));

export function VendorHome({ profile, orders, groups, onRequest, onOpenOrders, onCancel, onPay, getSchedule }: Props) {
  const count = (f: string) => orders.filter(o => orderMatches(f, o.status)).length;
  const tiles: [string, string, string][] = [
    ['waiting', 'Waiting for a rider', 'Looking for a rider'],
    ['onway', 'On the way', 'Picked up or heading to your customer'],
    ['delivered', 'Delivered', 'Completed deliveries'],
    ['all', 'All orders', 'Everything you have requested'],
  ];
  const recent = [...groups].sort((a, b) => newest(b) - newest(a)).slice(0, 5);
  return (
    <div className="vendor-home">
      <div className="vendor-home__tiles">
        {tiles.map(([f, label, hint]) => (
          <button key={f} type="button" className="vendor-stat" onClick={() => onOpenOrders(f)}>
            <strong>{count(f)}</strong><span>{label}</span><small>{hint}</small>
          </button>
        ))}
      </div>
      <div className="vendor-home__grid">
        <section className="vendor-recent">
          <div className="vendor-recent__head">
            <h3>Latest deliveries</h3>
            <button type="button" className="vendor-linkbtn" onClick={() => onOpenOrders('all')}>View all</button>
          </div>
          {recent.length === 0 ? (
            <div className="vendor-recent__empty"><p>No requests yet. Your latest deliveries will show up here.</p></div>
          ) : (
            <div className="vendor-recent__list">
              <VendorOrderList groups={recent} getSchedule={getSchedule} onCancel={onCancel} onPay={onPay} />
            </div>
          )}
        </section>
        <aside className="vendor-cta">
          <h3>Need a rider?</h3>
          <p>Tell us where to deliver. A rider will collect from your business address.</p>
          <M3Button type="button" className="vendor-primary-button" onClick={onRequest}>Request a rider</M3Button>
        </aside>
      </div>
      <div className="vendor-card vendor-card--pickup"><span>Your vendor ID</span><strong>{profile.vendor_number || 'Being generated'}</strong></div>
    </div>
  );
}
