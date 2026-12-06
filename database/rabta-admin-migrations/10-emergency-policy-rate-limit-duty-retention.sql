-- RABTA Rider Emergency policy (Owner-approved 2026-12-06): rate limit with escalation, on-duty recipients,
-- auditable acknowledgement/resolution, 90-day retention. Apply AFTER 07 (and its prerequisites 04 and 06).
-- NOT APPLIED to any database. Staging first. Rollback notes at the bottom.
--
-- Policy implemented
--   * Maximum 3 NEW emergency reports per rider in any 15 minutes. The 4th and later calls never fail and are never
--     dropped: they ESCALATE the rider's latest report in that window (reopening it if staff had closed it), and re-notify
--     the on-duty staff at most once every 2 minutes. Calls inside that 2-minute gap only increment a counter on the
--     report (suppressed_count), so a flood cannot multiply rows or notifications, but the rider always gets a success reply.
--   * Recipients are the staff the Owner has put ON DUTY (and who hold incidents.view). If nobody is on duty, the active
--     Platform Owner is notified, so an emergency can never go unseen. Not every staff member is notified any more.
--   * Every notification is recorded per recipient (rider_emergency_recipients) with its acknowledgement time; every
--     step is recorded in rider_emergency_events; status changes also write admin_audit_log.
--   * Retention: purge_after = created_at + 90 days. A closed report past purge_after (and not under legal hold) can be
--     REDACTED (description, location and event notes removed; the record, status history and timestamps are kept) by
--     rabta_admin_redact_expired_emergency_reports(), Owner only. It is NOT scheduled: scheduling and the final retention
--     period are subject to legal review.
--   * Location stays explicit and optional: only coordinates the rider chooses to send with a report are stored; there is
--     no tracking. A later call may carry a new explicit location, which replaces the stored one.
begin;

create table if not exists public.admin_emergency_duty (
  user_id uuid primary key references public.admin_staff(user_id) on delete cascade,
  on_duty boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);
alter table public.admin_emergency_duty enable row level security;
revoke all on public.admin_emergency_duty from public, anon, authenticated;

alter table public.rider_emergency_reports
  add column if not exists escalation_count integer not null default 0,
  add column if not exists suppressed_count integer not null default 0,
  add column if not exists last_escalated_at timestamptz,
  add column if not exists acknowledged_by uuid references auth.users(id) on delete set null,
  add column if not exists acknowledged_at timestamptz,
  add column if not exists resolved_by uuid references auth.users(id) on delete set null,
  add column if not exists resolved_at timestamptz,
  add column if not exists purge_after timestamptz not null default (now() + interval '90 days'),
  add column if not exists legal_hold boolean not null default false,
  add column if not exists redacted_at timestamptz;

create table if not exists public.rider_emergency_events (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.rider_emergency_reports(id) on delete restrict,
  event_type text not null check (event_type in ('created','escalated','reopened','notified','acknowledged','status_changed','redacted','legal_hold')),
  actor_id uuid references auth.users(id) on delete set null,
  note text,
  created_at timestamptz not null default now(),
  constraint rider_emergency_events_note_length check (note is null or length(note) <= 2000)
);
create index if not exists rider_emergency_events_report_time on public.rider_emergency_events(report_id, created_at);
alter table public.rider_emergency_events enable row level security;
revoke all on public.rider_emergency_events from public, anon, authenticated;

create table if not exists public.rider_emergency_recipients (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.rider_emergency_reports(id) on delete restrict,
  recipient_user_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check (reason in ('on_duty','owner_fallback')),
  trigger_event text not null check (trigger_event in ('created','escalated','reopened')),
  notification_id uuid,
  notified_at timestamptz not null default now(),
  acknowledged_at timestamptz
);
create index if not exists rider_emergency_recipients_report on public.rider_emergency_recipients(report_id, notified_at);
alter table public.rider_emergency_recipients enable row level security;
revoke all on public.rider_emergency_recipients from public, anon, authenticated;

