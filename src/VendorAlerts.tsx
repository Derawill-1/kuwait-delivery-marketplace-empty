/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useState } from 'react';
import { supabase } from './lib/supabase';

const ago = (iso: string) => {
  const s = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return m + ' min ago';
  const h = Math.round(m / 60);
  if (h < 24) return h + ' h ago';
  return new Date(iso).toLocaleDateString((document.documentElement.lang === 'ar' ? 'ar-KW-u-nu-latn' : 'en-GB'), { day: 'numeric', month: 'short' });
};

type Props = { onGo: (section: string) => void; onChanged: () => void };

export function VendorAlerts({ onGo, onChanged }: Props) {
  const [items, setItems] = useState<any[] | null>(null);
  const [error, setError] = useState('');
  async function load() {
    const r = await supabase.rpc('my_notifications', { p_limit: 50 });
    if (r.error) setError(r.error.message); else { setError(''); setItems(r.data as any[]); }
  }
  useEffect(() => { void load(); }, []);
  async function open(n: any) {
    if (!n.read_at) { await supabase.rpc('mark_notifications_read', { p_ids: [n.id] }); onChanged(); void load(); }
    if (n.link_section) onGo(n.link_section);
  }
  async function readAll() {
    await supabase.rpc('mark_notifications_read', { p_ids: null });
    onChanged(); void load();
  }
  const unread = (items || []).filter(i => !i.read_at).length;
  return (
    <div className="vendor-alerts">
      <div className="vendor-alerts__head">
        <p className="vendor-section-description">News about your account and deliveries.</p>
        {unread > 0 && <button type="button" className="vendor-linkbtn" onClick={readAll}>Mark all as read</button>}
      </div>
      {error && <div className="vendor-error">{error}</div>}
      {items && items.length === 0 && <p className="vendor-empty">No alerts yet. Updates about your deliveries will show up here.</p>}
      {(items || []).map(n => (
        <button key={n.id} type="button" className={`vendor-alert${n.read_at ? '' : ' is-unread'}`} onClick={() => open(n)}>
          <span className="vendor-alert__dot" aria-hidden="true" />
          <span className="vendor-alert__main">
            <strong>{n.title}</strong>
            {n.body ? <span>{n.body}</span> : null}
            <small>{ago(n.created_at)}</small>
          </span>
        </button>
      ))}
    </div>
  );
}
