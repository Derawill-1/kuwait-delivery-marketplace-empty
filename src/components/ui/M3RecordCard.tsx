import { useState } from 'react';
import type { ReactNode } from 'react';
import { M3Chevron } from './M3Chevron';

export type Tone = 'neutral' | 'attention' | 'success' | 'danger';

export function statusTone(status: string): Tone {
  const v = String(status || '').toLowerCase().replace(/[\s-]+/g, '_');
  if (/^(delivered|completed|approved|active|verified|paid|confirmed|resolved|applied)$/.test(v)) return 'success';
  if (/^(cancelled|canceled|rejected|failed|suspended|expired|unreachable|disputed)$/.test(v)) return 'danger';
  if (/^(pending|pending_review|open|in_progress|awaiting|investigating|resubmission_requested|assigned|instant)$/.test(v)) return 'attention';
  return 'neutral';
}

export function M3Pill({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`m3-pill m3-pill--${tone}`}><i aria-hidden="true" />{children}</span>;
}

type Props = {
  title: ReactNode;
  subtitle?: ReactNode;
  status?: ReactNode;
  children?: ReactNode;
  compact?: boolean;
  defaultOpen?: boolean;
  className?: string;
};

export function M3RecordCard({ title, subtitle, status, children, compact = false, defaultOpen = false, className = '' }: Props) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <article className={`m3-record${compact ? ' m3-record--compact' : ''}${open ? ' is-open' : ''} ${className}`.trim()}>
      <button type="button" className="m3-record__head" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <span className="m3-record__main">
          <span className="m3-record__title">{title}</span>
          {subtitle ? <span className="m3-record__sub">{subtitle}</span> : null}
        </span>
        <span className="m3-record__end">
          {status}
          <M3Chevron open={open} />
        </span>
      </button>
      {open && <div className="m3-record__body">{children}</div>}
    </article>
  );
}
