import { useState } from 'react';
import { M3Button } from './components/ui/M3Components';
import { translateAdmin } from './admin-i18n';
import { translateCell, translateHeader } from './admin-i18n-extra';

type Row = Record<string, unknown>;
const firstKey = (r: Row, keys: string[]) => keys.find(k => r[k] !== null && r[k] !== undefined && r[k] !== '') || '';

export function AdminDirectoryList({ data, language }: { data: Row[]; language: 'en' | 'ar' }) {
  const [count, setCount] = useState(20);
  const [open, setOpen] = useState<string | null>(null);
  const t = (x: string) => translateAdmin(x, language);
  if (!data.length) return <p className="admin-muted">{t('No records found for this filter.')}</p>;
  return (
    <div className="aud-list">
      <p className="admin-muted">{data.length} {t('records')}</p>
      {data.slice(0, count).map((r, i) => {
        const id = String(r.user_id ?? r.id ?? i);
        const nk = firstKey(r, ['business_name', 'full_name', 'name', 'display_name']);
        const numk = firstKey(r, ['vendor_number', 'rider_number', 'number']);
        const kk = firstKey(r, ['kind', 'user_type', 'role', 'account_type']);
        const sk = firstKey(r, ['account_status', 'verification_status', 'status']);
        const used = new Set([nk, numk, kk, sk]);
        const isOpen = open === id;
        const sub = [numk ? String(r[numk]) : '', kk ? translateCell(kk, r[kk], language) : ''].filter(Boolean).join(' · ');
        return (
          <article className="aud-row" key={id}>
            <button type="button" className="aud-head" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : id)}>
              <span className="aud-main">
                <strong>{nk ? String(r[nk]) : '—'}</strong>
                {sub && <span>{sub}</span>}
              </span>
              {sk && <span className={'vas-chip vas-chip--' + String(r[sk]).toLowerCase().replace(/\s+/g, '_')}>{translateCell(sk, r[sk], language)}</span>}
            </button>
            {isOpen && (
              <dl className="aud-details" style={{ padding: '0 16px 16px' }}>
                {Object.entries(r)
                  .filter(([k, v]) => !used.has(k) && !k.endsWith('_id') && k !== 'id' && v !== null && v !== undefined && v !== '')
                  .map(([k, v]) => (
                    <div key={k}><dt>{translateHeader(k, language)}</dt><dd>{translateCell(k, v, language)}</dd></div>
                  ))}
              </dl>
            )}
          </article>
        );
      })}
      {count < data.length && (
        <M3Button type="button" variant="outlined" onClick={() => setCount(c => c + 20)}>
          {t('Load more')} ({data.length - count} {t('remaining')})
        </M3Button>
      )}
    </div>
  );
}
