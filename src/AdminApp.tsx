import { useAutoTranslate } from './lib/autoTranslate';
import { AdminDirectoryList } from './AdminDirectoryList';
import { M3PasswordInput } from './components/ui/M3PasswordInput';
import { translateHeader, translateCell } from './admin-i18n-extra';
import { AdminAuditList } from './AdminAuditList';
import { M3Button } from './components/ui/M3Components';
import AdminPricing from './AdminPricing';
import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { supabase } from './lib/supabase'
import { translateAdmin } from './admin-i18n'
import LanguageToggle from './LanguageToggle'
import './AdminApp.css'
import AdminPayouts from './AdminPayouts'
import AdminOutstandingCharges from "./AdminOutstandingCharges";
import AdminVerification from './AdminVerification'
import AdminVendorAccountStatus from './AdminVendorAccountStatus'
import AdminTestDataReset from './AdminTestDataReset'
import AdminRiderHelp from './AdminRiderHelp'
import AdminApiManagement from './AdminApiManagement'

type Staff = { user_id: string; full_name: string; role_key: string; is_active: boolean }
type Role = { role_name: string; permissions: string[] }
type Row = Record<string, unknown>
type Section = 'Overview'|'Operations'|'Customer care'|'Rider help & training'|'Finance'|'Riders and vendors'|'API Management'|'Compliance and safety'|'Automation Centre'|'System settings'|'Staff and permissions'|'Audit history'|'Test data reset'|'Account'
const sections: Section[]=['Overview','Operations','Customer care','Rider help & training','Finance','Riders and vendors','API Management','Compliance and safety','Automation Centre','System settings','Staff and permissions','Audit history','Test data reset','Account']
const money=(v:unknown)=>`${Number(v??0).toFixed(3)} KWD`
const err=(e:unknown)=>e instanceof Error?e.message:String(e??'The request could not be completed.')

