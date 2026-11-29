import { useState } from 'react';
import { supabase } from './lib/supabase';
import { M3Button } from './components/ui/M3Components';

type Preview = Record<string, number | boolean>;
const confirmationPhrase = 'RESET VENDOR AND RIDER TEST DATA';
const labels: Record<string,string> = {
  vendors:'Vendor profiles', riders:'Rider profiles', orders:'Orders (including delivered)',
  tasks:'Rider tasks', delivered_orders:'Delivered orders', earnings:'Rider earnings',
  vendor_wallet_transactions:'Vendor wallet transactions', vendor_payments:'Vendor payment records',
  notifications:'Notifications', admin_accounts_preserved:'Active admin accounts preserved'
};

export default function AdminTestDataReset() {
  const [preview,setPreview] = useState<Preview|null>(null);
  const [phrase,setPhrase] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  async function loadPreview() {
    setBusy(true); setError(''); setNotice('');
    const {data,error:e} = await supabase.rpc('rabta_admin_test_reset_preview');
    if(e) setError(e.message); else setPreview(data as Preview);
    setBusy(false);
  }
  async function reset() {
    if(phrase !== confirmationPhrase) return;
    setBusy(true); setError(''); setNotice('');
    const {data,error:e} = await supabase.rpc('rabta_admin_reset_test_accounts',{p_confirmation:phrase});
    if(e) setError(e.message);
    else { setNotice('Reset completed. Auth identities and administrator access were preserved.'); setPreview(data as Preview); setPhrase(''); }
    setBusy(false);
  }
  return <section className="admin-panel">
    <h2>Test account reset</h2>
    <p className="admin-muted">Owner-only maintenance. Preview the scope before removing vendor/rider profiles and linked test operations, including delivered-order history and financial test records. Auth users and all administrator roles/permissions are preserved. Admin audit history is retained.</p>
    {error && <div className="admin-error">{error}</div>}
    {notice && <div className="admin-success">{notice}</div>}
    <M3Button className="admin-secondary" disabled={busy} onClick={()=>void loadPreview()}>{busy?'Please wait…':'Preview reset scope'}</M3Button>
    {preview && <div className="admin-reset-preview">
      <h3>Records in reset scope</h3>
      <dl>{Object.entries(preview).map(([key,value])=><div key={key}><dt>{labels[key]??key.replaceAll('_',' ')}</dt><dd>{String(value)}</dd></div>)}</dl>
      <p className="admin-footnote">This removes application profiles and linked operational/financial test records. It does not delete Auth identities, administrator accounts, roles, permissions, or the audit trail.</p>
      <label htmlFor="reset-confirmation">Type exactly: {confirmationPhrase}</label>
      <input id="reset-confirmation" value={phrase} onChange={e=>setPhrase(e.target.value)} autoComplete="off" />
      <M3Button className="admin-button danger" disabled={busy || phrase!==confirmationPhrase} onClick={()=>void reset()}>Permanently reset vendor and rider test data</M3Button>
    </div>}
  </section>;
}