-- Internal: notify the on-duty staff (or the Owner as fallback) and record each recipient. Not callable by clients.
create or replace function public.rabta_emergency_notify(
  p_report_id uuid, p_trigger text, p_title text, p_body text, p_order_id uuid, p_extra jsonb
) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_count integer := 0;
  v_reason text := 'on_duty';
  r record;
  v_nid uuid;
begin
  if not exists (
    select 1 from public.admin_emergency_duty d
    join public.admin_staff s on s.user_id=d.user_id and s.is_active
    join public.admin_roles ro on ro.role_key=s.role_key
    where d.on_duty and ('*'=any(ro.permissions) or 'incidents.view'=any(ro.permissions))
  ) then
    v_reason := 'owner_fallback';
  end if;
  for r in
    select s.user_id
    from public.admin_staff s
    join public.admin_roles ro on ro.role_key=s.role_key
    where s.is_active
      and (
        (v_reason='on_duty' and exists(select 1 from public.admin_emergency_duty d where d.user_id=s.user_id and d.on_duty)
           and ('*'=any(ro.permissions) or 'incidents.view'=any(ro.permissions)))
        or (v_reason='owner_fallback' and s.role_key='owner')
      )
  loop
    insert into public.notifications(user_id,kind,title,body,link_section,order_id,data)
    values (r.user_id,'rider_emergency',p_title,p_body,'safety',p_order_id,coalesce(p_extra,'{}'::jsonb))
    returning id into v_nid;
    insert into public.rider_emergency_recipients(report_id,recipient_user_id,reason,trigger_event,notification_id)
    values (p_report_id,r.user_id,v_reason,p_trigger,v_nid);
    v_count := v_count + 1;
  end loop;
  if v_count > 0 then
    insert into public.rider_emergency_events(report_id,event_type,note)
    values (p_report_id,'notified',v_reason||' recipients: '||v_count);
  end if;
  return v_count;
end;
$$;
revoke all on function public.rabta_emergency_notify(uuid,text,text,text,uuid,jsonb) from public, anon, authenticated;

