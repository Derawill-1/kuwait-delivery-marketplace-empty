/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { supabase } from './lib/supabase';
import { M3Button } from './components/ui/M3Components';
import { M3Pill } from './components/ui/M3RecordCard';
import { RiderContact } from './RiderDialogs';
import LanguageToggle from './LanguageToggle';
import { riderPayOf, vendorLine, stopLabel } from './riderJobHelpers';

const vendorTagCache = new Map<string, string>();
function VendorTag({ task, stop }: { task: any; stop: any }) {
  const direct = String(stop?.order?.vendor_name || stop?.vendor_name || task?.vendor_name || task?.business_name || task?.vendor_business_name || '');
  const id = String(task?.id ?? '');
  const [fetched, setFetched] = useState<string>(() => vendorTagCache.get(id) ?? '');
  useEffect(() => {
    if (direct || !id || vendorTagCache.has(id)) return;
    let alive = true;
    void supabase.rpc('rider_task_vendor', { p_task_id: id }).then(({ data }) => {
      const name = String((data as any)?.vendor_name ?? '');
      vendorTagCache.set(id, name);
      if (alive) setFetched(name);
    });
    return () => { alive = false; };
  }, [direct, id]);
  const name = direct || fetched;
  return name ? <div className="ract__vendor-tag">{name}</div> : null;
}

type Tone = 'neutral' | 'attention' | 'success' | 'danger';

const CLOCK = 'M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zM12 20c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8zm.5-13H11v6l5.25 3.15.75-1.23-4.5-2.67z';
const ROUTE = 'M19 15.18V7c0-2.21-1.79-4-4-4s-4 1.79-4 4v10c0 1.1-.9 2-2 2s-2-.9-2-2V8.82C8.16 8.4 9 7.3 9 6c0-1.66-1.34-3-3-3S3 4.34 3 6c0 1.3.84 2.4 2 2.82V17c0 2.21 1.79 4 4 4s4-1.79 4-4V7c0-1.1.9-2 2-2s2 .9 2 2v8.18c-1.16.41-2 1.51-2 2.82 0 1.66 1.34 3 3 3s3-1.34 3-3c0-1.3-.84-2.4-2-2.82z';
const PIN = 'M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z';
const BACK = 'M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z';
const CHEV = 'M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z';

const Ic = ({ d, size = 20 }: { d: string; size?: number }) => (
  <svg className="ric" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d={d} /></svg>
);

