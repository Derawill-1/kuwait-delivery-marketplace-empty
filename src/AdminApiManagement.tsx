import {useCallback,useEffect,useState} from "react";
import {supabase} from "./lib/supabase";
import {M3Button} from "./components/ui/M3Components";
type A={vendor_user_id:string;status:string;available_balance:number;reserved_balance:number};
type V={user_id:string;business_name:string|null;vendor_number:string};
export default function AdminApiManagement({permissions=[]}:{permissions?:string[]}){
 const can=(p:string)=>permissions.includes("*")||permissions.includes(p);
 const [accounts,setAccounts]=useState<A[]>([]),[vendors,setVendors]=useState<V[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const refresh=useCallback(async()=>{setBusy(true);setError("");const {data,error:e}=await supabase.functions.invoke("vendor-api",{body:{action:"admin_list"}});if(e||data?.error){setError(data?.error?.message??e?.message??"Unable to load API management.");setBusy(false);return;}setAccounts(data.accounts??[]);setVendors(data.vendors??[]);setBusy(false);},[]);
 useEffect(()=>{void refresh()},[refresh]);
 useEffect(()=>{if(!notice)return;const t=window.setTimeout(()=>setNotice(""),5000);return()=>window.clearTimeout(t);},[notice]);
 useEffect(()=>{if(!error)return;const t=window.setTimeout(()=>setError(""),7000);return()=>window.clearTimeout(t);},[error]);
 const act=async(body:Record<string,unknown>,msg:string)=>{setBusy(true);setError("");setNotice("");const {data,error:e}=await supabase.functions.invoke("vendor-api",{body});if(e||data?.error){setError(data?.error?.message??e?.message??"Action failed.");setBusy(false);return;}setNotice(msg);await refresh();};
 const name=(id:string)=>vendors.find(v=>v.user_id===id)?.business_name||vendors.find(v=>v.user_id===id)?.vendor_number||id.slice(0,8);
 return <div className="admin-panel" style={{display:"grid",gap:18}}>
  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}><div><h2>Vendor API integrations</h2><p className="admin-muted">Review vendor access requests and manage API credentials.</p></div><M3Button className="admin-secondary" disabled={busy} onClick={()=>void refresh()}>Refresh</M3Button></div>
  {error&&<div className="admin-error">{error}</div>}{notice&&<div className="admin-success">{notice}</div>}
  <div className="admin-table-wrap"><table><thead><tr><th>Vendor</th><th>Status</th><th>Actions</th></tr></thead><tbody>{accounts.map(a=><tr key={a.vendor_user_id}><td>{name(a.vendor_user_id)}</td><td>{a.status}</td><td style={{display:"flex",gap:6,flexWrap:"wrap"}}>{can("vendors.manage")&&a.status!=="active"&&<M3Button disabled={busy} onClick={()=>void act({action:"admin_set_status",vendor_user_id:a.vendor_user_id,status:"active"},"API access approved.")}>Approve</M3Button>}{can("vendors.manage")&&a.status==="active"&&<M3Button className="danger" disabled={busy} onClick={()=>void act({action:"admin_set_status",vendor_user_id:a.vendor_user_id,status:"suspended"},"Integration suspended; active keys revoked.")}>Suspend</M3Button>}{can("vendors.manage")&&a.status!=="revoked"&&<M3Button className="danger" disabled={busy} onClick={()=>void act({action:"admin_set_status",vendor_user_id:a.vendor_user_id,status:"revoked"},"Integration revoked.")}>Revoke</M3Button>}</td></tr>)}{!accounts.length&&<tr><td colSpan={3}>No vendor API applications yet.</td></tr>}</tbody></table></div>
  <p className="admin-muted">Upfront API wallet top-ups are disabled. API order intake and checkout-based billing remain inactive until the e-commerce payment flow, order reservation and signed webhook processing are completed.</p>
 </div>;
}
