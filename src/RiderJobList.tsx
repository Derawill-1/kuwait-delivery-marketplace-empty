/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { M3Button } from './components/ui/M3Components';
import { M3Chevron } from './components/ui/M3Chevron';
import { M3Pill } from './components/ui/M3RecordCard';
import { riderPayOf, vendorLine, stopLabel } from './riderJobHelpers';

type Props = {
  tasks: any[];
  approved: boolean;
  hasActive: boolean;
  onAccept: (task: any) => Promise<void> | void;
  renderMap: (task: any, stops: any[]) => ReactNode;
};

const kd = (n: number) => n.toFixed(3);
const hm = (t: unknown) => (t ? String(t).slice(0, 5) : '');

function when(task: any): { label: string; tone: 'attention' | 'neutral' } {
  if (task.schedule_type === 'instant') return { label: 'Now', tone: 'attention' };
  const win = task.window_start && task.window_end ? hm(task.window_start) + '–' + hm(task.window_end) : '';
  if (task.schedule_type === 'scheduled' && task.scheduled_date) {
    const d = new Date(String(task.scheduled_date) + 'T00:00:00');
    return { label: d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + (win ? ' · ' + win : ''), tone: 'neutral' };
  }
  return { label: 'Today' + (win ? ' · ' + win : ''), tone: 'neutral' };
}

const place = (o: any) => {
  const a = o?.delivery_area || o?.delivery_address || '';
  if (!a) return 'Delivery location';
  return o?.delivery_block ? a + ', Block ' + o.delivery_block : a;
};

const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d={d} /></svg>;
const CLOCK = 'M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zM12 20c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8zm.5-13H11v6l5.25 3.15.75-1.23-4.5-2.67z';
const ROUTE = 'M19 15.18V7c0-2.21-1.79-4-4-4s-4 1.79-4 4v10c0 1.1-.9 2-2 2s-2-.9-2-2V8.82C8.16 8.4 9 7.3 9 6c0-1.66-1.34-3-3-3S3 4.34 3 6c0 1.3.84 2.4 2 2.82V17c0 2.21 1.79 4 4 4s4-1.79 4-4V7c0-1.1.9-2 2-2s2 .9 2 2v8.18c-1.16.41-2 1.51-2 2.82 0 1.66 1.34 3 3 3s3-1.34 3-3c0-1.3-.84-2.4-2-2.82z';
const PIN = 'M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z';

function JobCard({ task, approved, hasActive, accepting, anyAccepting, onAccept, renderMap }: {
  task: any; approved: boolean; hasActive: boolean; accepting: boolean; anyAccepting: boolean;
  onAccept: () => void; renderMap: (task: any, stops: any[]) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    if (!('IntersectionObserver' in window)) { setSeen(true); return; }
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { setSeen(true); io.disconnect(); } }, { rootMargin: '200px' });
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);

  const isBatch = task.task_type === 'batch';
  const stops: any[] = task.routeOrder ?? task.orders ?? [];
  const dests = isBatch ? stops : [task];
  const pay = riderPayOf(task, stops);
  const w = when(task);
  const km = isBatch ? stops.reduce((s: number, x: any) => s + Number(x?.distance_km ?? 0), 0) : Number(task.distance_km ?? 0);
  const min = isBatch ? stops.reduce((s: number, x: any) => s + Number(x?.eta_minutes ?? 0), 0) : Number(task.eta_minutes ?? 0);
  const hasPin = task.pickup_lat != null && task.pickup_lng != null;
  const blocked = !approved || hasActive || anyAccepting;
  const label = accepting ? 'Accepting…' : !approved ? 'Approval required' : hasActive ? 'Finish your current task first' : 'Accept job';

  return (
    <article className="rjob">
      <div className="rjob__map" ref={ref}>
        {hasPin ? (seen ? renderMap(task, stops) : null) : <div className="rjob__nomap">Map not available</div>}
      </div>
      <button type="button" className="rjob__head" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <span className="rjob__main">
          <span className="rjob__tags">
            <M3Pill tone="neutral">{isBatch ? 'Bulk · ' + stops.length + ' stops' : 'Single'}</M3Pill>
            <M3Pill tone={w.tone}>{w.label}</M3Pill>
          </span>
          <span className="rjob__price">{pay > 0 ? kd(pay) : 'Price pending'}{pay > 0 ? <small> KWD</small> : null}</span>
          <span className="rjob__chips">
            <span className="rjob__chip"><Icon d={CLOCK} />{min > 0 ? Math.round(min) + ' min' : '—'}</span>
            <span className="rjob__chip"><Icon d={ROUTE} />{km > 0 ? km.toFixed(1) + ' km' : '—'}</span>
            <span className="rjob__chip"><Icon d={PIN} />{dests.length} {dests.length === 1 ? 'delivery' : 'deliveries'}</span>
          </span>
          <span className="rjob__vendor">{vendorLine(task)}</span>
        </span>
        <M3Chevron open={open} />
      </button>
      {open && (
        <div className="rjob__body">
          <div className="rjob__route">
            <div className="rjob__stop">
              <span className="rjob__dot rjob__dot--pickup" aria-hidden="true" />
              <span><small>Pickup</small><br />{task.pickup_address || 'Vendor address'}</span>
            </div>
            {dests.map((d: any, i: number) => (
              <div className="rjob__stop" key={i}>
                <span className="rjob__dot" aria-hidden="true" />
                <span><small>{isBatch ? 'Stop ' + (i + 1) + ' · ' + stopLabel(d) : 'Deliver to'}</small><br />{place(d)}</span>
              </div>
            ))}
          </div>
          <div className="rjob__stats">
            <div><small>To pickup</small>{task.roadKm != null ? Number(task.roadKm).toFixed(1) + ' km · ' + Math.round(Number(task.roadMinutes ?? 0)) + ' min' : '—'}</div>
            <div><small>Trip</small>{km > 0 ? km.toFixed(1) + ' km' : '—'}</div>
          </div>
          {hasPin && (
            <a className="m3-link rjob__nav" target="_blank" rel="noopener noreferrer"
              href={`https://www.google.com/maps/dir/?api=1&destination=${task.pickup_lat},${task.pickup_lng}`}>Navigate to pickup</a>
          )}
          <M3Button type="button" className="rider-primary rjob__accept" disabled={blocked} onClick={onAccept}>{label}</M3Button>
        </div>
      )}
    </article>
  );
}

export function RiderJobList({ tasks, approved, hasActive, onAccept, renderMap }: Props) {
  const [accepting, setAccepting] = useState<string | null>(null);
  async function accept(key: string, task: any) {
    setAccepting(key);
    try { await onAccept(task); } finally { setAccepting(null); }
  }
  return (
    <div className="rjob-list">
      {tasks.map((task, idx) => {
        const key = String(task.task_key ?? task.order_id ?? task.batch_id ?? idx);
        return (
          <JobCard key={key} task={task} approved={approved} hasActive={hasActive}
            accepting={accepting === key} anyAccepting={accepting !== null}
            onAccept={() => void accept(key, task)} renderMap={renderMap} />
        );
      })}
    </div>
  );
}