const hm = (t: unknown) => (t ? String(t).slice(0, 5) : '');
const loc = () => (typeof document !== 'undefined' && document.documentElement.lang === 'ar' ? 'ar-KW-u-nu-latn' : 'en-GB');
const dt = (v: unknown) => (v ? new Date(String(v)).toLocaleString(loc(), { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');
const kd = (n: number) => 'KWD ' + n.toFixed(3);
const taskKey = (t: any) => String(t?.task_key ?? t?.order_id ?? t?.batch_id ?? '');

function when(task: any): { label: string; tone: Tone } {
  if (task.schedule_type === 'instant') return { label: 'Now', tone: 'attention' };
  const win = task.window_start && task.window_end ? hm(task.window_start) + '–' + hm(task.window_end) : '';
  if (task.schedule_type === 'scheduled' && task.scheduled_date) {
    const d = new Date(String(task.scheduled_date) + 'T00:00:00');
    return { label: d.toLocaleDateString(loc(), { day: 'numeric', month: 'short' }) + (win ? ' · ' + win : ''), tone: 'neutral' };
  }
  return { label: 'Today' + (win ? ' · ' + win : ''), tone: 'neutral' };
}

const place = (o: any) => {
  const area = o?.delivery_area || '';
  if (!area) return 'Delivery area';
  return o?.delivery_block ? area + ', Block ' + o.delivery_block : area;
};

function metrics(task: any) {
  const isBatch = task.task_type === 'batch';
  const stops: any[] = task.routeOrder ?? task.orders ?? [];
  const dests = isBatch ? stops : [task];
  const km = isBatch ? stops.reduce((s: number, x: any) => s + Number(x?.distance_km ?? 0), 0) : Number(task.distance_km ?? 0);
  const min = isBatch ? stops.reduce((s: number, x: any) => s + Number(x?.eta_minutes ?? 0), 0) : Number(task.eta_minutes ?? 0);
  return { isBatch, stops, dests, km, min, pay: riderPayOf(task, stops), w: when(task) };
}

function LazyMap({ task, stops, renderMap, className }: { task: any; stops: any[]; renderMap: (t: any, s: any[]) => ReactNode; className: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    if (typeof IntersectionObserver === 'undefined') {
      const frame = window.requestAnimationFrame(() => setSeen(true));
      return () => window.cancelAnimationFrame(frame);
    }
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { setSeen(true); io.disconnect(); } }, { rootMargin: '200px' });
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  const has = task.pickup_lat != null && task.pickup_lng != null;
  return <div className={className} ref={ref}>{has ? (seen ? renderMap(task, stops) : null) : <div className="rjob__nomap">Map not available</div>}</div>;
}

export function RiderBackBar({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <div className="rbar">
      <button type="button" className="rbar-btn" onClick={onBack} aria-label="Back"><Ic d={BACK} size={24} /></button>
      <h2>{title}</h2>
    </div>
  );
}

function JobCard({ task, renderMap, onOpen }: { task: any; renderMap: (t: any, s: any[]) => ReactNode; onOpen: () => void }) {
  const m = metrics(task);
  return (
    <article className="rcard" role="button" tabIndex={0} onClick={onOpen} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); } }}>
      <LazyMap task={task} stops={m.stops} renderMap={renderMap} className="rcard__map" />
      <div className="rcard__body">
        <div className="rcard__main">
          <div className="rcard__tags">
            <M3Pill tone="neutral">{m.isBatch ? 'Bulk · ' + m.stops.length + ' stops' : 'Single'}</M3Pill>
            <M3Pill tone={m.w.tone}>{m.w.label}</M3Pill>
            {task.dispatchRank===1&&<M3Pill tone="attention">Recommended</M3Pill>}
          </div>
          {task.dispatchRank===1&&task.dispatchReasons?.length>0&&<span className="rcard__row">{task.dispatchReasons.join(' · ')}</span>}
          <strong className="rcard__price">{m.pay > 0 ? kd(m.pay) : 'Price pending'}</strong>
          <span className="rcard__row"><Ic d={CLOCK} />{m.min > 0 ? Math.round(m.min) + ' minutes' : '—'}</span>
          <span className="rcard__row"><Ic d={ROUTE} />{m.km > 0 ? m.km.toFixed(1) + ' km' : '—'}</span>
          <span className="rcard__row"><Ic d={PIN} />{m.dests.length} {m.dests.length === 1 ? 'delivery' : 'deliveries'}</span>
          <span className="rcard__row rcard__vendor"><strong>{vendorLine(task) || 'RABTA vendor'}</strong></span>
          <span className="rcard__row"><Ic d={PIN} />Pickup: {task.pickup_address || 'Vendor location'}</span>
        </div>
        <Ic d={CHEV} size={22} />
      </div>
    </article>
  );
}

