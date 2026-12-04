/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useMemo, useState } from 'react';
import { supabase } from './lib/supabase';
import { M3Button } from './components/ui/M3Components';
import { translateAdmin } from './admin-i18n';

type Row = Record<string, unknown>;

const ACTIONS: Record<string, string> = {
  'vendor_order.cancelled': 'Vendor cancelled an order',
  'vendor_order.cancelled_shadow': 'Vendor cancelled an order (charge recorded only)',
  'vendor_order.cancelled_with_charge': 'Vendor cancelled an order with a charge',
  'vendor_wallet.cancellation_charge': 'Cancellation charge applied',
  'payment_account.created': 'Payment account created',
  'vendor_payment.reviewed': 'Vendor payment reviewed',
  'rider_payout_destination.reviewed': 'Rider payout destination reviewed',
  'rider_payout_destination.changed': 'Rider payout destination changed',
  'rider_civil_id_approved': 'Rider Civil ID approved',
  'vendor_account_status_requested': 'Vendor account status change requested',
  'vendor_account_status_approved_and_applied': 'Vendor account status change approved',
  'vendor_account_status_request_rejected': 'Vendor account status request rejected',
  'vendor_contact_verification_updated': 'Vendor contact verification updated',
  'payout_policy_change_requested': 'Payout policy change requested',
  'payout_policy_change_approved_and_applied': 'Payout policy change approved',
  'payout_policy_change_rejected': 'Payout policy change rejected',
  'pricing_parameter_changed': 'Pricing setting changed',
  'rider.location_exception_reviewed': 'Rider GPS exception reviewed',
  'rider.vendor_dispute_reviewed': 'Rider vendor dispute reviewed',
  'rider.emergency_reviewed': 'Rider emergency reviewed',
  'rider.recovery_job_published': 'Replacement Rider task published',
  'rider.return_request_reviewed': 'Rider return request reviewed',
  'rider.vendor_closed_return_instructions_sent': 'Vendor-closed return instructions sent',
};
const TARGETS: Record<string, string> = {
  vendor_payment: 'Vendor payment', payment_account: 'Payment account', vendor_profiles: 'Vendor profile',
  vendor: 'Vendor', rider: 'Rider', order: 'Order', rabta_payout_policy_requests: 'Payout policy request',
  rabta_pricing_params: 'Pricing setting',
  rider_location_exception_request: 'Rider GPS exception', rider_vendor_dispute_request: 'Rider vendor dispute',
  rider_emergency_request: 'Rider emergency', rider_recovery_job: 'Rider recovery job',
  rider_return_request: 'Rider return request',
};
const nice = (s: string) => s.replace(/[._]/g, ' ').replace(/^./, c => c.toUpperCase());
const actionLabel = (a: unknown) => ACTIONS[String(a)] || nice(String(a ?? 'event'));
const targetLabel = (a: unknown) => (a ? TARGETS[String(a)] || nice(String(a)) : '');
const when = (v: unknown, lang: string) => {
  const d = new Date(String(v));
  return isNaN(d.getTime()) ? '—' : d.toLocaleString(lang === 'ar' ? 'ar-KW-u-nu-latn' : undefined);
};
const short = (id: unknown) => (id ? String(id).slice(0, 8) + '…' : '—');
const flat = (v: unknown, p = ''): [string, string][] => {
  if (v === null || v === undefined || v === '') return [];
  if (typeof v === 'object' && !Array.isArray(v)) return Object.entries(v as Row).flatMap(([k, x]) => flat(x, p ? p + ' ' + k : k));
  return [[p || 'value', Array.isArray(v) ? JSON.stringify(v) : String(v)]];
};
const KNOWN = new Set(['before', 'after', 'reason', 'note', 'requested_by', 'approval_authority', 'request_id']);

