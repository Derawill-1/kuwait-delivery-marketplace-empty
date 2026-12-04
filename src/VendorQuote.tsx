/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useRef, useState } from 'react';
import { supabase } from './lib/supabase';
import { getRoute } from './lib/routing';
import type { RoutePoint } from './lib/routing';

type Pt = RoutePoint | null;

export function vqPt(lat: unknown, lng: unknown): Pt {
  const a = Number(lat), b = Number(lng);
  return lat === null || lat === undefined || lng === null || lng === undefined || !Number.isFinite(a) || !Number.isFinite(b) ? null : { lat: a, lng: b };
}
export function vqPickup(profile: any): Pt {
  return vqPt(profile?.location_lat, profile?.location_lng);
}

type Props = {
  pickup: Pt;
  stops: Pt[];
  scheduleType: string;
  windowValue: string;
  onWindows?: (w: any[] | null) => void;
  onQuote?: (q: { legs: any[]; singles: any[] | null; total: number } | null) => void;
};

const kd = (n: unknown) => Number(n ?? 0).toFixed(3);

export function VendorQuote({ pickup, stops, scheduleType, windowValue, onWindows, onQuote }: Props) {
  const [state, setState] = useState<{ loading: boolean; error: string; quote: any }>({ loading: false, error: '', quote: null });
  const ready = !!pickup && stops.length > 0 && stops.every(s => !!s);
  const windowStart = scheduleType === 'instant' ? null : (windowValue.split('|')[0] || null);
  const key = ready ? JSON.stringify([pickup, stops, scheduleType, windowStart]) : '';
  const seq = useRef(0);

  useEffect(() => {
    if (!ready) { setState({ loading: false, error: '', quote: null }); onWindows?.(null); onQuote?.(null); return; }
    const my = ++seq.current;
    setState(s => ({ ...s, loading: true, error: '' }));
    const timer = window.setTimeout(async () => {
      try {
        const pts = stops as RoutePoint[];
        const from = pickup as RoutePoint;
        const legs = await Promise.all(pts.map((p, i) => getRoute(i === 0 ? from : pts[i - 1], p)));
        const singles = pts.length > 1 ? await Promise.all(pts.map(p => getRoute(from, p))) : null;
        const fmt = (r: { km: number; minutes: number }) => ({ km: Number(r.km.toFixed(2)), minutes: Number(r.minutes.toFixed(1)) });
        const legsJson = legs.map(fmt);
        const singlesJson = singles ? singles.map(fmt) : null;
        const q = await supabase.rpc('rabta_quote_delivery', {
          p_legs: legsJson, p_schedule_type: scheduleType, p_window_start: windowStart,
          p_live_traffic_factor: 1, p_singles: singlesJson });
        if (q.error) throw q.error;
        let w: any[] | null = null;
        if (scheduleType !== 'instant') {
          const r = await supabase.rpc('rabta_quote_windows', { p_legs: legsJson, p_schedule_type: scheduleType, p_singles: singlesJson });
          if (!r.error) w = r.data as any[];
        }
        if (my === seq.current) { setState({ loading: false, error: '', quote: q.data }); onWindows?.(w); onQuote?.({ legs: legsJson, singles: singlesJson, total: Number((q.data as any)?.vendor_total ?? 0) }); }
      } catch (e) {
        if (my === seq.current) {
          const m = e instanceof Error ? e.message : (e as { message?: string })?.message;
          setState({ loading: false, error: m || 'Could not calculate the price.', quote: null });
          onWindows?.(null);
          onQuote?.(null);
        }
      }
    }, 600);
    return () => window.clearTimeout(timer);
  }, [key]);

  const q = state.quote;
  const multi = stops.length > 1;
  return (
    <div className="vendor-card vendor-quote">
      <strong>{multi ? 'Price for all deliveries' : 'Delivery price'}</strong>
      {!ready && <p>Pin the delivery spot on the map and your price appears here.</p>}
      {ready && state.loading && <p>Working out the best route…</p>}
      {state.error && <div className="vendor-error">{state.error}</div>}
      {q && !state.loading && (
        <>
          <div className="vendor-quote__total">
            <span>{multi ? 'Total' : 'You pay'}</span>
            <strong>{kd(q.vendor_total)} KWD</strong>
          </div>
          {Number(q.bulk_discount) > 0 && (
            <p>You save {kd(q.bulk_discount)} KWD compared with sending them separately ({kd(q.normal_total)} KWD).</p>
          )}
          {Number(q.time_factor) > 1 && <p>This is a busy time, so the price is a little higher.</p>}
          <details>
            <summary>Route details</summary>
            <ul>
              {(q.legs as any[]).map((l: any) => (
                <li key={l.leg}>Delivery {l.leg}: {l.km} km, about {Math.round(l.minutes)} min — {kd(l.total)} KWD</li>
              ))}
            </ul>
          </details>
          <small>This is an estimate. The final price is confirmed when your request is placed.</small>
        </>
      )}
    </div>
  );
}