function JobDetail({ task, approved, hasActive, accepting, renderMap, onBack, onAccept }: {
  task: any; approved: boolean; hasActive: boolean; accepting: boolean;
  renderMap: (t: any, s: any[]) => ReactNode; onBack: () => void; onAccept: () => void;
}) {
  const m = metrics(task);
  const hasPin = task.pickup_lat != null && task.pickup_lng != null;
  const blocked = !approved || hasActive || accepting;
  const label = accepting ? 'Accepting…' : !approved ? 'Approval required' : hasActive ? 'Finish your current job first' : 'Accept job';
  return (
    <div className="rdetail" role="dialog" aria-modal="true">
      <RiderBackBar title="Job" onBack={onBack} />
      <div className="rdetail__scroll">
        <div className="rdetail__map">{hasPin ? renderMap(task, m.stops) : <div className="rjob__nomap">Map not available</div>}</div>
        <div className="rdetail__content">
          <div className="rcard__tags">
            <M3Pill tone="neutral">{m.isBatch ? 'Bulk · ' + m.stops.length + ' stops' : 'Single'}</M3Pill>
            <M3Pill tone={m.w.tone}>{m.w.label}</M3Pill>
            {task.dispatchRank===1&&<M3Pill tone="attention">Recommended</M3Pill>}
          </div>
          {task.dispatchReasons?.length>0&&<p className="rider-muted">Recommendation basis: {task.dispatchReasons.join(' · ')}</p>}
          <strong className="rcard__price rdetail__price">{m.pay > 0 ? kd(m.pay) : 'Price pending'}</strong>
          <div className="rlist">
            <div className="rrow"><span>Time</span><strong>{m.min > 0 ? Math.round(m.min) + ' minutes' : '—'}</strong></div>
            <div className="rrow"><span>Distance</span><strong>{m.km > 0 ? m.km.toFixed(1) + ' km' : '—'}</strong></div>
            <div className="rrow"><span>Deliveries</span><strong>{m.dests.length}</strong></div>
            <div className="rrow"><span>To pickup</span><strong>{task.roadKm != null ? Number(task.roadKm).toFixed(1) + ' km · ' + Math.round(Number(task.roadMinutes ?? 0)) + ' min' : '—'}</strong></div>
            {vendorLine(task) ? <div className="rrow"><span>Vendor</span><strong>{vendorLine(task)}</strong></div> : null}
          </div>
          <div className="rjob__route">
            <div className="rjob__stop"><span className="rjob__dot rjob__dot--pickup" aria-hidden="true" /><span><small>Pickup</small><br />{task.pickup_address || 'Vendor address'}</span></div>
            {m.dests.map((d: any, i: number) => (
              <div className="rjob__stop" key={i}><span className="rjob__dot" aria-hidden="true" /><span><small>{m.isBatch ? 'Stop ' + (i + 1) + ' · ' + stopLabel(d) : 'Deliver to'}</small><br />{place(d)}</span></div>
            ))}
          </div>
          {hasPin && <a className="m3-link rjob__nav" target="_blank" rel="noopener noreferrer" href={`https://www.google.com/maps/dir/?api=1&destination=${task.pickup_lat},${task.pickup_lng}`}>Navigate to pickup</a>}
        </div>
      </div>
      <div className="rdetail__action">
        <M3Button type="button" className="rider-primary full" disabled={blocked} onClick={onAccept}>{label}</M3Button>
      </div>
    </div>
  );
}


