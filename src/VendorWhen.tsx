/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect } from 'react';
import { M3Pill } from './components/ui/M3RecordCard';

const WINDOWS: [string, string][] = [['08:00', '11:00'], ['11:00', '14:00'], ['14:00', '17:00'], ['17:00', '20:00'], ['21:00', '00:00']];
const kd = (n: unknown) => Number(n ?? 0).toFixed(3);
const mins = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const endMin = (t: string) => (mins(t) === 0 ? 1440 : mins(t));

type Props = {
  scheduleType: string; setScheduleType: (v: any) => void;
  scheduledDate: string; setScheduledDate: (v: string) => void;
  selectedWindow: string; setSelectedWindow: (v: string) => void;
  windowPrices: any[] | null;
};

export function VendorWhen(p: Props) {
  const kuwaitNow = new Date(Date.now() + 3 * 3600 * 1000);
  const tomorrow = new Date(kuwaitNow.getTime() + 864e5).toISOString().slice(0, 10);
  const nowMin = kuwaitNow.getUTCHours() * 60 + kuwaitNow.getUTCMinutes();
  const todayLabel = kuwaitNow.toLocaleDateString((document.documentElement.lang === 'ar' ? 'ar-KW-u-nu-latn' : 'en-GB'), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  const expired = (end: string) => p.scheduleType === 'same_day' && nowMin >= endMin(end);

  useEffect(() => {
    if (p.scheduleType !== 'same_day') return;
    const [, e] = p.selectedWindow.split('|');
    if (e && expired(e)) {
      const ok = WINDOWS.find(([, end]) => !expired(end));
      if (ok) p.setSelectedWindow(`${ok[0]}|${ok[1]}`);
    }
  }, [p.scheduleType]);

  const tiles: [string, string, string][] = [
    ['instant', 'Now', 'A rider heads out straight away'],
    ['same_day', 'Today', 'Choose a time window today'],
    ['scheduled', 'Later', 'Pick another day'],
  ];
  const choose = (v: string) => {
    p.setScheduleType(v);
    if (v === 'scheduled' && !p.scheduledDate) p.setScheduledDate(tomorrow);
  };

  return (
    <section className="vendor-card vendor-when">
      <h3>When should it be delivered?</h3>
      <div className="vendor-tiles vendor-tiles--3" role="radiogroup" aria-label="Delivery speed">
        {tiles.map(([v, title, hint]) => (
          <button key={v} type="button" role="radio" aria-checked={p.scheduleType === v}
            className={`vendor-tile${p.scheduleType === v ? ' is-active' : ''}`} onClick={() => choose(v)}>
            <span className="vendor-tile__text"><strong>{title}</strong><small>{hint}</small></span>
          </button>
        ))}
      </div>

      {p.scheduleType === 'instant' && <p className="vendor-hint">Urgent request. A small urgency bonus is included in the price.</p>}
      {p.scheduleType === 'same_day' && <p className="vendor-hint">Delivery today, {todayLabel}.</p>}
      {p.scheduleType === 'scheduled' && (
        <label className="vendor-field">
          <span>Delivery date</span>
          <input type="date" min={tomorrow} value={p.scheduledDate} onChange={e => p.setScheduledDate(e.target.value)} />
        </label>
      )}

      {p.scheduleType !== 'instant' && (
        <div className="vendor-when__windows">
          <span className="vendor-label">Pick a time window</span>
          <div className="vendor-windows">
            {WINDOWS.map(([s, e]) => {
              const value = `${s}|${e}`;
              const gone = expired(e);
              const price = p.windowPrices?.find((w: any) => String(w.window_start).slice(0, 5) === s);
              return (
                <button key={value} type="button" disabled={gone} aria-pressed={p.selectedWindow === value}
                  className={`vendor-window${p.selectedWindow === value ? ' is-selected' : ''}`} onClick={() => p.setSelectedWindow(value)}>
                  <span>{s}–{e}{gone ? <small>Time has passed</small> : price ? <small>{kd(price.vendor_total)} KWD</small> : null}</span>
                  {!gone && price?.cheapest ? <M3Pill tone="success">Cheapest</M3Pill>
                    : !gone && price && Number(price.time_factor) >= 1.25 ? <M3Pill tone="attention">Busy</M3Pill> : null}
                </button>
              );
            })}
          </div>
          {!p.windowPrices && <p className="vendor-hint">Prices appear once you pin the delivery spot on the map.</p>}
        </div>
      )}
    </section>
  );
}
