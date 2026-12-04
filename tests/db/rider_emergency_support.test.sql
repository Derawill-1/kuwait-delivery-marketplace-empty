-- Rider emergency workflow regression checks. Run after migrations in a disposable
-- database; the test raises a final exception and rolls back all fixture changes.
do $$
declare
  rider_id uuid:=gen_random_uuid();
  ok boolean;
  fn text;
  out text:='';
  fails text:='';
begin
  if to_regclass('public.rider_emergency_requests') is null then
    raise exception 'Missing rider_emergency_requests table.';
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='rider_tasks'
      and column_name='delivery_deadline_at' and data_type='timestamp with time zone'
  ) then raise exception 'Missing delivery_deadline_at on rider_tasks.'; end if;

  select pg_get_functiondef('public.rider_request_emergency_support(uuid,uuid,text,text,double precision,double precision,numeric,timestamp with time zone)'::regprocedure) into fn;
  ok:=fn like '%pre_arrival%' and fn like '%post_pickup%'
     and fn like '%Vehicle breakdown%' and fn like '%Accident%'
     and fn like '%Other emergency%' and fn like '%current_location_link%'
     and fn like '%review_required%';
  out:=out||'A_stage_reason_location_validation:'||ok||';';
  if not ok then fails:=fails||'A '; end if;

  select pg_get_functiondef('public.rabta_admin_review_rider_emergency(uuid,text,integer,text)'::regprocedure) into fn;
  ok:=fn like '%allow_extra_time%' and fn like '%request_replacement%'
     and fn like '%make_interval%' and fn like '%delivery_deadline_at%'
     and fn like '%rabta_admin_write_audit%';
  out:=out||'B_admin_decisions_deadline_audit:'||ok||';';
  if not ok then fails:=fails||'B '; end if;

  perform set_config('request.jwt.claim.sub',rider_id::text,true);

  ok:=false;
  begin
    perform public.rider_request_emergency_support(
      gen_random_uuid(),gen_random_uuid(),'pre_arrival','Customer unreachable',
      29.3759,47.9774,10,now()
    );
  exception when others then
    ok:=sqlerrm like '%valid emergency reason%';
  end;
  out:=out||'C_customer_issue_not_emergency:'||ok||';';
  if not ok then fails:=fails||'C '; end if;

  ok:=false;
  begin
    perform public.rider_request_emergency_support(
      gen_random_uuid(),gen_random_uuid(),'at_vendor','Vehicle breakdown',
      29.3759,47.9774,10,now()
    );
  exception when others then
    ok:=sqlerrm like '%current delivery stage%';
  end;
  out:=out||'D_invalid_stage_rejected:'||ok||';';
  if not ok then fails:=fails||'D '; end if;

  ok:=false;
  begin
    perform public.rider_request_emergency_support(
      gen_random_uuid(),gen_random_uuid(),'pre_arrival','Vehicle breakdown',
      null,47.9774,10,now()
    );
  exception when others then
    ok:=sqlerrm like '%fresh current location%';
  end;
  out:=out||'E_missing_location_rejected:'||ok||';';
  if not ok then fails:=fails||'E '; end if;

  raise exception 'RESULT % :: %',case when fails='' then 'ALL PASS' else 'FAILED['||fails||']' end,out;
end $$;