-- Rider emergency report with rate limit + escalation (replaces the pack 07 version; same signature).
create or replace function public.rider_report_emergency(
  p_task_id uuid default null,
  p_category text default 'other',
  p_description text default '',
  p_latitude double precision default null,
  p_longitude double precision default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider uuid := auth.uid();
  v_task_stage text := 'not_on_task';
  v_order_id uuid;
  v_report_id uuid;
  v_report_number text;
  v_incident_id uuid;
  v_support_case_id uuid;
  v_rider_name text;
  v_description text := trim(coalesce(p_description,''));
  v_recent integer;
  v_last record;
  v_notified integer;
  v_prev_incident_status text;
begin
  if v_rider is null then raise exception 'Please sign in to report an emergency'; end if;
  if not exists(select 1 from public.rider_profiles rp where rp.user_id=v_rider) then
    raise exception 'A RABTA Rider profile is required to submit this report';
  end if;
  if p_category not in ('accident','medical','threat','unsafe_location','vehicle_breakdown','other') then
    raise exception 'Select a valid emergency category';
  end if;
  if length(v_description) < 1 or length(v_description) > 1000 then
    raise exception 'Enter a short description of the emergency (up to 1000 characters)';
  end if;
  if (p_latitude is null) <> (p_longitude is null) then
    raise exception 'Both location coordinates must be supplied together';
  end if;
  if p_latitude is not null and (p_latitude < -90 or p_latitude > 90 or p_longitude < -180 or p_longitude > 180) then
    raise exception 'The supplied location is invalid';
  end if;

  -- Serialise this rider's reports so the count below cannot be raced past the limit.
  perform pg_advisory_xact_lock(hashtextextended('rider_emergency:'||v_rider::text, 0));

  select count(*) into v_recent
  from public.rider_emergency_reports e
  where e.rider_user_id=v_rider and e.created_at > now() - interval '15 minutes';

  if v_recent >= 3 then
    -- Limit reached: never reject and never drop. Escalate the latest report from this window.
    select e.id,e.report_number,e.incident_id,e.support_case_id,e.status,e.last_escalated_at,e.order_id
      into v_last
    from public.rider_emergency_reports e
    where e.rider_user_id=v_rider and e.created_at > now() - interval '15 minutes'
    order by e.created_at desc limit 1
    for update;

    if v_last.last_escalated_at is not null and v_last.last_escalated_at > now() - interval '2 minutes'
       and v_last.status in ('open','acknowledged','responding') then
      update public.rider_emergency_reports set suppressed_count=suppressed_count+1 where id=v_last.id;
      return jsonb_build_object('success',true,'rate_limited',true,'escalated',false,'report_id',v_last.id,
        'report_number',v_last.report_number,'incident_id',v_last.incident_id,'support_case_id',v_last.support_case_id,
        'message','Your emergency is already escalated. Staff have been alerted.');
    end if;

    if v_last.status in ('resolved','false_alarm') then
      select i.status into v_prev_incident_status from public.admin_incidents i where i.id=v_last.incident_id;
      update public.rider_emergency_reports
        set status='open', resolved_by=null, resolved_at=null, updated_at=now()
        where id=v_last.id;
      update public.admin_incidents set status='open', resolved_at=null, updated_at=now() where id=v_last.incident_id;
      update public.admin_support_cases set status='open', resolved_at=null, updated_at=now() where id=v_last.support_case_id;
      insert into public.admin_incident_events(incident_id,event_type,previous_status,new_status,note,actor_id)
      values (v_last.incident_id,'status_changed',v_prev_incident_status,'open','Reopened: the rider reported again',v_rider);
      insert into public.rider_emergency_events(report_id,event_type,actor_id,note)
      values (v_last.id,'reopened',v_rider,left(v_description,1000));
    end if;

    update public.rider_emergency_reports
      set escalation_count=escalation_count+1,
          last_escalated_at=now(),
          updated_at=now(),
          latitude=coalesce(p_latitude,latitude),
          longitude=coalesce(p_longitude,longitude),
          location_captured_at=case when p_latitude is not null then now() else location_captured_at end
      where id=v_last.id;
    insert into public.rider_emergency_events(report_id,event_type,actor_id,note)
    values (v_last.id,'escalated',v_rider,left(v_description,1000));

    v_notified := public.rabta_emergency_notify(
      v_last.id,
      case when v_last.status in ('resolved','false_alarm') then 'reopened' else 'escalated' end,
      'Rider emergency escalated',
      v_last.report_number||' · rider is reporting again · '||p_category,
      v_last.order_id,
      jsonb_build_object('emergency_report_id',v_last.id,'incident_id',v_last.incident_id,'support_case_id',v_last.support_case_id,'report_number',v_last.report_number,'escalated',true)
    );
    return jsonb_build_object('success',true,'rate_limited',true,'escalated',true,'report_id',v_last.id,
      'report_number',v_last.report_number,'incident_id',v_last.incident_id,'support_case_id',v_last.support_case_id,
      'notified_recipients',v_notified,
      'message','Your emergency was escalated to the on-duty team.');
  end if;

  select rp.full_name into v_rider_name from public.rider_profiles rp where rp.user_id=v_rider;

  if p_task_id is not null then
    if not exists(select 1 from public.rider_tasks t where t.id=p_task_id and t.rider_user_id=v_rider) then
      raise exception 'The selected task does not belong to this rider';
    end if;
    select
      case
        when coalesce(bool_or(o.status in ('picked_up','in_transit')),false) then 'in_transit'
        when coalesce(bool_or(o.status='assigned'),false) then 'accepted'
        when coalesce(bool_or(o.status='returned'),false) then 'return'
        when coalesce(bool_and(o.status in ('delivered','cancelled','returned')),false) then 'completed'
        else 'unknown'
      end,
      (array_agg(o.id order by rto.stop_sequence))[1]
    into v_task_stage, v_order_id
    from public.rider_task_orders rto
    join public.delivery_orders o on o.id=rto.order_id
    where rto.task_id=p_task_id;
    v_task_stage := coalesce(v_task_stage,'unknown');
  end if;

  insert into public.rider_emergency_reports(
    rider_user_id,task_id,order_id,category,severity,task_stage,description,
    latitude,longitude,location_captured_at,created_by
  ) values (
    v_rider,p_task_id,v_order_id,p_category,'critical',v_task_stage,v_description,
    p_latitude,p_longitude,case when p_latitude is not null then now() else null end,v_rider
  ) returning id,report_number into v_report_id,v_report_number;

  insert into public.admin_incidents(category,severity,status,description,order_id,rider_user_id,created_by)
  values ('safety','critical','open',
    'Rider emergency ' || v_report_number || ' · ' || p_category || ' · stage ' || v_task_stage || '. ' || v_description,
    v_order_id,v_rider,v_rider)
  returning id into v_incident_id;

  insert into public.admin_support_cases(category,priority,status,subject,description,order_id,rider_user_id,created_by)
  values ('safety','urgent','open','Rider emergency ' || v_report_number,
    'Emergency report ' || v_report_number || ' · ' || p_category || ' · stage ' || v_task_stage || '. ' || v_description,
    v_order_id,v_rider,v_rider)
  returning id into v_support_case_id;

  update public.rider_emergency_reports set incident_id=v_incident_id,support_case_id=v_support_case_id where id=v_report_id;
  insert into public.rider_emergency_events(report_id,event_type,actor_id,note)
  values (v_report_id,'created',v_rider,left(v_description,1000));

  v_notified := public.rabta_emergency_notify(
    v_report_id,'created','Rider emergency reported',
    v_report_number || ' · ' || p_category || ' · ' || v_task_stage,
    v_order_id,
    jsonb_build_object('emergency_report_id',v_report_id,'incident_id',v_incident_id,'support_case_id',v_support_case_id,'report_number',v_report_number)
  );

  return jsonb_build_object('success',true,'rate_limited',false,'escalated',false,'report_id',v_report_id,
    'report_number',v_report_number,'incident_id',v_incident_id,'support_case_id',v_support_case_id,
    'task_stage',v_task_stage,'notified_recipients',v_notified);
end;
$$;

-- Staff response: records who acknowledged / resolved and marks the recipient's acknowledgement.
create or replace function public.rabta_admin_update_rider_emergency_report(
  p_report_id uuid,
  p_status text,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_incident_id uuid;
  v_support_case_id uuid;
  v_previous_status text;
  v_previous_incident_status text;
  v_new_incident_status text;
  v_actor uuid := auth.uid();
begin
  if not public.rabta_admin_has_permission('incidents.manage') then raise exception 'Permission denied'; end if;
  if p_status is null or p_status not in ('acknowledged','responding','resolved','false_alarm') then
    raise exception 'Invalid emergency response status';
  end if;
  if p_note is not null and length(trim(p_note)) > 2000 then raise exception 'Response note must be 2000 characters or fewer'; end if;
  if p_status in ('resolved','false_alarm') and nullif(trim(coalesce(p_note,'')),'') is null then
    raise exception 'A response note is required to resolve or dismiss an emergency report';
  end if;

  select e.status,e.incident_id,e.support_case_id,i.status
    into v_previous_status,v_incident_id,v_support_case_id,v_previous_incident_status
  from public.rider_emergency_reports e
  left join public.admin_incidents i on i.id=e.incident_id
  where e.id=p_report_id
  for update of e;
  if not found then raise exception 'Emergency report not found'; end if;
  if v_previous_status in ('resolved','false_alarm') then raise exception 'This emergency report is already closed'; end if;

  update public.rider_emergency_reports
  set status=p_status,
      updated_at=now(),
      acknowledged_by=coalesce(acknowledged_by,v_actor),
      acknowledged_at=coalesce(acknowledged_at,now()),
      resolved_by=case when p_status in ('resolved','false_alarm') then v_actor else null end,
      resolved_at=case when p_status in ('resolved','false_alarm') then now() else null end
  where id=p_report_id;

  v_new_incident_status := case
    when p_status='resolved' then 'resolved'
    when p_status='false_alarm' then 'closed'
    else 'investigating' end;

  update public.admin_incidents
  set status=v_new_incident_status,
      outcome_note=coalesce(nullif(trim(p_note),''),outcome_note),
      updated_at=now(),
      resolved_at=case when p_status in ('resolved','false_alarm') then now() else null end
  where id=v_incident_id;

  update public.admin_support_cases
  set status=case when p_status='resolved' then 'resolved' when p_status='false_alarm' then 'closed' else 'in_progress' end,
      resolution_note=coalesce(nullif(trim(p_note),''),resolution_note),
      updated_at=now(),
      resolved_at=case when p_status in ('resolved','false_alarm') then now() else null end
  where id=v_support_case_id;

  insert into public.admin_incident_events(incident_id,event_type,previous_status,new_status,note,assigned_to,actor_id)
  select v_incident_id,'status_changed',v_previous_incident_status,v_new_incident_status,nullif(trim(p_note),''),i.assigned_to,v_actor
  from public.admin_incidents i where i.id=v_incident_id;

  update public.rider_emergency_recipients
  set acknowledged_at=now()
  where report_id=p_report_id and recipient_user_id=v_actor and acknowledged_at is null;

  insert into public.rider_emergency_events(report_id,event_type,actor_id,note)
  values (p_report_id,case when p_status='acknowledged' then 'acknowledged' else 'status_changed' end,v_actor,
          p_status||coalesce(': '||nullif(trim(p_note),''),''));

  perform public.rabta_admin_write_audit('rider_emergency.response_updated','rider_emergency_report',p_report_id::text,
    jsonb_build_object('previous_status',v_previous_status,'status',p_status));
end;
$$;

-- Audit trail for one report: events and recipients (no free text from other reports).
create or replace function public.rabta_admin_emergency_report_history(p_report_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.rabta_admin_has_permission('incidents.view') then raise exception 'Permission denied'; end if;
  if not exists(select 1 from public.rider_emergency_reports e where e.id=p_report_id) then raise exception 'Emergency report not found'; end if;
  return jsonb_build_object(
    'events', coalesce((select jsonb_agg(jsonb_build_object('event_type',ev.event_type,'actor_name',coalesce(s.full_name,'System / rider'),'note',ev.note,'created_at',ev.created_at) order by ev.created_at)
                         from public.rider_emergency_events ev left join public.admin_staff s on s.user_id=ev.actor_id where ev.report_id=p_report_id),'[]'::jsonb),
    'recipients', coalesce((select jsonb_agg(jsonb_build_object('recipient_name',coalesce(s.full_name,'Former staff'),'reason',r.reason,'trigger',r.trigger_event,'notified_at',r.notified_at,'acknowledged_at',r.acknowledged_at) order by r.notified_at)
                         from public.rider_emergency_recipients r left join public.admin_staff s on s.user_id=r.recipient_user_id where r.report_id=p_report_id),'[]'::jsonb),
    'summary', (select jsonb_build_object('status',e.status,'escalation_count',e.escalation_count,'suppressed_count',e.suppressed_count,'acknowledged_at',e.acknowledged_at,'resolved_at',e.resolved_at,'purge_after',e.purge_after,'legal_hold',e.legal_hold,'redacted_at',e.redacted_at)
                from public.rider_emergency_reports e where e.id=p_report_id)
  );
end;
$$;

-- Owner-controlled duty roster.
create or replace function public.rabta_owner_set_emergency_duty(p_user_id uuid, p_on_duty boolean, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_actor uuid := auth.uid(); v_reason text := nullif(trim(coalesce(p_reason,'')),'');
begin
  if v_actor is null then raise exception 'Authentication required'; end if;
  if not exists(select 1 from public.admin_staff s where s.user_id=v_actor and s.is_active and s.role_key='owner') then
    raise exception 'Only the active Platform Owner can manage emergency duty';
  end if;
  if p_user_id is null or p_on_duty is null then raise exception 'A staff member and duty state are required'; end if;
  if v_reason is null or length(v_reason) > 300 then raise exception 'Enter a reason of up to 300 characters'; end if;
  if p_on_duty and not exists(
    select 1 from public.admin_staff s join public.admin_roles ro on ro.role_key=s.role_key
    where s.user_id=p_user_id and s.is_active and ('*'=any(ro.permissions) or 'incidents.view'=any(ro.permissions))
  ) then
    raise exception 'Only active staff who can view incidents can be placed on emergency duty';
  end if;
  if not exists(select 1 from public.admin_staff s where s.user_id=p_user_id) then raise exception 'Staff account not found'; end if;
  insert into public.admin_emergency_duty(user_id,on_duty,updated_by) values (p_user_id,p_on_duty,v_actor)
  on conflict (user_id) do update set on_duty=excluded.on_duty, updated_at=now(), updated_by=v_actor;
  perform public.rabta_admin_write_audit('rider_emergency.duty_changed','admin_staff',p_user_id::text,jsonb_build_object('on_duty',p_on_duty,'reason',v_reason));
end;
$$;

create or replace function public.rabta_owner_list_emergency_duty()
returns table(user_id uuid, full_name text, role_key text, on_duty boolean)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists(select 1 from public.admin_staff s where s.user_id=auth.uid() and s.is_active and s.role_key='owner') then
    raise exception 'Only the active Platform Owner can view the emergency duty roster';
  end if;
  return query select s.user_id,s.full_name,s.role_key,coalesce(d.on_duty,false)
    from public.admin_staff s left join public.admin_emergency_duty d on d.user_id=s.user_id
    where s.is_active order by s.full_name;
end;
$$;

-- Legal hold and retention redaction (Owner only; not scheduled).
create or replace function public.rabta_owner_set_emergency_legal_hold(p_report_id uuid, p_hold boolean, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_actor uuid := auth.uid(); v_reason text := nullif(trim(coalesce(p_reason,'')),'');
begin
  if not exists(select 1 from public.admin_staff s where s.user_id=v_actor and s.is_active and s.role_key='owner') then
    raise exception 'Only the active Platform Owner can set a legal hold';
  end if;
  if p_hold is null or v_reason is null or length(v_reason) > 300 then raise exception 'A hold state and a reason (up to 300 characters) are required'; end if;
  update public.rider_emergency_reports set legal_hold=p_hold, updated_at=now() where id=p_report_id;
  if not found then raise exception 'Emergency report not found'; end if;
  insert into public.rider_emergency_events(report_id,event_type,actor_id,note) values (p_report_id,'legal_hold',v_actor,(case when p_hold then 'hold on: ' else 'hold off: ' end)||v_reason);
  perform public.rabta_admin_write_audit('rider_emergency.legal_hold_changed','rider_emergency_report',p_report_id::text,jsonb_build_object('hold',p_hold,'reason',v_reason));
end;
$$;

create or replace function public.rabta_admin_redact_expired_emergency_reports()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare v_actor uuid := auth.uid(); v_ids uuid[]; v_n integer;
begin
  if not exists(select 1 from public.admin_staff s where s.user_id=v_actor and s.is_active and s.role_key='owner') then
    raise exception 'Only the active Platform Owner can run emergency data retention';
  end if;
  select array_agg(e.id) into v_ids from public.rider_emergency_reports e
  where e.status in ('resolved','false_alarm') and e.purge_after < now() and not e.legal_hold and e.redacted_at is null;
  v_n := coalesce(cardinality(v_ids),0);
  if v_n = 0 then return 0; end if;
  update public.admin_incidents i set description='Rider emergency '||e.report_number||' (details redacted after the retention period)', outcome_note=null
    from public.rider_emergency_reports e where e.id=any(v_ids) and i.id=e.incident_id;
  update public.admin_support_cases c set description='Emergency report '||e.report_number||' (details redacted after the retention period)', resolution_note=null
    from public.rider_emergency_reports e where e.id=any(v_ids) and c.id=e.support_case_id;
  update public.rider_emergency_events ev set note=null where ev.report_id=any(v_ids) and ev.event_type<>'redacted';
  update public.rider_emergency_reports e set description='[redacted after retention period]', latitude=null, longitude=null, location_captured_at=null, redacted_at=now(), updated_at=now()
    where e.id=any(v_ids);
  insert into public.rider_emergency_events(report_id,event_type,actor_id,note) select unnest(v_ids),'redacted',v_actor,'retention redaction';
  perform public.rabta_admin_write_audit('rider_emergency.retention_redaction','rider_emergency_report','batch',jsonb_build_object('reports_redacted',v_n));
  return v_n;
end;
$$;

revoke all on function public.rider_report_emergency(uuid,text,text,double precision,double precision) from public,anon,authenticated;
revoke all on function public.rabta_admin_update_rider_emergency_report(uuid,text,text) from public,anon,authenticated;
revoke all on function public.rabta_admin_emergency_report_history(uuid) from public,anon,authenticated;
revoke all on function public.rabta_owner_set_emergency_duty(uuid,boolean,text) from public,anon,authenticated;
revoke all on function public.rabta_owner_list_emergency_duty() from public,anon,authenticated;
revoke all on function public.rabta_owner_set_emergency_legal_hold(uuid,boolean,text) from public,anon,authenticated;
revoke all on function public.rabta_admin_redact_expired_emergency_reports() from public,anon,authenticated;
grant execute on function public.rider_report_emergency(uuid,text,text,double precision,double precision) to authenticated;
grant execute on function public.rabta_admin_update_rider_emergency_report(uuid,text,text) to authenticated;
grant execute on function public.rabta_admin_emergency_report_history(uuid) to authenticated;
grant execute on function public.rabta_owner_set_emergency_duty(uuid,boolean,text) to authenticated;
grant execute on function public.rabta_owner_list_emergency_duty() to authenticated;
grant execute on function public.rabta_owner_set_emergency_legal_hold(uuid,boolean,text) to authenticated;
grant execute on function public.rabta_admin_redact_expired_emergency_reports() to authenticated;

commit;

-- ROLLBACK (data in the new tables is lost; the pack 07 report rows remain):
--   re-run the pack 07 definitions of rider_report_emergency and rabta_admin_update_rider_emergency_report, then:
--   drop function if exists public.rabta_admin_redact_expired_emergency_reports();
--   drop function if exists public.rabta_owner_set_emergency_legal_hold(uuid,boolean,text);
--   drop function if exists public.rabta_owner_list_emergency_duty();
--   drop function if exists public.rabta_owner_set_emergency_duty(uuid,boolean,text);
--   drop function if exists public.rabta_admin_emergency_report_history(uuid);
--   drop function if exists public.rabta_emergency_notify(uuid,text,text,text,uuid,jsonb);
--   drop table if exists public.rider_emergency_recipients, public.rider_emergency_events, public.admin_emergency_duty;
--   alter table public.rider_emergency_reports drop column if exists escalation_count, drop column if exists suppressed_count,
--     drop column if exists last_escalated_at, drop column if exists acknowledged_by, drop column if exists acknowledged_at,
--     drop column if exists resolved_by, drop column if exists resolved_at, drop column if exists purge_after,
--     drop column if exists legal_hold, drop column if exists redacted_at;