export function AdminAuditList({ data, search, filter, language }: { data: Row[]; search: string; filter: string; language: 'en' | 'ar' }) {
  const lang = language;
  const t = (x: string) => translateAdmin(x, lang);
  const [count, setCount] = useState(20);
  const [open, setOpen] = useState<number | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [orders, setOrders] = useState<Record<string, string>>({});

  useEffect(() => {
    let alive = true;
    (async () => {
      const m: Record<string, string> = {};
      const o: Record<string, string> = {};
      try {
        const s = await supabase.rpc('rabta_admin_list_staff');
        ((s.data ?? []) as any[]).forEach(x => { if (x.user_id) m[String(x.user_id)] = String(x.full_name || x.role_key || ''); });
      } catch { /* names are optional */ }
      try {
        const p = await supabase.rpc('rabta_admin_list_people', { p_search: null, p_kind: null });
        ((p.data ?? []) as any[]).forEach(x => { if (x.user_id) m[String(x.user_id)] = String(x.business_name || x.full_name || ''); });
      } catch { /* names are optional */ }
      try {
        const q = await supabase.rpc('rabta_admin_list_operations', { p_status: null, p_limit: 150 });
        ((q.data ?? []) as any[]).forEach(x => { if (x.id) o[String(x.id)] = String(x.order_number || ''); });
      } catch { /* numbers are optional */ }
      if (alive) { setNames(m); setOrders(o); }
    })();
    return () => { alive = false; };
  }, []);

  const who = (id: unknown) => (id && names[String(id)]) || short(id);
  const targetName = (id: unknown) => (id ? names[String(id)] || orders[String(id)] || '' : '');
  const enriched = useMemo(() => data.map(r => ({ r, actor: who(r.actor_id), target: targetName(r.target_id) })), [data, names, orders]);
  const list = useMemo(() => {
    const q = search.trim().toLowerCase();
    const f = filter.replace(/_/g, ' ');
    return enriched.filter(({ r, actor, target }) => {
      const hay = (JSON.stringify(r) + ' ' + actionLabel(r.action) + ' ' + actor + ' ' + target).toLowerCase();
      return (!q || hay.includes(q)) && (filter === 'all' || hay.includes(filter) || hay.includes(f));
    });
  }, [enriched, search, filter]);

  return (
    <div className="aud-list">
      <p className="admin-muted">{list.length} {t('records')}</p>
      {!list.length && <p className="admin-muted">{t('No records found for this filter.')}</p>}
      {list.slice(0, count).map(({ r, actor, target }, i) => {
        const d = (r.details && typeof r.details === 'object' && !Array.isArray(r.details) ? r.details : {}) as Row;
        const result = ['result', 'outcome', 'status', 'decision'].map(k => d[k]).find(v => typeof v === 'string' && v);
        const isOpen = open === i;
        const sub = targetLabel(r.target_type) + (target ? ' · ' + target : '');
        const summary: [string, string][] = [
          [t('Done by'), actor],
          [t('Affected'), sub || '—'],
          ...(d.order_id ? [[t('Related order'), orders[String(d.order_id)] || short(d.order_id)] as [string, string]] : []),
        ];
        if (d.before !== undefined || d.after !== undefined) summary.push([t('Change'), t(nice(String(d.before ?? '—'))) + ' → ' + t(nice(String(d.after ?? '—')))]);
        if (d.reason) summary.push([t('Reason'), String(d.reason)]);
        if (d.note) summary.push([t('Note'), String(d.note)]);
        if (d.requested_by) summary.push([t('Requested by'), who(d.requested_by)]);
        if (d.approval_authority) summary.push([t('Approved under'), t(nice(String(d.approval_authority))) + ' ' + t('authority')]);
        summary.push([t('Date and time'), when(r.created_at, lang)]);
        const rest = Object.fromEntries(Object.entries(d).filter(([k]) => !KNOWN.has(k) && !k.endsWith('_id') && k !== 'vendor_user_id'));
        flat(rest).forEach(([k, v]) => summary.push([t(nice(k)), v]));
        const tech: [string, string][] = [
          [t('Record ID'), String(r.id ?? '—')],
          [t('Actor ID'), String(r.actor_id ?? '—')],
          [t('Target ID'), String(r.target_id ?? '—')],
          [t('Request ID'), String(d.request_id ?? '—')],
        ];
        return (
          <article className="aud-row" key={String(r.id ?? i)}>
            <button type="button" className="aud-head" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : i)}>
              <span className="aud-main">
                <strong>{actionLabel(r.action)}</strong>
                <span>{sub}</span>
              </span>
              <span className="aud-meta"><span>{t('By')} {actor}</span><span>{when(r.created_at, lang)}</span></span>
              {result && <span className="aud-chip">{String(result)}</span>}
            </button>
            {isOpen && (
              <div className="aud-body">
                <dl className="aud-details">
                  {summary.map(([k, v], j) => <div key={j}><dt>{k}</dt><dd>{v}</dd></div>)}
                </dl>
                <details className="aud-tech">
                  <summary>{t('Technical references')}</summary>
                  <dl className="aud-details">
                    {tech.map(([k, v], j) => <div key={j}><dt>{k}</dt><dd>{v}</dd></div>)}
                  </dl>
                </details>
              </div>
            )}
          </article>
        );
      })}
      {count < list.length && (
        <M3Button type="button" variant="outlined" onClick={() => setCount(c => c + 20)}>
          {t('Load more')} ({list.length - count} {t('remaining')})
        </M3Button>
      )}
    </div>
  );
}
