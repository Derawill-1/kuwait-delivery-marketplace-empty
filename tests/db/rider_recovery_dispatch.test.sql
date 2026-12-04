-- Recovery dispatch, handover and earning split schema checks. Run after migrations
-- in a disposable database. The final exception rolls back any fixture data.
do $$
declare
  fn text;
  idx text;
  ok boolean;
  out text:='';
  fails text:='';
begin
  if to_regclass('public.rider_recovery_jobs') is null then
    raise exception 'Missing rider_recovery_jobs table.';
  end if;

  select indexdef into idx from pg_indexes
  where schemaname='public' and indexname='rider_recovery_one_active_job_per_order';
  ok:=idx is not null and idx like '%published%' and idx like '%assigned%' and idx like '%handed_over%';
  out:=out||'A_one_active_recovery_per_order:'||ok||';';
  if not ok then fails:=fails||'A '; end if;

  select pg_get_functiondef('public.rider_available_recovery_tasks()'::regprocedure) into fn;
  ok:=fn like '%rider_profiles%' and fn like '%suspended_until%' and fn like '%status in (''accepted'',''picked_up'',''in_progress'',''review_required'')%'
     and fn like '%status=''published''%' and fn like '%replacement_rider_share%';
  out:=out||'B_eligible_recovery_feed:'||ok||';';
  if not ok then fails:=fails||'B '; end if;

  select pg_get_functiondef('public.rider_accept_recovery_task(uuid)'::regprocedure) into fn;
  ok:=fn like '%rider_tasks%' and fn like '%rider_task_orders%'
     and fn like '%delivery_orders%' and fn like '%replacement_task_id%';
  out:=out||'C_recovery_acceptance:'||ok||';';
  if not ok then fails:=fails||'C '; end if;

  select pg_get_functiondef('public.rider_verified_stop_action(uuid,uuid,text,double precision,double precision,numeric,timestamp with time zone,text)'::regprocedure) into fn;
  ok:=fn like '%v_task.task_type=''recovery''%'
     and fn like '%rider_recovery_jobs%'
     and fn like '%replacement_task_id=p_task_id%'
     and fn like '%approved recovery handover location%'
     and fn like '%A recovery package cannot be skipped as a vendor dispute%';
  out:=out||'A2_recovery_pickup_uses_handover_GPS_pin:'||ok||';';
  if not ok then fails:=fails||'A2 '; end if;

  select pg_get_functiondef('public.rider_confirm_recovery_handover(uuid)'::regprocedure) into fn;
  ok:=fn like '%original_handover_confirmed%' and fn like '%replacement_handover_confirmed%'
     and fn like '%status=''cancelled''%' and fn like '%handed_over%'
     and position('You are not part of this recovery handover.' in fn)
       < position('if v_job.status=''handed_over'' then' in fn);
  out:=out||'D_two_party_handover_and_membership_guard:'||ok||';';
  if not ok then fails:=fails||'D '; end if;

  select pg_get_functiondef('public.rider_verified_stop_action(uuid,uuid,text,double precision,double precision,numeric,timestamp with time zone,text)'::regprocedure) into fn;
  ok:=fn like '%rider_recovery_jobs%' and fn like '%pickup_lat%'
     and fn like '%Both Riders must confirm the handover before pickup%';
  out:=out||'E_recovery_location_and_handover_gate:'||ok||';';
  if not ok then fails:=fails||'E '; end if;

  select pg_get_functiondef('public.rabta_record_rider_earning()'::regprocedure) into fn;
  ok:=fn like '%recovery-original:%' and fn like '%recovery-replacement:%'
     and fn like '%original_rider_share%' and fn like '%replacement_rider_share%';
  out:=out||'F_split_earnings_idempotency:'||ok||';';
  if not ok then fails:=fails||'F '; end if;

  if has_function_privilege('authenticated','public.rider_accept_recovery_task(uuid)','EXECUTE') is false
     or has_function_privilege('authenticated','public.rider_confirm_recovery_handover(uuid)','EXECUTE') is false then
    fails:=fails||'G ';
    out:=out||'G_Rider_RPC_grants:false;';
  else
    out:=out||'G_Rider_RPC_grants:true;';
  end if;

  raise exception 'RESULT % :: %',case when fails='' then 'ALL PASS' else 'FAILED['||fails||']' end,out;
end $$;
