-- Vendor-stage dispute regression checks. Run only in a disposable test database
-- after the RABTA migrations; the test ends with an exception and rolls back fixtures.
do $$
declare
  rider_id uuid:=gen_random_uuid();
  suspended_rider_id uuid:=gen_random_uuid();
  task_id uuid;
  fn text;
  ok boolean;
  out text:='';
  fails text:='';
begin
  if to_regclass('public.rider_vendor_dispute_requests') is null then
    raise exception 'Missing rider_vendor_dispute_requests table.';
  end if;

  if not exists (
    select 1 from pg_trigger t
    join pg_class c on c.oid=t.tgrelid
    join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relname='rider_tasks'
      and t.tgname='rabta_block_suspended_rider_task' and not t.tgisinternal
  ) then
    raise exception 'Missing suspended Rider task guard trigger.';
  end if;

  if to_regprocedure('public.rabta_admin_review_vendor_dispute(uuid,text,text)') is not null then
    raise exception 'Legacy three-argument Admin dispute RPC must be removed.';
  end if;
  if not has_function_privilege('authenticated','public.rabta_admin_review_vendor_dispute(uuid,text,text,boolean)','EXECUTE') then
    raise exception 'Four-argument Admin dispute RPC must remain available to authenticated Admins.';
  end if;

  if has_function_privilege('authenticated','public.rider_skip_stop(uuid,uuid,text)','EXECUTE') then
    raise exception 'Direct Rider skip RPC must remain revoked.';
  end if;
  if not has_function_privilege('authenticated','public.rider_verified_stop_action(uuid,uuid,text,double precision,double precision,numeric,timestamp with time zone,text)','EXECUTE') then
    raise exception 'GPS-verified stop RPC must remain available to authenticated Riders.';
  end if;

  select pg_get_functiondef('public.rider_skip_stop(uuid,uuid,text)'::regprocedure) into fn;
  ok := fn like '%Customer already picked up order%'
     and fn like '%Item unavailable%'
     and fn like '%Vendor does not want to prepare order%'
     and fn like '%review_required%'
     and fn like '%Rider vendor dispute requires Customer Care%';
  out:=out||'A_vendor_reason_and_case:'||ok||';';
  if not ok then fails:=fails||'A '; end if;

  select pg_get_functiondef('public.rider_request_location_exception(uuid,uuid,text,text,double precision,double precision,numeric)'::regprocedure) into fn;
  ok:=fn like '%Customer already picked up order%'
     and fn like '%Item unavailable%'
     and fn like '%Vendor does not want to prepare order%';
  out:=out||'A2_GPS_exception_skip_reason_alignment:'||ok||';';
  if not ok then fails:=fails||'A2 '; end if;

  select pg_get_functiondef('public.rabta_admin_review_vendor_dispute(uuid,text,text,boolean)'::regprocedure) into fn;
  ok := fn like '%reject_false_claim%'
     and fn like '%rider_task_orders%'
     and fn like '%status=''confirmed''%'
     and fn like '%rider_task_events%'
     and fn like '%rabta_admin_write_audit%'
     and fn like '%vendor_contact_attempt_count%'
     and fn like '%p_vendor_confirmed_false_claim%'
     and fn like '%vendor_confirmed_false_claim%';
  out:=out||'B_admin_decisions_and_audit:'||ok||';';
  if not ok then fails:=fails||'B '; end if;

  insert into auth.users(id,email,aud,role)
  values(rider_id,'vendor-dispute-test-rider@rabta.invalid','authenticated','authenticated'),
        (suspended_rider_id,'vendor-dispute-test-suspended@rabta.invalid','authenticated','authenticated');
  insert into public.rider_profiles(user_id,verification_status,suspended_until)
  values(rider_id,'approved',null),(suspended_rider_id,'approved',now()+interval '1 day');

  perform set_config('request.jwt.claim.sub',rider_id::text,true);
  ok:=false;
  begin
    perform public.rider_skip_stop(gen_random_uuid(),gen_random_uuid(),'Vehicle breakdown');
  exception when others then
    ok:=sqlerrm like '%vendor-stage dispute reasons%';
  end;
  out:=out||'C_invalid_emergency_reason_rejected:'||ok||';';
  if not ok then fails:=fails||'C '; end if;

  ok:=false;
  begin
    perform public.rider_skip_stop(gen_random_uuid(),gen_random_uuid(),'Item unavailable');
  exception when others then
    ok:=sqlerrm like '%not accepting package skips%';
  end;
  out:=out||'D_valid_reason_requires_owned_active_task:'||ok||';';
  if not ok then fails:=fails||'D '; end if;

  ok:=false;
  begin
    insert into public.rider_tasks(rider_user_id,task_type)
    values(suspended_rider_id,'single');
  exception when others then
    ok:=sqlerrm like '%suspended until%';
  end;
  out:=out||'E_suspension_blocks_task_creation:'||ok||';';
  if not ok then fails:=fails||'E '; end if;

  insert into public.rider_tasks(rider_user_id,task_type)
  values(rider_id,'single') returning id into task_id;
  ok:=task_id is not null;
  out:=out||'F_unsuspended_rider_task_creation:'||ok||';';
  if not ok then fails:=fails||'F '; end if;

  raise exception 'RESULT % :: %',case when fails='' then 'ALL PASS' else 'FAILED['||fails||']' end,out;
end $$;
