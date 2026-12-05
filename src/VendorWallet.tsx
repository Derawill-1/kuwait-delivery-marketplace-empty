import { useMemo, useState } from 'react';
import { fmtDateTime } from './formatDate'

type Props = {
  balance: number;
  history: Array<Record<string, unknown>>;
  charges: Array<Record<string, unknown>>;
  payments: Array<Record<string, unknown>>;
  orders: any[];
};
const kd=(n:unknown)=>Number(n??0).toFixed(3);
const when=(v:unknown)=>(v?fmtDateTime(String(v)):'');
type HistoryItem={id:string;date:string;kind:'order'|'wallet'|'payment'|'charge';title:string;amount:number;positive:boolean;details:Record<string,unknown>};
export function VendorWallet({balance,history,charges,payments,orders}:Props){
 const [expanded,setExpanded]=useState<string|null>(null);
 const [limit,setLimit]=useState(12);
 const items=useMemo(()=>{
  const orderRows:HistoryItem[]=orders.map((o:any)=>{
   const related=history.filter((x:any)=>String(x.order_id??'')===String(o.id));
   const relatedCharges=charges.filter((x:any)=>String(x.order_id??'')===String(o.id));
   const refund=related.filter((x:any)=>String(x.transaction_type)==='cancellation_credit').reduce((sum:number,x:any)=>sum+Number(x.amount??0),0);
   const charge=relatedCharges.reduce((sum:number,x:any)=>sum+Number(x.amount??0),0);
   return {id:'order:'+o.id,date:String(o.created_at??''),kind:'order',title:'Order '+String(o.vendor_order_number?o.vendor_order_number+' · '+o.order_number:o.vendor_serial?'#'+String(o.vendor_serial).padStart(6,'0'):o.order_number??''),amount:Number(o.rabta_service_fee??0),positive:false,details:{status:o.status,source:o.api_integration_vendor_user_id||o.source_channel==='api'?'E-commerce API':'Manual order',delivery_fee:o.rabta_service_fee,payment_status:o.payment_status,credit_applied:o.credit_applied,paid_at:o.paid_at,external_order_reference:o.external_order_reference,cancellation_charge:charge||undefined,refund_credit:refund||undefined,cancellation_reason:relatedCharges[0]?.reason}};
  });
  const walletRows:HistoryItem[]=history.map((x:any)=>({id:'wallet:'+x.id,date:String(x.created_at??''),kind:'wallet',title:String(x.description??String(x.transaction_type??'Wallet activity').replace(/_/g,' ')),amount:Number(x.amount??0),positive:x.direction==='credit',details:x}));
  const paymentRows:HistoryItem[]=payments.map((x:any)=>({id:'payment:'+x.id,date:String(x.submitted_at??''),kind:'payment',title:'Manual order payment reference',amount:Number(x.amount??0),positive:false,details:x}));
  const chargeRows:HistoryItem[]=charges.map((x:any)=>({id:'charge:'+x.id,date:String(x.created_at??''),kind:'charge',title:'Cancellation charge · Order '+String(x.order_number??'—'),amount:Number(x.amount??0),positive:false,details:x}));
  return [...orderRows,...walletRows,...paymentRows,...chargeRows].sort((a,b)=>new Date(b.date||0).getTime()-new Date(a.date||0).getTime());
 },[orders,history,payments,charges]);
 const detailRows=(d:Record<string,unknown>)=>Object.entries(d).filter(([k,v])=>!['id','vendor_user_id','order_id','created_by','reviewed_by'].includes(k)&&v!==null&&v!==undefined&&v!=='').slice(0,12);
 return <div className="vendor-section">
  <h2>Wallet</h2><p className="vendor-section-description">Your available RABTA credit and a single record of every order and financial activity.</p>
  <div className="vendor-wallet">
   <section className="vendor-card vendor-wallet__credit"><span>Available credit</span><strong>{kd(balance)} KWD</strong><small>Cancellation and refund credit is applied automatically to eligible delivery charges.</small></section>
   <section className="vendor-card vendor-wallet__history"><h3>History</h3><p className="vendor-hint">Open any item to see its order status, payment, cancellation, refund or API details.</p>
    {!items.length?<p className="vendor-hint">No order or financial history yet.</p>:<div className="vendor-ledger">{items.slice(0,limit).map(item=><details className="vendor-history-detail" key={item.id} open={expanded===item.id} onToggle={e=>{if((e.currentTarget as HTMLDetailsElement).open)setExpanded(item.id);else if(expanded===item.id)setExpanded(null);}}>
      <summary className="vendor-ledger__row"><span><strong>{item.title}</strong><small>{item.kind.toUpperCase()} · {when(item.date)}</small></span><em className={item.positive?'is-credit':'is-debit'}>{item.positive?'+':'−'}{kd(item.amount)} KWD</em></summary>
      <dl className="m3-details">{detailRows(item.details).map(([k,v])=><div key={k}><dt>{k.replaceAll('_',' ')}</dt><dd>{typeof v==='object'?JSON.stringify(v):String(v)}</dd></div>)}</dl>
    </details>)}
    {items.length>limit&&<button type="button" className="vendor-linkbtn vendor-more" onClick={()=>setLimit(n=>n+12)}>Show more history</button>}
   </div>}
   </section>
  </div>
 </div>;
}
