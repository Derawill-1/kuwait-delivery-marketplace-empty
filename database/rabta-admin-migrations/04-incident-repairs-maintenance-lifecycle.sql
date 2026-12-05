-- RABTA Incident, Repair and Maintenance Lifecycle
-- Apply after 03-admin-directory-and-module-permissions.sql.
-- This is a reviewed migration-pack file only; it has NOT been applied to Supabase.
begin;

alter table public.admin_incidents
  drop constraint if exists admin_incidents_status_check;
alter table public.admin_incidents
  add constraint admin_incidents_status_check
  check (status in ('open','investigating','fixing','monitoring','referred','resolved','closed'));

create table if not exists public.admin_incident_events (
  id uuid primary key default gen_random_uuid(),
  incident_id uuid not null references public.admin_incidents(id) on delete restrict,
  event_type text not null check (event_type in ('created','status_changed','assigned','note_added')),
  previous_status text,
  new_status text,
  note text,
  assigned_to uuid references public.admin_staff(user_id) on delete set null,
  actor_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint admin_incident_events_note_length check (note is null or length(note) <= 4000)
);

create index if not exists admin_incident_events_incident_time
  on public.admin_incident_events(incident_id, created_at desc);

alter table public.admin_incident_events enable row level security;
revoke all on public.admin_incident_events from public, anon, authenticated;

create or replace function public.rabta_admin_record_incident_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.admin_incident_events(
    incident_id, event_type, new_status, note, assigned_to, actor_id
  ) values (
    new.id, 'created', new.status, new.description, new.assigned_to, new.created_by
  );
  return new;
end;
$$;

drop trigger if exists rabta_admin_incident_created_event on public.admin_incidents;
create trigger rabta_admin_incident_created_event
after insert on public.admin_incidents
for each row execute function public.rabta_admin_record_incident_created();

create or replace function public.rabta_admin_list_incident_events(p_incident_id uuid)
returns table(
  id uuid,
  event_type text,
  previous_status text,
  new_status text,
  note text,
  actor_name text,
  created_at timestamptz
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
  if p_incident_id is null then
    raise exception 'Incident ID is required';
  end if;
  if not exists(select 1 from public.admin_incidents i where i.id = p_incident_id) then
    raise exception 'Incident not found';
  end if;
  return query
    select e.id, e.event_type, e.previous_status, e.new_status, e.note,
           coalesce(s.full_name, 'Former administrator')::text, e.created_at
    from public.admin_incident_events e
    left join public.admin_staff s on s.user_id = e.actor_id
    where e.incident_id = p_incident_id
    order by e.created_at desc, e.id desc
    limit 100;
end;
$$;

create or replace function public.rabta_admin_update_incident_lifecycle(
  p_incident_id uuid,
  p_status text,
  p_note text default null,
  p_assigned_to uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_previous_status text;
  v_assigned_to uuid;
begin
  if not public.rabta_admin_has_permission('incidents.manage') then
    raise exception 'Permission denied';
  end if;
  if p_incident_id is null then raise exception 'Incident ID is required'; end if;
  if p_status not in ('open','investigating','fixing','monitoring','referred','resolved','closed') then
    raise exception 'Invalid incident lifecycle status';
  end if;
  if p_note is not null and length(trim(p_note)) > 4000 then
    raise exception 'Incident note must be 4000 characters or fewer';
  end if;
  if p_status in ('resolved','closed') and nullif(trim(coalesce(p_note,'')), '') is null then
    raise exception 'A resolution note is required before resolving or closing an incident';
  end if;

  if p_assigned_to is not null then
    if not exists(
      select 1 from public.admin_staff s
      where s.user_id = p_assigned_to and s.is_active = true
    ) then
      raise exception 'Assignee must be an active administrator';
    end if;
    v_assigned_to := p_assigned_to;
  end if;

  select i.status into v_previous_status
  from public.admin_incidents i
  where i.id = p_incident_id
  for update;
  if not found then raise exception 'Incident not found'; end if;

  if v_previous_status in ('resolved','closed') and p_status = 'open'
     and nullif(trim(coalesce(p_note,'')), '') is null then
    raise exception 'A reason is required to reopen a resolved or closed incident';
  end if;
  if p_status = 'closed' and v_previous_status <> 'resolved' then
    raise exception 'An incident must be resolved before it can be closed';
  end if;
  if p_status = 'fixing' and v_previous_status not in ('investigating','fixing','monitoring') then
    raise exception 'An incident must be investigated before repair begins';
  end if;
  if p_status = 'monitoring' and v_previous_status not in ('fixing','monitoring') then
    raise exception 'An incident must enter fixing before monitoring';
  end if;
  if p_status = 'resolved' and v_previous_status not in ('investigating','fixing','monitoring','referred','resolved') then
    raise exception 'An incident must be investigated before it can be resolved';
  end if;

  update public.admin_incidents
  set status = p_status,
      outcome_note = coalesce(nullif(trim(p_note), ''), outcome_note),
      assigned_to = coalesce(v_assigned_to, assigned_to),
      updated_at = now(),
      resolved_at = case when p_status in ('resolved','closed') then now() else null end
  where id = p_incident_id;

  insert into public.admin_incident_events(
    incident_id, event_type, previous_status, new_status, note, assigned_to, actor_id
  ) values (
    p_incident_id,
    case when p_assigned_to is not null and p_status = v_previous_status then 'assigned' else 'status_changed' end,
    v_previous_status,
    p_status,
    nullif(trim(p_note), ''),
    coalesce(v_assigned_to, (select i.assigned_to from public.admin_incidents i where i.id=p_incident_id)),
    auth.uid()
  );

  perform public.rabta_admin_write_audit(
    'incident.lifecycle_updated',
    'incident',
    p_incident_id::text,
    jsonb_build_object('previous_status',v_previous_status,'status',p_status,'assigned_to',coalesce(v_assigned_to::text,'unchanged'))
  );
end;
$$;

revoke all on function public.rabta_admin_record_incident_created() from public, anon, authenticated;
revoke all on function public.rabta_admin_list_incident_events(uuid) from public, anon, authenticated;
revoke all on function public.rabta_admin_update_incident_lifecycle(uuid,text,text,uuid) from public, anon, authenticated;
grant execute on function public.rabta_admin_list_incident_events(uuid) to authenticated;
grant execute on function public.rabta_admin_update_incident_lifecycle(uuid,text,text,uuid) to authenticated;

commit;
