-- Vendor-closed return and customer-stage reason regression checks.
-- Run after migrations in a disposable database; final exception rolls back fixtures.
do $$
declare
  fn text;
  ok boolean;
  out text:='';
  fails text:='';
begin
  if to_regclass('public.rider_vendor_return_issues') is null then
    raise exception 'Missing rider_vendor_return_issues table.';
  end if;

  select pg_get_functiondef('public.rider_report_vendor_closed_on_return(uuid,uuid,double precision,double precision,numeric,timestamp with time zone)'::regprocedure) into fn;
  ok:=fn like '%return_authorized%' and fn like '%rider_return_requests%'
     and fn like '%rider_delivery_change_requests%' and fn like '%rider_pickup_geofence_m%'
     and fn like '%current_location_link%' and fn like '%review_required%';
  out:=out||'A_vendor_closed_return_requires_authorized_return_and_vendor_GPS:'||ok||';';
  if not ok then fails:=fails||'A '; end if;

  select pg_get_functiondef('public.rabta_admin_reply_vendor_closed_return(uuid,text,boolean)'::regprocedure) into fn;
  ok:=fn like '%support.manage%' and fn like '%instruction%'
     and fn like '%task_status_before_review%' and fn like '%resume_task%';
  out:=out||'B_Admin_instructions_and_resume_control:'||ok||';';
  if not ok then fails:=fails||'B '; end if;

  select pg_get_functiondef('public.rider_vendor_closed_return_status(uuid,uuid)'::regprocedure) into fn;
  ok:=fn like '%auth.uid()%' and fn like '%instruction%';
  out:=out||'C_Rider_only_instruction_status:'||ok||';';
  if not ok then fails:=fails||'C '; end if;

  select pg_get_functiondef('public.rider_request_return(uuid,uuid,text)'::regprocedure) into fn;
  ok:=fn like '%customer_not_answering%' and fn like '%customer_wrong_contact_number%'
     and fn like '%call%' and fn like '%whatsapp%';
  out:=out||'D_customer_stage_reason_and_contact_evidence:'||ok||';';
  if not ok then fails:=fails||'D '; end if;

  raise exception 'RESULT % :: %',case when fails='' then 'ALL PASS' else 'FAILED['||fails||']' end,out;
end $$;
