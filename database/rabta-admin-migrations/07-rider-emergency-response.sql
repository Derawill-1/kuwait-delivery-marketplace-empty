-- RABTA Rider Safety & Emergency Response
-- Records a rider-initiated emergency at any point, optionally with a one-time location supplied on submission.
-- Creates an urgent Admin incident/support case and in-app notifications for active Admin staff.
-- Requires migration packs 02 (admin incidents/support), 04 (incident event history) and 06 (task acceptance control).
begin;

create table if not exists public.rider_emergency_reports (
  id uuid primary key default gen_random_uuid(),
  report_number text not null unique default ('SOS-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,10))),
  rider_user_id uuid not null references public.rider_profiles(user_id) on delete restrict,
  task_id uuid references public.rider_tasks(id) on delete set null,
  order_id uuid references public.delivery_orders(id) on delete set null,
  category text not null check(category in ('accident','medical','threat','unsafe_location','vehicle_breakdown','other')),
  severity text not null default 'critical' check(severity in ('high','critical')),
  task_stage text not null check(task_stage in ('not_on_task','accepted','in_transit','return','completed','unknown')),
  description text not null check(length(trim(description)) between 1 and 1000),
  latitude double precision,
  longitude double precision,
  location_captured_at timestamptz,
  status text not null default 'open' check(status in ('open','acknowledged','responding','resolved','false_alarm')),
  incident_id uuid references public.admin_incidents(id) on delete restrict,
  support_case_id uuid references public.admin_support_cases(id) on delete restrict,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint rider_emergency_location_pair check (
    (latitude is null and longitude is null and location_captured_at is null)
    or
    (latitude is not null and longitude is not null and latitude between -90 and 90 and longitude between -180 and 180 and location_captured_at is not null)
  )
);

create index if not exists rider_emergency_reports_status_time
  on public.rider_emergency_reports(status, created_at desc);
create index if not exists rider_emergency_reports_rider_time
  on public.rider_emergency_reports(rider_user_id, created_at desc);

alter table public.rider_emergency_reports enable row level security;
revoke all on public.rider_emergency_reports from public, anon, authenticated;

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

  select rp.full_name into v_rider_name
  from public.rider_profiles rp where rp.user_id=v_rider;

  if p_task_id is not null then
    if not exists(
      select 1 from public.rider_tasks t
      where t.id=p_task_id and t.rider_user_id=v_rider
    ) then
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

  insert into public.admin_incidents(
    category,severity,status,description,order_id,rider_user_id,created_by
  ) values (
    'safety','critical','open',
    'Rider emergency ' || v_report_number || ' · ' || p_category || ' · stage ' || v_task_stage || '. ' || v_description,
    v_order_id,v_rider,v_rider
  ) returning id into v_incident_id;

  insert into public.admin_support_cases(
    category,priority,status,subject,description,order_id,rider_user_id,created_by
  ) values (
    'safety','urgent','open',
    'Rider emergency ' || v_report_number,
    'Emergency report ' || v_report_number || ' · ' || p_category || ' · stage ' || v_task_stage || '. ' || v_description,
    v_order_id,v_rider,v_rider
  ) returning id into v_support_case_id;

  update public.rider_emergency_reports
  set incident_id=v_incident_id,support_case_id=v_support_case_id
  where id=v_report_id;

  insert into public.notifications(user_id,kind,title,body,link_section,order_id,data)
  select s.user_id,
    'rider_emergency',
    'Rider emergency reported',
    v_report_number || ' · ' || p_category || ' · ' || v_task_stage,
    'safety',
    v_order_id,
    jsonb_build_object(
      'emergency_report_id',v_report_id,
      'incident_id',v_incident_id,
      'support_case_id',v_support_case_id,
      'report_number',v_report_number
    )
  from public.admin_staff s
  where s.is_active=true;

  return jsonb_build_object(
    'success',true,
    'report_id',v_report_id,
    'report_number',v_report_number,
    'incident_id',v_incident_id,
    'support_case_id',v_support_case_id,
    'task_stage',v_task_stage
  );
end;
$$;

create or replace function public.rabta_admin_list_rider_emergency_reports(
  p_status text default null,
  p_limit integer default 100
)
returns table(
  id uuid,
  report_number text,
  category text,
  severity text,
  task_stage text,
  status text,
  rider_name text,
  order_number text,
  description text,
  latitude double precision,
  longitude double precision,
  location_captured_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.rabta_admin_has_permission('incidents.view') then
    raise exception 'Permission denied';
  end if;
  return query
    select e.id,e.report_number,e.category,e.severity,e.task_stage,e.status,
      rp.full_name,o.order_number,e.description,e.latitude,e.longitude,e.location_captured_at,e.created_at,e.updated_at
    from public.rider_emergency_reports e
    join public.rider_profiles rp on rp.user_id=e.rider_user_id
    left join public.delivery_orders o on o.id=e.order_id
    where p_status is null or e.status=p_status
    order by e.created_at desc
    limit greatest(1,least(coalesce(p_limit,100),250));
end;
$$;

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
begin
  if not public.rabta_admin_has_permission('incidents.manage') then
    raise exception 'Permission denied';
  end if;
  if p_status is null or p_status not in ('acknowledged','responding','resolved','false_alarm') then
    raise exception 'Invalid emergency response status';
  end if;
  if p_note is not null and length(trim(p_note)) > 2000 then
    raise exception 'Response note must be 2000 characters or fewer';
  end if;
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

  if v_previous_status in ('resolved','false_alarm') then
    raise exception 'This emergency report is already closed';
  end if;

  update public.rider_emergency_reports
  set status=p_status,updated_at=now()
  where id=p_report_id;

  v_new_incident_status := case
    when p_status='resolved' then 'resolved'
    when p_status='false_alarm' then 'closed'
    when p_status in ('acknowledged','responding') then 'investigating'
    else v_previous_incident_status
  end;

  update public.admin_incidents
  set status=v_new_incident_status,
      outcome_note=coalesce(nullif(trim(p_note),''),outcome_note),
      updated_at=now(),
      resolved_at=case when p_status in ('resolved','false_alarm') then now() else null end
  where id=v_incident_id;

  update public.admin_support_cases
  set status=case
        when p_status='resolved' then 'resolved'
        when p_status='false_alarm' then 'closed'
        else 'in_progress' end,
      resolution_note=coalesce(nullif(trim(p_note),''),resolution_note),
      updated_at=now(),
      resolved_at=case when p_status in ('resolved','false_alarm') then now() else null end
  where id=v_support_case_id;

  insert into public.admin_incident_events(
    incident_id,event_type,previous_status,new_status,note,assigned_to,actor_id
  )
  select v_incident_id,'status_changed',v_previous_incident_status,v_new_incident_status,
    nullif(trim(p_note),''),i.assigned_to,auth.uid()
  from public.admin_incidents i where i.id=v_incident_id;

  perform public.rabta_admin_write_audit(
    'rider_emergency.response_updated',
    'rider_emergency_report',
    p_report_id::text,
    jsonb_build_object('previous_status',v_previous_status,'status',p_status)
  );
end;
$$;

revoke all on function public.rider_report_emergency(uuid,text,text,double precision,double precision) from public,anon,authenticated;
revoke all on function public.rabta_admin_list_rider_emergency_reports(text,integer) from public,anon,authenticated;
revoke all on function public.rabta_admin_update_rider_emergency_report(uuid,text,text) from public,anon,authenticated;
grant execute on function public.rider_report_emergency(uuid,text,text,double precision,double precision) to authenticated;
grant execute on function public.rabta_admin_list_rider_emergency_reports(text,integer) to authenticated;
grant execute on function public.rabta_admin_update_rider_emergency_report(uuid,text,text) to authenticated;

commit;