function ActiveJob({ task, stops, position, onPickup, onSkip, onComplete, onUpdateTask, confirm, ask }: any) {
  const [activeIndex, setActiveIndex] = useState(0);
  const touchStart = useRef<number | null>(null);
  const isRtl = typeof document !== 'undefined' && document.documentElement.dir === 'rtl';
  const resolvedPickup = ['picked_up', 'delivered', 'failed', 'returned', 'skipped'];
  const resolvedDelivery = ['delivered', 'failed', 'returned'];
  const pickupPending = stops.filter((s: any) => !resolvedPickup.includes(String(s?.stop_status ?? '')));
  const pickupPhaseDone = stops.length > 0 && pickupPending.length === 0;
  const deliveryStops = stops.filter((s: any) => ['picked_up', 'delivered', 'failed', 'returned'].includes(String(s?.stop_status ?? '')));
  const stop = deliveryStops[activeIndex];
  const st = String(stop?.stop_status ?? '');
  const canAdvance = resolvedDelivery.includes(st);

  useEffect(() => {
    setActiveIndex(n => Math.max(0, Math.min(n, Math.max(0, deliveryStops.length - 1))));
  }, [deliveryStops.length]);

  function move(delta: number) {
    if (delta > 0 && !canAdvance) return;
    setActiveIndex(n => Math.max(0, Math.min(deliveryStops.length - 1, n + delta)));
  }

  function handleSwipeEnd(x: number | null) {
    if (x === null || touchStart.current === null) return;
    const delta = x - touchStart.current;
    touchStart.current = null;
    if (Math.abs(delta) < 45) return;
    if (delta < 0) move(isRtl ? -1 : 1);
    else move(isRtl ? 1 : -1);
  }

  async function pickup(s: any) {
    const ok = await confirm(
      ['Confirm vendor handover', 'Check the RABTA order number and package before confirming pickup.', 'You are responsible for every package you mark as picked up.'].join('\n'),
      'Confirm pickup',
      'Go back'
    );
    if (ok) void onPickup(s);
  }

  async function askReturn() {
    const r = await ask('Report an issue with this delivery', ['Customer unreachable', 'Unsafe location', 'Wrong address', 'Vehicle breakdown', 'Accident or emergency', 'Other']);
    if (r) onUpdateTask('request_reassignment', r);
  }

  const vendorName = task.vendor_name || task.business_name || task.vendor_business_name || 'Vendor pickup';
  const pickupAddress = task.pickup_address || task.vendor_address || 'Pickup location';
  const vendorPhone = task.vendor_phone || task.vendor_whatsapp || '';
  const vendorPhoto = task.vendor_photo_url || task.vendor_image_url || '';
  const pickupMap = task.pickup_lat != null && task.pickup_lng != null
    ? `https://www.google.com/maps/dir/?api=1&destination=${task.pickup_lat},${task.pickup_lng}`
    : '';

  return (
    <section className="ract">
      <div className="ract__head">
        <div>
          <small className="ract__eyebrow">{pickupPhaseDone ? 'PICKUP COMPLETE' : 'PHASE 1 OF 2'}</small>
          <h2>{pickupPhaseDone ? 'Deliver orders' : 'Collect from vendor'}</h2>
        </div>
        <M3Pill tone={pickupPhaseDone ? 'success' : 'attention'}>{pickupPhaseDone ? 'Delivery' : 'Pickup'}</M3Pill>
      </div>

      {!pickupPhaseDone ? (
        <>
          <div className="ract__vendor">
            {vendorPhoto ? <img src={vendorPhoto} alt="" /> : <span className="ract__vendor-mark">R</span>}
            <div className="ract__vendor-info">
              <strong>{vendorName}</strong>
              <span>{pickupAddress}</span>
              {vendorPhone ? <a href={`tel:${vendorPhone}`}>Call vendor</a> : <small>Vendor contact will appear when available.</small>}
            </div>
          </div>
          {pickupMap && <a className="m3-link ract__map-link" href={pickupMap} target="_blank" rel="noopener noreferrer">Open pickup location in Maps</a>}
          <div className="ract__section-title">
            <strong>Packages to collect</strong>
            <span>{stops.length - pickupPending.length} of {stops.length} collected</span>
          </div>
          <div className="ract__pickup-list">
            {stops.map((s: any, i: number) => {
              const state = String(s?.stop_status ?? '');
              const done = resolvedPickup.includes(state);
              return (
                <article className="ract__pickup-row" key={s.id || s.order_id}>
                  <div className="ract__pickup-copy">
                    <span className="ract__order-number">{stopLabel(s)}</span>
                    <strong>Package {i + 1}</strong>
                    <small>{done ? (state === 'skipped' ? 'Reported / skipped' : 'Pickup confirmed') : 'Awaiting vendor handover'}</small>
                  </div>
                  {state === 'pending' ? (
                    <div className="ract__pickup-actions">
                      <M3Button type="button" className="rider-primary small" onClick={() => void pickup(s)}>Pick up</M3Button>
                      <details className="ract__options">
                        <summary aria-label="More package options">•••</summary>
                        <button type="button" onClick={() => onSkip(s)}>Skip / report issue</button>
                      </details>
                    </div>
                  ) : <M3Pill tone={state === 'skipped' ? 'attention' : 'success'}>{state === 'skipped' ? 'Resolved' : 'Collected'}</M3Pill>}
                </article>
              );
            })}
          </div>
          <p className="ract__privacy-note">Customer names, phone numbers and delivery addresses remain hidden until the entire pickup stage is resolved.</p>
        </>
      ) : deliveryStops.length === 0 ? (
        <div className="ract__empty">
          <strong>Pickup stage resolved</strong>
          <p>No packages remain for delivery. RABTA will review the resolved stops.</p>
        </div>
      ) : (
        <>
          {task.status === 'picked_up' && (
            <div className="ract__start">
              <p>All pickup decisions are recorded. Start the delivery route when you are ready.</p>
              <M3Button type="button" className="rider-primary full" onClick={() => onUpdateTask('start_delivery')}>Start deliveries</M3Button>
            </div>
          )}
          <div className="ract__progress">
            <span>Delivery {activeIndex + 1} of {deliveryStops.length}</span>
            <span>{deliveryStops.filter((s: any) => resolvedDelivery.includes(String(s.stop_status))).length} completed</span>
          </div>
          {stop && (
            <article
              className="ract__delivery"
              onTouchStart={e => { touchStart.current = e.touches[0]?.clientX ?? null; }}
              onTouchEnd={e => handleSwipeEnd(e.changedTouches[0]?.clientX ?? null)}
              style={{ touchAction: 'pan-y' }}
            >
              <div className="ract__delivery-top">
                <span className="ract__order-number">{stopLabel(stop)}</span>
                <M3Pill tone={st === 'delivered' ? 'success' : st === 'picked_up' ? 'attention' : 'neutral'}>{st.replace(/_/g, ' ')}</M3Pill>
              </div>
              <VendorTag task={task} stop={stop} />
              {stop.order?.customer_name && <h3 className="ract__customer">{stop.order.customer_name}</h3>}
              <div className="ract__addr-row"><div className="ract__address">{stop.order?.delivery_address || 'Delivery address unavailable'}</div>
              {stop.order?.delivery_address && (
                <a className="ract__map-btn" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(stop.order.delivery_address)}`} target="_blank" rel="noopener noreferrer" aria-label="Open delivery location in Google Maps" title="Open in Google Maps"><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z" /></svg></a>
              )}</div>
              <RiderContact orderId={stop.order_id} position={position} />
              {st === 'picked_up' && (
                <M3Button type="button" className="rider-primary full" onClick={() => onComplete(stop)}>Confirm drop-off</M3Button>
              )}
              {resolvedDelivery.includes(st) && <p className="ract__resolved-note">This stop has been resolved. You can move to the next delivery.</p>}
              <details className="ract__delivery-options">
                <summary>More options</summary>
                <button type="button" onClick={() => void askReturn()}>Report an issue / request assistance</button>
              </details>
            </article>
          )}
          {deliveryStops.length > 1 && (
            <div className="ract__arrows">
              <button type="button" className="ract__arrow" aria-label={isRtl ? 'Next delivery' : 'Previous delivery'} disabled={activeIndex === 0} onClick={() => move(-1)}>
                <Ic d={CHEV} size={24} />
              </button>
              <span>{activeIndex + 1} / {deliveryStops.length}</span>
              <button type="button" className="ract__arrow" aria-label={isRtl ? 'Previous delivery' : 'Next delivery'} disabled={!canAdvance || activeIndex >= deliveryStops.length - 1} onClick={() => move(1)}>
                <Ic d={CHEV} size={24} />
              </button>
            </div>
          )}
          {task.status === 'in_progress' && <button type="button" className="ract__return" onClick={() => void askReturn()}>Request task assistance</button>}
        </>
      )}
    </section>
  );
}

export function RiderJobsScreen(p: any) {
  const [sel, setSel] = useState<any>(null);
  const [accepting, setAccepting] = useState(false);
  const current = sel ? (p.tasks as any[]).find(t => taskKey(t) === taskKey(sel)) ?? null : null;
  useEffect(() => { if (p.activeTask) setSel(null); }, [p.activeTask?.id]);
  useEffect(() => { if (sel && !current) setSel(null); }, [current, sel]);
  async function accept(task: any) {
    setAccepting(true);
    try { await p.onAccept(task); } finally { setAccepting(false); }
  }
  return (
    <section className="rscreen">
      <h1 className="rtitle">Jobs</h1>
      {!p.approved && (
        <div className="rider-verification-banner">
          <strong>Verification required</strong>
          <p>You can browse jobs, but you cannot accept one until RABTA approves your documents.</p>
          <M3Button type="button" className="rider-primary small" onClick={p.onOpenAccount}>Complete verification</M3Button>
        </div>
      )}
      {p.activeTask && (
        <ActiveJob task={p.activeTask} stops={p.activeStops} position={p.position} onPickup={p.onPickup} onSkip={p.onSkip}
          onComplete={p.onComplete} onUpdateTask={p.onUpdateTask} confirm={p.confirm} ask={p.ask} />
      )}
      {p.tasks.length === 0 ? (
        <div className="rider-empty"><h3>No jobs right now</h3><p>New jobs from vendors will appear here. Pull down to refresh.</p></div>
      ) : (
        <>
          <div className="rider-results-heading"><h2>Available jobs</h2><span>{p.tasks.length}</span></div>
          <p className="rider-muted">Recommendations use verified road pickup ETA and how long a job has waited. You choose whether to accept; tasks are never auto-assigned.</p>
          <div className="rjob-list">
            {p.tasks.map((t: any, i: number) => (
              <JobCard key={taskKey(t) || i} task={t} renderMap={p.renderMap} onOpen={() => setSel(t)} />
            ))}
          </div>
        </>
      )}
      {current && (
        <JobDetail task={current} approved={p.approved} hasActive={!!p.activeTask} accepting={accepting}
          renderMap={p.renderMap} onBack={() => setSel(null)} onAccept={() => void accept(current)} />
      )}
    </section>
  );
}

const STATUS: Record<string, [string, Tone]> = {
  delivered: ['Done', 'success'], cancelled: ['Cancelled', 'danger'], review_required: ['In review', 'attention'], returned: ['Returned', 'neutral'],
};
const stat = (s: string): [string, Tone] => STATUS[s] ?? [s.replace(/_/g, ' '), 'neutral'];

export function RiderHistoryScreen({ history }: { history: any[] }) {
  const [rows, setRows] = useState<any[] | null>(null);
  const [open, setOpen] = useState<any>(null);
  const [n, setN] = useState(20);
  const [historyError, setHistoryError] = useState('');
  useEffect(() => {
    let alive = true;
    (async () => {
      const r = await supabase.rpc('rider_task_history', { p_limit: 100 });
      if (!alive) return;
      if (r.error) { setHistoryError(r.error.message); setRows(null); }
      else { setHistoryError(''); setRows((r.data ?? []) as any[]); }
    })();
    return () => { alive = false; };
  }, [history.length]);
  const list: any[] = rows ?? history
    .filter(h => !['accepted', 'picked_up', 'in_progress'].includes(String(h.status)))
    .map(h => ({ task_id: h.id, task_type: h.task_type, status: h.status, accepted_at: h.accepted_at, finished_at: h.delivered_at, stops: 0, label: h.task_type === 'batch' ? 'Bulk job' : 'Job', amount: null, payout_status: 'none' }));
  return (
    <section className="rscreen">
      <h1 className="rtitle">History</h1>
      {historyError && <div className="rider-alert error" role="status">History details could not be refreshed. Showing the available task history instead. {historyError}</div>}
      {list.length === 0 ? <div className="rider-empty"><p>No finished jobs yet.</p></div> : (
        <div className="rlist rhist">
          {list.slice(0, n).map((h: any) => {
            const [txt, tone] = stat(String(h.status));
            return (
              <button type="button" className="rhist__row" key={h.task_id} onClick={() => setOpen(h)}>
                <span className="rhist__main"><strong>{h.label || 'Job'}</strong><small>{dt(h.accepted_at)}</small></span>
                <span className="rhist__end"><em>{h.amount === null || h.amount === undefined ? '—' : kd(Number(h.amount))}</em><M3Pill tone={tone}>{txt}</M3Pill></span>
                <Ic d={CHEV} size={22} />
              </button>
            );
          })}
          {list.length > n && <button type="button" className="vendor-linkbtn vendor-more" onClick={() => setN(c => c + 20)}>Show more</button>}
        </div>
      )}
      {open && (
        <div className="rdetail" role="dialog" aria-modal="true">
          <RiderBackBar title="Job" onBack={() => setOpen(null)} />
          <div className="rdetail__scroll">
            <div className="rdetail__content">
              <div className="rlist">
                <div className="rrow"><span>Start</span><strong>{dt(open.accepted_at)}</strong></div>
                <div className="rrow"><span>Finished</span><strong>{dt(open.finished_at)}</strong></div>
                <div className="rrow"><span>Amount</span><strong>{open.amount === null || open.amount === undefined ? '—' : kd(Number(open.amount))}</strong></div>
                <div className="rrow"><span>Payment status</span>
                  <strong className={open.payout_status === 'paid' ? 'rok' : ''}>{open.payout_status === 'paid' ? 'Paid' : open.payout_status === 'pending' ? 'Pending payout' : '—'}</strong></div>
                <div className="rrow"><span>Result</span><strong>{stat(String(open.status))[0]}</strong></div>
                {open.vendor_name ? <div className="rrow"><span>Vendor</span><strong>{[open.vendor_name, open.vendor_number].filter(Boolean).join(' · ')}</strong></div> : null}
                <div className="rrow"><span>Deliveries</span><strong>{Number(open.stops ?? 0) || '—'}</strong></div>
                <div className="rrow"><span>Job</span><strong>{open.label || '—'}</strong></div>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

const APPROVAL: Record<string, [string, Tone]> = {
  approved: ['Approved', 'success'], pending: ['Under review', 'attention'], resubmission_requested: ['Needs an update', 'attention'],
  rejected: ['Rejected', 'danger'], unsubmitted: ['Not submitted', 'neutral'],
};

export function RiderAccountScreen({ profile, onEdit, onEarnings, onLogout, language, onLanguageChange }: { profile: any; onEdit: () => void; onEarnings: () => void; onLogout: () => void; language: 'en' | 'ar'; onLanguageChange: (language: 'en' | 'ar') => void }) {
  const vs = String(profile?.verification_status ?? 'unsubmitted');
  const [vt, vtone] = APPROVAL[vs] ?? [vs.replace(/_/g, ' '), 'neutral' as Tone];
  const row = (label: string, value: ReactNode, onClick?: () => void) => onClick ? (
    <button type="button" className="rrow" onClick={onClick}><span>{label}</span><span className="rrow__v">{value}<Ic d={CHEV} size={20} /></span></button>
  ) : (
    <div className="rrow"><span>{label}</span><strong>{value}</strong></div>
  );
  return (
    <section className="rscreen">
      <h1 className="rtitle">Account</h1>
      <div className="rlist">
        {row('Name', profile?.full_name || '—')}
        {row('Phone', profile?.whatsapp_mobile || '—')}
        {row('Vehicle', profile?.vehicle_type || '—', onEdit)}
        {row('Account status', <M3Pill tone={vtone}>{vt}</M3Pill>)}
        {row('Civil ID and documents', vs === 'unsubmitted' ? 'Not submitted' : 'Submitted', onEdit)}
        {row('Earnings', '', onEarnings)}
      </div>
      <section className="rider-panel rider-account-preferences">
        <h2>Preferences</h2>
        <div className="rider-account-preference"><span>Language</span><LanguageToggle language={language} onChange={onLanguageChange} /></div>
        <M3Button type="button" className="rider-danger full" onClick={onLogout}>Log out</M3Button>
      </section>
    </section>
  );
}

export function RiderHelpScreen({ onInfo, language = 'en' }: { onInfo: (k: string) => void; language?: 'en' | 'ar' }) {
  const ar = language === 'ar';
  const t = (en: string, arabic: string) => ar ? arabic : en;
  const [articles, setArticles] = useState<any[]>([]);
  const [support, setSupport] = useState<Record<string,string>>({});
  const [expanded, setExpanded] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    void Promise.all([
      supabase.rpc('rider_list_help_articles'),
      supabase.from('platform_settings').select('setting_key,setting_value').in('setting_key', [
        'support_whatsapp','support_email','support_message_en','support_message_ar','support_hours_en','support_hours_ar'
      ])
    ]).then(([guideResult, supportResult]) => {
      if (!alive) return;
      if (guideResult.error) setError(guideResult.error.message);
      else setArticles((guideResult.data ?? []) as any[]);
      if (supportResult.error) setError(previous => previous || supportResult.error!.message);
      else setSupport(Object.fromEntries((supportResult.data ?? []).map((item:any) => [
        item.setting_key, String(item.setting_value ?? '')
      ])));
      setLoading(false);
    }).catch(e => {
      if (alive) {
        setError(e instanceof Error ? e.message : String(e));
        setLoading(false);
      }
    });
    return () => { alive = false; };
  }, []);

  const infoItems: [string, string, string][] = [
    ['about', 'About RABTA', 'عن ربط'],
    ['how', 'How it works', 'كيف تعمل الخدمة'],
    ['contact', 'Contact', 'التواصل'],
    ['policies', 'Policies & Transparency', 'السياسات والشفافية']
  ];

  return (
    <section className="rscreen">
      <h1 className="rtitle">{t('Help & Rider Training','المساعدة وتدريب السائق')}</h1>
      <p className="rider-muted">{t(
        'Follow these guides to complete onboarding, accept deliveries and safely finish each task.',
        'اتبع هذه الأدلة لإكمال التسجيل وقبول طلبات التوصيل وإنهاء كل مهمة بأمان.'
      )}</p>
      {error && <div className="rider-alert error" role="alert">{error}</div>}
      {loading ? <p className="rider-muted">{t('Loading rider guides…','جارٍ تحميل أدلة السائق…')}</p> :
        articles.length ? <div className="rlist">
          {articles.map(article => {
            const id = String(article.id ?? article.slug);
            const isOpen = expanded === id;
            return <article className="rider-panel" key={id}>
              <button type="button" className="rrow" aria-expanded={isOpen} onClick={() => setExpanded(isOpen ? null : id)}>
                <span>{ar ? article.title_ar : article.title_en}</span>
                <span className="rrow__v">{isOpen ? '−' : '+'}</span>
              </button>
              {isOpen && <p className="rider-muted" style={{whiteSpace:'pre-wrap',lineHeight:1.8,padding:'0 14px 14px'}}>{ar ? article.body_ar : article.body_en}</p>}
            </article>;
          })}
        </div> : <p className="rider-muted">{t('RABTA training guides will appear here when published.','ستظهر أدلة ربط هنا بعد نشرها.')}</p>
      }

      <section className="rider-panel">
        <h2>{t('Contact Rider Support','التواصل مع دعم السائقين')}</h2>
        {!!(ar ? support.support_message_ar : support.support_message_en) &&
          <p className="rider-muted">{ar ? support.support_message_ar : support.support_message_en}</p>}
        {!!(ar ? support.support_hours_ar : support.support_hours_en) &&
          <p className="rider-muted">{t('Support hours: ','ساعات الدعم: ')}{ar ? support.support_hours_ar : support.support_hours_en}</p>}
        <div className="rlist">
          {!!support.support_whatsapp &&
            <a className="rrow" href={'https://wa.me/' + support.support_whatsapp + '?text=' + encodeURIComponent('Hello RABTA Support, I need help with my rider account.')} target="_blank" rel="noreferrer">
              <span>{t('WhatsApp support','دعم واتساب')}</span><span className="rrow__v">↗</span>
            </a>}
          {!!support.support_email &&
            <a className="rrow" href={'mailto:' + support.support_email + '?subject=' + encodeURIComponent('RABTA Rider Support')}>
              <span>{t('Email support','دعم البريد الإلكتروني')}</span><span className="rrow__v">↗</span>
            </a>}
          {!support.support_whatsapp && !support.support_email &&
            <p className="rider-muted">{t('Support contact details will appear here when configured by an authorized administrator.','ستظهر بيانات الاتصال بالدعم هنا بعد إعدادها من قبل مسؤول مخوّل.')}</p>}
        </div>
      </section>

      <div className="rlist">
        {infoItems.map(([key, en, arabic]) => <button type="button" className="rrow" key={key} onClick={() => onInfo(key)}><span>{t(en,arabic)}</span><span className="rrow__v"><Ic d={CHEV} size={20} /></span></button>)}
      </div>
    </section>
  );
}
