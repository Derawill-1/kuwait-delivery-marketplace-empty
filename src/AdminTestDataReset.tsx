import { useEffect, useState } from 'react';
import { supabase } from './lib/supabase';
import { M3Button } from './components/ui/M3Components';

type Preview = Record<string, number | boolean>;
const confirmationPhrase = 'RESET RABTA TEST ENVIRONMENT';
const labels: Record<string,string> = {
  owner_login_preserved:'Owner login preserved',other_auth_identities_to_delete:'Other Auth logins to delete',rider_private_documents:'Private rider documents',
  vendor_profiles:'Vendor profiles',rider_profiles:'Rider profiles',delivery_orders:'Delivery orders',
  delivery_batches:'Delivery batches',rider_tasks:'Rider tasks',vendor_wallets:'Vendor wallets',
  vendor_wallet_transactions:'Wallet transactions',vendor_payments:'Vendor payment records',
  rider_earnings:'Rider earnings',rider_payouts:'Rider payouts',api_accounts:'Vendor API accounts',
  api_credentials:'API credentials',api_ledger:'API ledger',api_topups:'API top-ups',api_webhooks:'API webhooks',
  audit_history:'Audit history selected for deletion',audit_history_preserved:'Audit history preserved',automation_history:'Automation history',compliance_incidents:'Compliance incidents',
  support_cases:'Support cases',vendor_status_requests:'Vendor status requests',admin_staff_to_remove:'Other Admin staff'
};
export default function AdminTestDataReset() {
  const [preview,setPreview] = useState<Preview|null>(null);
  const [phrase,setPhrase] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [result,setResult] = useState<any>(null);
  useEffect(()=>{if(!notice)return;const t=window.setTimeout(()=>setNotice(''),6000);return()=>window.clearTimeout(t)},[notice]);
  useEffect(()=>{if(!error)return;const t=window.setTimeout(()=>setError(''),8000);return()=>window.clearTimeout(t)},[error]);
  async function loadPreview() {
    setBusy(true); setError(''); setNotice(''); setResult(null);
    const {data,error:e} = await supabase.rpc('rabta_admin_test_reset_preview');
    if(e) setError(e.message); else setPreview(data as Preview);
    setBusy(false);
  }
  async function reset() {
    if(phrase !== confirmationPhrase) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const {data,error:e} = await supabase.functions.invoke('owner-environment-reset',{body:{confirmation:confirmationPhrase}});
      if(e) {
        let detail = e.message || 'Environment reset failed.';
        try {
          const response = (e as { context?: Response }).context;
          const payload = response ? await response.clone().json() as { error?: string } : null;
          if (payload?.error) detail = payload.error;
        } catch { /* Keep the original error when no structured response is available. */ }
        throw new Error(detail);
      }
      if(data?.error) throw new Error(String(data.error));
      setResult(data);setPreview(null);setPhrase('');
      setNotice('Fresh environment reset completed. The Platform Owner login and platform configuration were preserved.');
    } catch(e) { setError(e instanceof Error?e.message:String(e)); }
    finally { setBusy(false); }
  }
  return <section className="admin-panel">
    <h2>Fresh test environment</h2>
    <p className="admin-muted">Owner-only destructive reset. Removes all non-Owner Auth identities, Rider and Vendor profiles, orders, finance, operations, compliance and automation test records, plus private rider documents. Preserves the Platform Owner login, owner role, admin roles, complete audit history, platform settings, payment receiving accounts, pricing and payout configuration, and rider help content.</p>
    {error && <div className="admin-error">{error}</div>}
    {notice && <div className="admin-success">{notice}</div>}
    {result&&<div className="admin-success"><strong>Reset report</strong><p>Non-owner logins removed: {result.auth_users_removed??0}</p><p>Private rider documents removed: {result.private_documents_removed??0}</p><p>Database removal report: {JSON.stringify(result.database?.financial_and_operational_records_removed??{})}</p></div>}
    <M3Button className="admin-secondary" disabled={busy} onClick={()=>void loadPreview()}>{busy?'Please wait…':'Preview full reset scope'}</M3Button>
    {preview && <div className="admin-reset-preview">
      <h3>Records scheduled for removal</h3>
      <dl>{Object.entries(preview).map(([key,value])=><div key={key}><dt>{labels[key]??key.replaceAll('_',' ')}</dt><dd>{String(value)}</dd></div>)}</dl>
      <p className="admin-footnote">The operation also removes files from the private rider-document bucket. It preserves the Owner login and configuration listed above. This action cannot be undone.</p>
      <label htmlFor="reset-confirmation">Type exactly: {confirmationPhrase}</label>
      <input id="reset-confirmation" value={phrase} onChange={e=>setPhrase(e.target.value)} autoComplete="off" />
      <M3Button className="admin-button danger" disabled={busy || phrase!==confirmationPhrase} onClick={()=>void reset()}>{busy?'Resetting…':'Permanently reset the environment'}</M3Button>
    </div>}
  </section>;
}