export default function AdminApp(){
 const [language,setLanguage]=useState<"en"|"ar">(()=>{
  const saved=localStorage.getItem('rabta-language');
  return saved==='ar'?'ar':'en';
 });
 const isArabic=language==='ar';
 const [darkMode,setDarkMode]=useState(()=>localStorage.getItem('rabta-theme')==='dark');
 useAutoTranslate(language);
 useEffect(()=>{localStorage.setItem('rabta-theme',darkMode?'dark':'light')},[darkMode]);
 const adminLabels:Record<string,string>=isArabic?{
  'Overview':'نظرة عامة','Operations':'العمليات','Customer care':'خدمة العملاء','Rider help & training':'مساعدة السائق والتدريب',
  'Finance':'المالية','Riders and vendors':'السائقون والمتاجر',
  'Compliance and safety':'الامتثال والسلامة','Automation Centre':'مركز الأتمتة',
  'System settings':'إعدادات النظام','Staff and permissions':'الموظفون والصلاحيات',
  'Audit history':'سجل التدقيق','WORKSPACE':'مساحة العمل',
  'ADMINISTRATOR WORKSPACE':'مساحة عمل الإدارة','ADMINISTRATION':'الإدارة',
  'Sign out':'تسجيل الخروج','Refresh':'تحديث','Search records':'البحث في السجلات',
  'All statuses / types':'كل الحالات / الأنواع','Actions':'الإجراءات',
  'No records found for this filter.':'لا توجد سجلات لهذا المرشح',
  'Administrator login':'تسجيل دخول المسؤول','Email address':'البريد الإلكتروني',
  'Password':'كلمة المرور','Sign in securely':'تسجيل الدخول بأمان',
  'Administrator access denied':'تم رفض دخول المسؤول','Order':'الطلب','Status':'الحالة','Customer':'العميل','Vendor':'المتجر','Rider':'السائق','Rider status':'حالة السائق','Destination':'الوجهة','Distance':'المسافة','ETA':'الوقت المتوقع','Scheduled':'الموعد','Unassigned':'غير معيّن','Not assigned':'غير معيّن','Account preferences':'تفضيلات الحساب','Language':'اللغة','Switch to light mode':'التبديل إلى الوضع الفاتح','Switch to dark mode':'التبديل إلى الوضع الداكن','Authorize once':'تفويض لمرة واحدة','Authorize return':'الموافقة على الإرجاع','Call Vendor':'اتصل بالمتجر','Approve':'موافقة','Reject - false claim (3 days)':'رفض - بلاغ كاذب (3 أيام)','Reject - vendor-confirmed false claim (3 days)':'رفض بعد تأكيد المتجر أن البلاغ كاذب (3 أيام)','Open Rider location':'فتح موقع السائق','Replacement recovery pending':'بانتظار تجهيز مهمة الاستبدال','Extra minutes':'دقائق إضافية','Allow extra time':'السماح بوقت إضافي','Request replacement rider':'طلب سائق بديل','Original approved Rider earning':'أجر السائق الأصلي المعتمد','Original Rider share':'حصة السائق الأصلي','Replacement Rider share':'حصة السائق البديل','Publish recovery task':'نشر مهمة الاستبدال','Send instructions & resume':'إرسال التعليمات واستئناف المهمة','Send instructions & keep paused':'إرسال التعليمات مع إبقاء المهمة متوقفة','Combined shares must not exceed the original approved earning; the original Rider share must be smaller.':'يجب ألا يتجاوز مجموع الحصتين الأجر الأصلي المعتمد، ويجب أن تكون حصة السائق الأصلي أقل.'
 }:{ };
 const adminText=(value:string)=>adminLabels[value]??translateAdmin(value,language);
 const headerText=(k:string)=>translateHeader(k,language);
 const cellText=(k:string,v:unknown)=>translateCell(k,v,language);
 useEffect(()=>{
  localStorage.setItem('rabta-language',language);
  document.documentElement.lang=language;
  document.documentElement.dir=isArabic?'rtl':'ltr';
 },[language,isArabic]);
 const [userId,setUserId]=useState<string|null>(null),[authReady,setAuthReady]=useState(false),[checking,setChecking]=useState(false)
 const [staff,setStaff]=useState<Staff|null>(null),[role,setRole]=useState<Role|null>(null),[denied,setDenied]=useState(false)
 const [email,setEmail]=useState(''),[password,setPassword]=useState(''),[loading,setLoading]=useState(false)
 const [section,setSection]=useState<Section>(() => {
  const saved = localStorage.getItem('rabta-admin-section');
  return saved && sections.includes(saved as Section)
    ? saved as Section
    : 'Overview';
 }),[rows,setRows]=useState<Row[]>([]),[metrics,setMetrics]=useState<Record<string,number>>({})
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[filter,setFilter]=useState('all'),[search,setSearch]=useState(''),[reviewNote,setReviewNote]=useState('')
 const seenSupportCaseIds=useRef<Set<string>|null>(null)
 const [emergencyExtraMinutes,setEmergencyExtraMinutes]=useState('')
 const [recoveryOriginalShare,setRecoveryOriginalShare]=useState('')
 const [recoveryReplacementShare,setRecoveryReplacementShare]=useState('')
 useEffect(()=>{if(!notice)return;const t=window.setTimeout(()=>setNotice(''),5000);return()=>window.clearTimeout(t)},[notice]);
 useEffect(()=>{if(!error)return;const t=window.setTimeout(()=>setError(''),7000);return()=>window.clearTimeout(t)},[error]);
 const [payment,setPayment]=useState({label:'RABTA receiving account',holder:'',bank:'',iban:'',wamd:'',instructions:''})
 const [caseForm,setCaseForm]=useState({category:'delivery',priority:'normal',subject:'',description:''})
 const [incidentForm,setIncidentForm]=useState({category:'safety',severity:'medium',description:''})
 const [staffForm,setStaffForm]=useState({user_id:'',full_name:'',role_key:'customer_care'})
 const [settingValues,setSettingValues]=useState({pickup_handling_minutes:'5',customer_handover_minutes:'5'})
 const permissions=role?.permissions??[];const can=(p:string)=>permissions.includes('*')||permissions.includes(p)
 const visible=useMemo(()=>sections.filter(s=>s==='Account'?true:s==='Overview'?can('dashboard.view'):s==='Operations'?can('orders.view')||can('tasks.manage'):s==='Customer care'?can('support.view')||can('disputes.view'):s==='Rider help & training'?can('support.view')||can('support.manage')||can('settings.view'):s==='Finance'?can('finance.view')||can('vendor_payments.view')||can('wallets.view')||can('payouts.view')||can('payment_accounts.view'):s==='Riders and vendors'?can('riders.view')||can('vendors.view'):s==='API Management'?can('vendors.view')||can('vendors.manage')||can('finance.view')||can('finance.manage'):s==='Compliance and safety'?can('incidents.view')||can('disputes.view'):s==='Test data reset'?staff?.role_key==='owner':s==='Automation Centre'?can('dashboard.view'):s==='System settings'?can('settings.view')||can('settings.manage')||can('pricing.view')||can('pricing.manage'):s==='Staff and permissions'?can('staff.view'):can('audit.view')),[permissions,staff?.role_key])
 useEffect(()=>{let alive=true;supabase.auth.getSession().then(({data,error:e})=>{if(!alive)return;if(e)setError(e.message);setUserId(data.session?.user.id??null);setAuthReady(true)});const {data:{subscription}}=supabase.auth.onAuthStateChange((_e,s)=>setUserId(s?.user.id??null));return()=>{alive=false;subscription.unsubscribe()}},[])
 useEffect(()=>{let alive=true;(async()=>{if(!userId){setStaff(null);setRole(null);setDenied(false);return}setChecking(true);setError('');const {data:s,error:e}=await supabase.from('admin_staff').select('user_id,full_name,role_key,is_active').eq('user_id',userId).maybeSingle();if(!alive)return;if(e){setError(e.message);setChecking(false);return}if(!s||!s.is_active){setDenied(true);setStaff(null);setRole(null);setChecking(false);return}setStaff(s as Staff);const {data:r,error:re}=await supabase.from('admin_roles').select('role_name,permissions').eq('role_key',s.role_key).single();if(!alive)return;if(re)setError(re.message);else setRole(r as Role);setChecking(false)})();return()=>{alive=false}},[userId])
 useEffect(()=>{if(visible.length&&!visible.includes(section))setSection(visible[0])},[visible,section])
 useEffect(()=>{localStorage.setItem('rabta-admin-section',section)},[section])
 async function load(target=section,silent=false){if(!silent){setError('');setNotice('');setRows([])}try{
  if(target==='Overview'){const {data,error:e}=await supabase.rpc('rabta_admin_overview');if(e)throw e;const m:Record<string,number>={};(data??[]).forEach((x:{metric_key:string;metric_value:number})=>m[x.metric_key]=Number(x.metric_value));setMetrics(m);return}
  let fn='',args:Record<string,unknown>={}
  if(target==='Operations'){fn='rabta_admin_list_operations';args={p_status:filter==='all'?null:filter,p_limit:150}}
  else if(target==='Customer care'){fn='rabta_admin_list_support_cases';args={p_status:filter==='all'?null:filter,p_limit:150}}
  else if(target==='Compliance and safety'){fn='rabta_admin_list_incidents';args={p_status:filter==='all'?null:filter,p_limit:150}}
  else if(target==='Riders and vendors'){fn='rabta_admin_list_people';args={p_search:search.trim()||null,p_kind:filter==='all'?null:filter}}
  else if(target==='Automation Centre'){fn='rabta_admin_recent_automation_events';args={p_limit:100}}
  else if(target==='Audit history'){fn='rabta_admin_recent_audit_log';args={p_limit:100}}
  else if(target==='Staff and permissions'){fn='rabta_admin_list_staff';args={}}
  else if(target==='Test data reset'||target==='Account'||target==='Rider help & training'){return}
  else if(target==='System settings'){if(can('settings.view')||can('settings.manage')){const {data,error:e}=await supabase.from('platform_settings').select('setting_key,setting_value,description,updated_at').order('setting_key');if(e)throw e;setRows((data??[]) as Row[])}else{setRows([])}return}
  else if(target==='Finance'){const calls:PromiseLike<Row[]>[]=[];if(can('vendor_payments.view'))calls.push(supabase.rpc('rabta_admin_list_vendor_payments',{p_status:filter==='all'?null:filter}).then(({data,error:e})=>{if(e)throw e;return(data??[]) as Row[]}));if(can('wallets.view'))calls.push(supabase.rpc('rabta_admin_list_vendor_wallets',{p_search:search.trim()||null}).then(({data,error:e})=>{if(e)throw e;return(data??[]) as Row[]}));if(can('payouts.view'))calls.push(supabase.rpc('rabta_admin_list_rider_payout_destinations',{p_status:filter==='all'?null:filter==='pending_review'?'pending':filter==='confirmed'?'verified':filter}).then(({data,error:e})=>{if(e)throw e;return(data??[]) as Row[]}));if(can('payment_accounts.view')||can('payment_accounts.manage'))calls.push(supabase.rpc('rabta_admin_list_payment_accounts').then(({data,error:e})=>{if(e)throw e;return(data??[]) as Row[]}));setRows((await Promise.all(calls)).flat());return}
  else return
  const {data,error:e}=await supabase.rpc(fn,args);if(e)throw e;let list=(data??[]) as Row[];
  if(target==='Customer care'||target==='Compliance and safety'){const ids=Array.from(new Set(list.map(r=>r.order_id).filter((v):v is string=>typeof v==='string')));if(ids.length){const refRes=await supabase.rpc('rabta_admin_order_refs',{p_order_ids:ids});if(!refRes.error&&refRes.data){const refs=new Map((refRes.data as {order_id:string;order_number:string;vendor_order_number:string|null}[]).map(x=>[x.order_id,[x.order_number,x.vendor_order_number].filter(Boolean).join(' · ')]));list=list.map(r=>typeof r.order_id==='string'&&refs.has(r.order_id)?{order_reference:refs.get(r.order_id),...r}:r)}}}
  if(target==='Customer care'){
   const currentIds=new Set(list.map(r=>String(r.id??'')).filter(Boolean))
   if(seenSupportCaseIds.current===null)seenSupportCaseIds.current=currentIds
   else{
    const seen=seenSupportCaseIds.current
    const added=[...currentIds].filter(id=>!seen.has(id)).length
    if(added)setNotice(`${added} new Customer Care case${added===1?'':'s'} received.`)
    seenSupportCaseIds.current=new Set([...seen,...currentIds])
   }
  }
  setRows(list)
 }catch(e){setError(err(e))}}
 useEffect(()=>{if(!userId||!staff||!role)return;const timer=window.setTimeout(()=>void load(section),250);return()=>window.clearTimeout(timer)},[section,userId,staff,role,filter,search])
 useEffect(()=>{
  if(!userId||!staff||!role||section!=='Customer care')return
  const timer=window.setInterval(()=>void load('Customer care',true),15000)
  return()=>window.clearInterval(timer)
 },[section,userId,staff,role,filter,search])
 async function login(e:FormEvent){e.preventDefault();setError('');setLoading(true);const {data,error:e2}=await supabase.auth.signInWithPassword({email:email.trim(),password});if(e2)setError(e2.message);else{setUserId(data.user?.id??null);setPassword('')}setLoading(false)}
 async function logout(){const {error:e}=await supabase.auth.signOut();if(e)setError(e.message);else{setUserId(null);setStaff(null);setRole(null);setDenied(false)}}
 async function call(name:string,args:Record<string,unknown>,success:string):Promise<boolean>{const {error:e}=await supabase.rpc(name,args);if(e){setError(e.message);setNotice('');return false}await load();setNotice(success);return true}
 async function callVendorForDispute(r:Row){const caseId=String(r.id??'');if(!caseId)return;const {data,error:e}=await supabase.rpc('rabta_admin_vendor_dispute_contact',{p_case_id:caseId});if(e){setError(e.message);setNotice('');return}const phone=String(data?.vendor_phone??'').trim();if(!phone){setError('Vendor contact number is unavailable.');return}await load();setNotice('Vendor contact attempt recorded. Opening the phone app.');window.location.href=`tel:${phone}`}
 function openEmergencyLocation(r:Row){try{const data=JSON.parse(String(r.description??'{}'));const url=String(data.current_location_link??'');if(!url.startsWith('https://maps.google.com/?q=')){setError('Current Rider location link is unavailable.');return}window.open(url,'_blank','noopener,noreferrer')}catch{setError('Emergency case location details could not be read.')}}
 function emergencyOriginalEarning(r:Row){try{return Number(JSON.parse(String(r.description??'{}')).original_rider_earning??0)}catch{return 0}}
 async function savePayment(e:FormEvent){e.preventDefault();await call('rabta_admin_save_payment_account',{p_account_label:payment.label,p_account_holder_name:payment.holder,p_bank_name:payment.bank,p_iban:payment.iban,p_wamd_number:payment.wamd,p_payment_instructions:payment.instructions,p_is_active:true},'Receiving account saved.')}
 async function createCase(e:FormEvent){e.preventDefault();if(await call('rabta_admin_upsert_support_case',{p_case_id:null,p_category:caseForm.category,p_priority:caseForm.priority,p_subject:caseForm.subject,p_description:caseForm.description,p_order_id:null,p_vendor_user_id:null,p_rider_user_id:null,p_assigned_to:null},'Support case created.'))setCaseForm({...caseForm,subject:'',description:''})}
 async function createIncident(e:FormEvent){e.preventDefault();if(await call('rabta_admin_create_incident',{p_category:incidentForm.category,p_severity:incidentForm.severity,p_description:incidentForm.description},'Incident recorded.'))setIncidentForm({...incidentForm,description:''})}
 async function assignStaff(e:FormEvent){e.preventDefault();if(await call('rabta_admin_assign_existing_staff',{p_user_id:staffForm.user_id,p_full_name:staffForm.full_name,p_role_key:staffForm.role_key,p_is_active:true},'Existing Auth user assigned to staff role.'))setStaffForm({user_id:'',full_name:'',role_key:'customer_care'})}
 async function saveSetting(key:string){const value=key==='pickup_handling_minutes'?settingValues.pickup_handling_minutes:settingValues.customer_handover_minutes;await call('rabta_admin_update_setting',{p_key:key,p_value:Number(value)},`${key} updated.`)}
 if(!authReady||checking)return <main className="admin-app admin-centered" dir={isArabic?"rtl":"ltr"}><div className="admin-loading"><img className="admin-brand-icon" src="/icons/rabta-master.svg" alt="RABTA Admin" /><p>{adminText("Securing administrator access...")}</p></div></main>
 if(denied)return <main className="admin-app admin-centered" dir={isArabic?"rtl":"ltr"}><section className="admin-auth-card"><img className="admin-brand-icon" src="/icons/rabta-master.svg" alt="RABTA Admin" /><h1>Administrator access denied</h1><p>{adminText("This account is not registered as an active RABTA administrator.")}</p>{error&&<div className="admin-error">{adminText(error)}</div>}<M3Button className="admin-button" onClick={()=>void logout()}>{adminText("Sign out")}</M3Button></section></main>
 if(!userId)return <main className="admin-app admin-centered" dir={isArabic?"rtl":"ltr"}><section className="admin-auth-card"><img className="admin-brand-icon" src="/icons/rabta-admin-192.png" alt="RABTA Admin" /><p className="admin-eyebrow">{adminText("RABTA MANAGEMENT")}</p><h1>{adminText("Administrator login")}</h1><p className="admin-muted">{adminText("Secure access for authorized administrators only.")}</p>{error&&<div className="admin-error">{adminText(error)}</div>}<form onSubmit={login}><label htmlFor="admin-login-email">{adminText("Email address")}</label><input id="admin-login-email" type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} required/><label htmlFor="admin-login-password">{adminText("Password")}</label><M3PasswordInput id="admin-login-password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required/><M3Button type="submit" className="admin-button" disabled={loading}>{loading?'Signing in...':'Sign in securely'}</M3Button></form><p className="admin-footnote">{adminText("Public administrator registration is disabled.")}</p></section></main>
 if(!staff)return <main className="admin-app admin-centered" dir={isArabic?"rtl":"ltr"}><section className="admin-auth-card"><h1>{adminText("Checking administrator account")}</h1>{error&&<div className="admin-error">{adminText(error)}</div>}</section></main>
 const rowAction=(r:Row)=>{
  const id=String(r.id??'');
  const pending=r.status==='open'||r.status==='in_progress';
  if(section==='Customer care'&&id&&pending&&can('support.manage')){
   if(r.subject==='Rider location verification requires Customer Care')return <span className="admin-actions">
    <M3Button onClick={()=>void call('rabta_admin_review_location_exception',{p_case_id:id,p_decision:'authorize_once',p_note:reviewNote||null},'One-time Rider action authorized.')}>{adminText("Authorize once")}</M3Button>
    <M3Button className="danger" onClick={()=>void call('rabta_admin_review_location_exception',{p_case_id:id,p_decision:'reject',p_note:reviewNote||null},'Location exception rejected.')}>{adminText('Reject')}</M3Button>
   </span>;
   if(r.subject==='Rider return request requires Customer Care')return <span className="admin-actions">
    <M3Button onClick={()=>void call('rabta_admin_review_return_request',{p_case_id:id,p_decision:'authorize_return',p_note:reviewNote||null},'Return authorized by Customer Care.')}>{adminText("Authorize return")}</M3Button>
    <M3Button className="danger" onClick={()=>void call('rabta_admin_review_return_request',{p_case_id:id,p_decision:'reject',p_note:reviewNote||null},'Return request rejected.')}>{adminText('Reject')}</M3Button>
   </span>;
   if(r.subject==='Rider returned to vendor but vendor is closed')return <span className="admin-actions">
    <M3Button onClick={()=>openEmergencyLocation(r)}>{adminText('Open Rider location')}</M3Button>
    <M3Button disabled={!reviewNote.trim()} onClick={()=>void call('rabta_admin_reply_vendor_closed_return',{p_case_id:id,p_instruction:reviewNote,p_resume_task:true},'Customer Care instructions sent; Rider task resumed.')}>{adminText('Send instructions & resume')}</M3Button>
    <M3Button disabled={!reviewNote.trim()} onClick={()=>void call('rabta_admin_reply_vendor_closed_return',{p_case_id:id,p_instruction:reviewNote,p_resume_task:false},'Customer Care instructions sent; task remains paused.')}>{adminText('Send instructions & keep paused')}</M3Button>
   </span>;
   if(r.subject==='Rider emergency requires Customer Care'){
    const replacementStarted=r.status==='in_progress'&&String(r.resolution_note??'').toLowerCase().includes('replacement rider')
    if(replacementStarted){
     const originalEarning=emergencyOriginalEarning(r)
     const originalShare=Number(recoveryOriginalShare),replacementShare=Number(recoveryReplacementShare)
     const validSplit=originalEarning>0&&originalShare>0&&replacementShare>originalShare&&originalShare+replacementShare<=originalEarning
     return <span className="admin-actions">
      <M3Button onClick={()=>openEmergencyLocation(r)}>{adminText('Open Rider location')}</M3Button>
      <span>{adminText('Original approved Rider earning')}: {originalEarning.toFixed(3)} KWD</span>
      <input aria-label="Original Rider share KWD" type="number" min={0.001} step={0.001} value={recoveryOriginalShare} onChange={e=>setRecoveryOriginalShare(e.target.value)} placeholder={adminText('Original Rider share')} />
      <input aria-label="Replacement Rider share KWD" type="number" min={0.001} step={0.001} value={recoveryReplacementShare} onChange={e=>setRecoveryReplacementShare(e.target.value)} placeholder={adminText('Replacement Rider share')} />
      <M3Button disabled={!validSplit} onClick={()=>void call('rabta_admin_create_recovery_job',{p_case_id:id,p_original_rider_share:originalShare,p_replacement_rider_share:replacementShare,p_note:reviewNote||null},'Recovery task published to eligible Riders.')}>{adminText('Publish recovery task')}</M3Button>
      <span>{adminText('Combined shares must not exceed the original approved earning; the original Rider share must be smaller.')}</span>
     </span>
    }
    const minutes=Number(emergencyExtraMinutes)
    return <span className="admin-actions">
     <M3Button onClick={()=>openEmergencyLocation(r)}>{adminText('Open Rider location')}</M3Button>
     <input aria-label="Extra time in minutes" type="number" min={1} max={1440} step={1} value={emergencyExtraMinutes} onChange={e=>setEmergencyExtraMinutes(e.target.value)} placeholder={adminText('Extra minutes')} />
     <M3Button disabled={!Number.isInteger(minutes)||minutes<1||minutes>1440} onClick={()=>void call('rabta_admin_review_rider_emergency',{p_case_id:id,p_decision:'allow_extra_time',p_extra_time_minutes:minutes,p_note:reviewNote||null},'Extra delivery time authorized.')}>{adminText('Allow extra time')}</M3Button>
     <M3Button onClick={()=>void call('rabta_admin_review_rider_emergency',{p_case_id:id,p_decision:'request_replacement',p_extra_time_minutes:null,p_note:reviewNote||null},'Replacement rider requested; recovery dispatch remains open.')}>{adminText('Request replacement rider')}</M3Button>
     <M3Button className="danger" onClick={()=>void call('rabta_admin_review_rider_emergency',{p_case_id:id,p_decision:'reject',p_extra_time_minutes:null,p_note:reviewNote||null},'Emergency request rejected; task restored.')}>{adminText('Reject')}</M3Button>
    </span>;
   }
   if(r.subject==='Rider vendor dispute requires Customer Care')return <span className="admin-actions">
    <M3Button onClick={()=>void callVendorForDispute(r)}>{adminText('Call Vendor')}</M3Button>
    <M3Button onClick={()=>void call('rabta_admin_review_vendor_dispute',{p_case_id:id,p_decision:'approve',p_note:reviewNote||null},'Vendor dispute approved; order released for reassignment.')}>{adminText('Approve')}</M3Button>
    <M3Button className="danger" onClick={()=>void call('rabta_admin_review_vendor_dispute',{p_case_id:id,p_decision:'reject',p_note:reviewNote||null},'Vendor dispute rejected; Rider task restored.')}>{adminText('Reject')}</M3Button>
    <M3Button className="danger" disabled={!reviewNote.trim()} onClick={()=>void call('rabta_admin_review_vendor_dispute',{p_case_id:id,p_decision:'reject_false_claim',p_note:reviewNote,p_vendor_confirmed_false_claim:true},'Vendor-confirmed false claim recorded; Rider suspended for three days.')}>{adminText('Reject - vendor-confirmed false claim (3 days)')}</M3Button>
   </span>;
   return <span className="admin-actions"><M3Button onClick={()=>void call('rabta_admin_update_support_case',{p_case_id:id,p_status:'in_progress',p_resolution_note:null},'Case moved to in progress.')}>{adminText("Start")}</M3Button><M3Button onClick={()=>void call('rabta_admin_update_support_case',{p_case_id:id,p_status:'resolved',p_resolution_note:reviewNote||null},'Case resolved.')}>{adminText("Resolve")}</M3Button></span>;
  }
  if(section==='Compliance and safety'&&id&&can('incidents.manage'))return <span className="admin-actions"><M3Button onClick={()=>void call('rabta_admin_update_incident',{p_incident_id:id,p_status:'investigating',p_outcome_note:null,p_assigned_to:null},'Incident moved to investigation.')}>{adminText("Investigate")}</M3Button><M3Button onClick={()=>void call('rabta_admin_update_incident',{p_incident_id:id,p_status:'resolved',p_outcome_note:reviewNote||null,p_assigned_to:null},'Incident resolved.')}>{adminText("Resolve")}</M3Button></span>;
  if(section==='Finance'&&id&&'payment_reference' in r&&r.status==='pending_review'&&can('vendor_payments.manage'))return <span className="admin-actions"><M3Button onClick={()=>void call('rabta_admin_review_vendor_payment',{p_payment_id:id,p_decision:'confirmed',p_note:reviewNote||null},'Vendor payment confirmed.')}>{adminText("Confirm")}</M3Button><M3Button className="danger" onClick={()=>void call('rabta_admin_review_vendor_payment',{p_payment_id:id,p_decision:'rejected',p_note:reviewNote||null},'Vendor payment rejected.')}>{adminText('Reject')}</M3Button></span>;
  if(section==='Finance'&&r.rider_user_id&&r.verification_status==='pending'&&can('payouts.manage'))return <span className="admin-actions"><M3Button onClick={()=>void call('rabta_admin_review_rider_payout_destination',{p_rider_user_id:String(r.rider_user_id),p_decision:'verified',p_note:reviewNote||null},'Payout destination verified.')}>{adminText("Verify")}</M3Button><M3Button className="danger" onClick={()=>void call('rabta_admin_review_rider_payout_destination',{p_rider_user_id:String(r.rider_user_id),p_decision:'rejected',p_note:reviewNote||null},'Payout destination rejected.')}>{adminText('Reject')}</M3Button></span>;
  if(section==='Staff and permissions'&&r.user_id&&can('staff.manage'))return <M3Button className="admin-secondary" onClick={()=>void call('rabta_admin_set_staff_active',{p_user_id:String(r.user_id),p_is_active:!r.is_active},r.is_active?'Staff account deactivated.':'Staff account activated.')}>{r.is_active?'Deactivate':'Activate'}</M3Button>;
  return '—';
 };
 const table=(data:Row[])=>{
  if(section==='Audit history')return <AdminAuditList data={data} search={search} filter={filter} language={language}/>;
  if(section==='Riders and vendors')return <AdminDirectoryList data={data} language={language}/>;
  const shown=section==='Operations'&&search.trim()?data.filter(r=>Object.values(r).some(v=>String(v??'').toLowerCase().includes(search.trim().toLowerCase()))):data;
  if(section==='Operations')return shown.length?<div className="admin-table-wrap"><table><thead><tr>{['Order','Status','Customer','Vendor','Rider','Rider status','Destination','Distance','ETA','Scheduled'].map(x=><th key={x}>{adminText(x)}</th>)}</tr></thead><tbody>{shown.map((r,i)=><tr key={String(r.order_id??i)}><td>{cellText('order_number',r.order_number)}{r.vendor_order_number?<><br/><small>{String(r.vendor_order_number)}</small></>:null}{r.is_bulk?<> <small>· Bulk</small></>:null}</td><td>{cellText('status',r.status)}</td><td>{cellText('customer_name',r.customer_name)}</td><td>{cellText('vendor_name',r.vendor_name)}</td><td>{r.rider_name?cellText('rider_name',r.rider_name):adminText('Unassigned')}</td><td>{r.rider_status?cellText('rider_status',r.rider_status):adminText('Not assigned')}</td><td>{cellText('delivery_address',r.delivery_address)}</td><td>{r.route_distance_km==null?'—':String(r.route_distance_km)+' km'}</td><td>{r.estimated_duration_minutes==null?'—':String(r.estimated_duration_minutes)+' min'}</td><td>{cellText('scheduled_date',r.scheduled_date??r.created_at)}</td></tr>)}</tbody></table></div>:<p className="admin-muted">{adminText('No records found for this filter.')}</p>;
  return data.length?<div className="admin-table-wrap"><table><thead><tr>{Object.keys(data[0]).filter(k=>!k.endsWith('_id')&&!k.includes('path')).slice(0,9).map(k=><th key={k}>{headerText(k)}</th>)}<th>{adminText('Actions')}</th></tr></thead><tbody>{data.map((r,i)=><tr key={String(r.id??r.order_id??r.user_id??i)}>{Object.entries(r).filter(([k])=>!k.endsWith('_id')&&!k.includes('path')).slice(0,9).map(([k,v])=><td key={k}>{cellText(k,v)}</td>)}<td>{rowAction(r)}</td></tr>)}</tbody></table></div>:<p className="admin-muted">{adminText('No records found for this filter.')}</p>;
 };
 return <main className={`admin-app ${darkMode?"dark-mode":""}`} dir={isArabic?"rtl":"ltr"}><header className="admin-header"><div className="admin-brand"><img className="admin-brand-icon" src="/icons/rabta-admin-192.png" alt="RABTA Admin" /><div><strong>RABTA</strong><span>ADMINISTRATION</span></div></div><M3Button className="admin-theme-left" type="button" aria-label={darkMode?"Switch to light mode":"Switch to dark mode"} onClick={()=>setDarkMode(v=>!v)}>{darkMode?"☀":"☾"}</M3Button><div className="admin-header-right"><span>{staff.full_name} · {role?.role_name??staff.role_key}</span></div></header><div className="admin-layout"><aside className="admin-sidebar"><p className="admin-eyebrow">{adminText("WORKSPACE")}</p>{visible.map(s=><M3Button key={s} className={`admin-nav-item ${section===s?'admin-nav-active':''}`} onClick={()=>setSection(s)}>{adminText(s)}</M3Button>)}</aside><section className="admin-content"><p className="admin-eyebrow">{adminText("ADMINISTRATOR WORKSPACE")}</p><h1>{adminText(section)}</h1><p className="admin-muted">{staff.full_name} · {role?.role_name??staff.role_key}</p>{error&&<div className="admin-error">{adminText(error)}</div>}{notice&&<div className="admin-success">{adminText(notice)}</div>}
 {section==='Test data reset'&&staff.role_key==='owner'&&<AdminTestDataReset />}
 {section==='API Management'&&<AdminApiManagement permissions={permissions} />}
 {section==='Account'&&<section className="admin-panel admin-account-panel"><h2>{adminText('Account preferences')}</h2><div className="admin-account-row"><span>{adminText('Language')}</span><LanguageToggle language={language} onChange={setLanguage}/></div><div className="admin-account-row"><span>{staff.full_name} · {role?.role_name??staff.role_key}</span><M3Button className="admin-logout" onClick={()=>void logout()}>{adminText('Sign out')}</M3Button></div></section>}
 {section==='Overview'&&<><div className="admin-summary-grid">{[['Active vendors','active_vendors'],['Approved riders','active_riders'],['Pending rider verification','pending_rider_verification'],['Open orders','open_orders'],['Vendor payments to review','pending_vendor_payments'],['Payout destinations to verify','pending_rider_payout_destinations'],['Vendor wallet liability','vendor_wallet_liability_kwd']].map(([label,key])=><button type="button" className="admin-summary-card" key={key} onClick={()=>setSection(key==='active_vendors'||key==='active_riders'||key==='pending_rider_verification'?'Riders and vendors':key==='pending_vendor_payments'||key==='vendor_wallet_liability_kwd'?'Finance':'Operations')}><span>{adminText(label)}</span><strong>{key.includes('liability')?money(metrics[key]):metrics[key]??'—'}</strong><small>{adminText("Live database figure")}</small></button>)}</div><section className="admin-panel"><h2>{adminText("Workspace status")}</h2><p>{adminText("Department access is controlled by your assigned role. Use the navigation to manage records within your permissions.")}</p><M3Button className="admin-secondary" onClick={()=>void load('Overview')}>{adminText("Refresh overview")}</M3Button></section></>}
 {['Operations','Customer care','Compliance and safety','Riders and vendors','Finance','Automation Centre','Audit history','Staff and permissions','System settings'].includes(section)&&<div className="admin-toolbar"><input placeholder={adminText('Search records')} value={search} onChange={e=>setSearch(e.target.value)}/><select value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">{adminText("All statuses / types")}</option><option value="pending">{adminText('Pending')}</option><option value="pending_review">{adminText("Pending review")}</option><option value="open">{adminText("Open")}</option><option value="in_progress">{adminText("In progress")}</option><option value="resolved">{adminText("Resolved")}</option><option value="delivered">{adminText("Delivered")}</option><option value="cancelled">{adminText("Cancelled")}</option><option value="vendor">{adminText("Vendors")}</option><option value="rider">{adminText("Riders")}</option></select><M3Button className="admin-secondary" onClick={()=>void load()}>{adminText('Refresh')}</M3Button>{['Finance','Customer care','Compliance and safety'].includes(section)&&<input placeholder={adminText('Optional review / resolution note')} value={reviewNote} onChange={e=>setReviewNote(e.target.value)}/>}</div>}
 {section==='Operations'&&<section className="admin-panel"><h2>{adminText("Delivery operations queue")}</h2><p className="admin-muted">Live order status, vendor, destination and route estimate. This view is read-only; existing rider task controls remain authoritative.</p>{table(rows)}</section>}
 {section==='Rider help & training'&&<AdminRiderHelp language={language} canManage={can('support.manage')||can('settings.manage')} canManageSupportSettings={can('settings.manage')} />}
 {section==='Customer care'&&<><section className="admin-panel"><h2>{adminText("Create support case")}</h2><form className="admin-form-grid" onSubmit={createCase}><label>{adminText("Category")}<select value={caseForm.category} onChange={e=>setCaseForm({...caseForm,category:e.target.value})}>{['delivery','payment','rider','vendor','account','safety','other'].map(x=><option key={x}>{x}</option>)}</select></label><label>{adminText("Priority")}<select value={caseForm.priority} onChange={e=>setCaseForm({...caseForm,priority:e.target.value})}>{['low','normal','high','urgent'].map(x=><option key={x}>{x}</option>)}</select></label><label>{adminText("Subject")}<input value={caseForm.subject} onChange={e=>setCaseForm({...caseForm,subject:e.target.value})} required/></label><label>{adminText("Description")}<input value={caseForm.description} onChange={e=>setCaseForm({...caseForm,description:e.target.value})} required/></label><M3Button type="submit" className="admin-button">{adminText("Create case")}</M3Button></form></section><section className="admin-panel"><h2>{adminText("Support case queue")}</h2>{table(rows)}</section></>}
 {section==='Compliance and safety'&&<><section className="admin-panel"><h2>{adminText("Record compliance / safety incident")}</h2><form className="admin-form-grid" onSubmit={createIncident}><label>{adminText("Category")}<select value={incidentForm.category} onChange={e=>setIncidentForm({...incidentForm,category:e.target.value})}>{['safety','fraud','conduct','identity','vehicle','other'].map(x=><option key={x}>{x}</option>)}</select></label><label>{adminText("Severity")}<select value={incidentForm.severity} onChange={e=>setIncidentForm({...incidentForm,severity:e.target.value})}>{['low','medium','high','critical'].map(x=><option key={x}>{x}</option>)}</select></label><label>{adminText("Description")}<input value={incidentForm.description} onChange={e=>setIncidentForm({...incidentForm,description:e.target.value})} required/></label><M3Button type="submit" className="admin-button">{adminText("Record incident")}</M3Button></form></section><section className="admin-panel"><h2>{adminText("Incident register")}</h2>{table(rows)}</section></>}
 {section==='Riders and vendors'&&<><section className="admin-panel"><h2>{adminText("Rider and vendor directory")}</h2><p className="admin-muted">General account directory. Private identity documents are available only in the authorized rider review queue below.</p>{table(rows)}</section><AdminVerification language={language} canReviewRiders={can('riders.verify')} canViewVendors={can('vendors.view')} canManageVendors={can('vendors.manage')} />
<AdminVendorAccountStatus language={language} canManageVendors={can('vendors.manage')} canViewVendors={can('vendors.view')} /></>}
 {section==='Finance'&&<><section className="admin-panel"><h2>{adminText('RABTA receiving account')}</h2><p className="admin-muted">{adminText('Owner-managed payment instructions for vendor service-fee payments.')}</p>{can('payment_accounts.manage')&&<form className="admin-form-grid" onSubmit={savePayment}><label>{adminText('Account label')}<input value={payment.label} onChange={e=>setPayment({...payment,label:e.target.value})}/></label><label>{adminText('Account holder')}<input value={payment.holder} onChange={e=>setPayment({...payment,holder:e.target.value})} required/></label><label>{adminText('Bank')}<input value={payment.bank} onChange={e=>setPayment({...payment,bank:e.target.value})}/></label><label>{adminText('IBAN')}<input value={payment.iban} onChange={e=>setPayment({...payment,iban:e.target.value})}/></label><label>WAMD<input value={payment.wamd} onChange={e=>setPayment({...payment,wamd:e.target.value})}/></label><label>{adminText('Instructions')}<input value={payment.instructions} onChange={e=>setPayment({...payment,instructions:e.target.value})}/></label><M3Button type="submit" className="admin-button">{adminText('Save account')}</M3Button></form>}</section><section className="admin-panel"><h2>{adminText('Rider payouts')}</h2><AdminPayouts language={language} canView={can("payouts.view")} canManage={can("payouts.manage")} />
      </section><section className="admin-panel"><AdminOutstandingCharges /></section><section className="admin-panel"><h2>{adminText('Financial records')}</h2>{table(rows)}<p className="admin-footnote">{adminText('Payment confirmation and payout verification are not bank transfers. Transfers require external confirmation.')}</p></section></>}
 {section==='Automation Centre'&&<section className="admin-panel"><h2>{adminText("Automation execution history")}</h2><p>Review recorded automation events. Critical actions such as identity approval, account restriction, payment confirmation and payouts remain subject to authorized human review.</p>{table(rows)}</section>}
 {section==='Audit history'&&<section className="admin-panel"><h2>{adminText("Administrator audit trail")}</h2>{table(rows)}</section>}
 {section==='Staff and permissions'&&<><section className="admin-panel"><h2>{adminText("Assign an existing Auth user")}</h2><p className="admin-muted">Create/invite the Auth identity securely in Supabase first. Never enter passwords or service-role keys here.</p>{can('staff.manage')&&<form className="admin-form-grid" onSubmit={assignStaff}><label>{adminText("Auth user UUID")}<input value={staffForm.user_id} onChange={e=>setStaffForm({...staffForm,user_id:e.target.value})} required/></label><label>{adminText("Staff name")}<input value={staffForm.full_name} onChange={e=>setStaffForm({...staffForm,full_name:e.target.value})} required/></label><label>{adminText("Department role")}<select value={staffForm.role_key} onChange={e=>setStaffForm({...staffForm,role_key:e.target.value})}>{['operations_manager','customer_care','finance_manager','rider_vendor_manager','compliance_officer','system_admin'].map(x=><option key={x}>{x}</option>)}</select></label><M3Button type="submit" className="admin-button">{adminText("Assign staff role")}</M3Button></form>}</section><section className="admin-panel"><h2>{adminText("Staff accounts")}</h2>{table(rows)}</section></>}
 {section==='System settings'&&<><section className="admin-panel"><h2>{adminText("Delivery handling allowances")}</h2><p className="admin-muted">Used by the rider task-time estimate. Values are minutes; changes require settings.manage.</p>{[['pickup_handling_minutes','Vendor pickup handling'],['customer_handover_minutes','Customer handover']].map(([key,label])=><div className="admin-setting-row" key={key}><label>{label}<input type="number" min="0" max="60" value={settingValues[key as keyof typeof settingValues]} onChange={e=>setSettingValues({...settingValues,[key]:e.target.value})}/></label>{can('settings.manage')&&<M3Button className="admin-secondary" onClick={()=>void saveSetting(key)}>{adminText("Save")}</M3Button>}</div>)}</section><AdminPricing canView={can('pricing.view')||can('pricing.manage')} canManage={can('pricing.manage')} language={language}/><section className="admin-panel"><h2>{adminText("Platform settings registry")}</h2>{table(rows)}</section></>}
 </section></div></main>
}
