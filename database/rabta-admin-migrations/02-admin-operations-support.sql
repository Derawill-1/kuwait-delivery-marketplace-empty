begin;

-- Additive admin operations, support, compliance and staff-management foundation.
-- Does not alter existing delivery/rider workflow functions or existing RLS policies.

update public.admin_roles
set permissions = array(select distinct p from unnest(permissions || case role_key
  when 'owner' then array['*']::text[]
  when 'operations_manager' then array['orders.view','orders.manage','tasks.manage','issues.view','issues.manage','dashboard.view']::text[]
  when 'customer_care' then array['support.view','support.manage','disputes.view','disputes.manage','orders.view','vendors.view','riders.view']::text[]
  when 'rider_vendor_manager' then array['riders.view','riders.manage','riders.verify','vendors.view','vendors.manage']::text[]
  when 'compliance_officer' then array['incidents.view','incidents.manage','disputes.view','accounts.restrict']::text[]
  when 'finance_manager' then array['finance.view','payouts.view','payouts.manage','reports.finance']::text[]
  when 'system_admin' then array['dashboard.view','settings.view']::text[]
  else array[]::text[] end) p order by p)
where role_key in ('owner','operations_manager','customer_care','rider_vendor_manager','compliance_officer','finance_manager','system_admin');

create table if not exists public.admin_support_cases (
 id uuid primary key default gen_random_uuid(),
 case_number text not null unique default ('SUP-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,10))),
 category text not null check(category in ('delivery','payment','rider','vendor','account','safety','other')),
 priority text not null default 'normal' check(priority in ('low','normal','high','urgent')),
 status text not null default 'open' check(status in ('open','in_progress','waiting','resolved','closed')),
 subject text not null,
 description text not null,
 order_id uuid references public.delivery_orders(id) on delete set null,
 vendor_user_id uuid references public.vendor_profiles(user_id) on delete set null,
 rider_user_id uuid references public.rider_profiles(user_id) on delete set null,
 assigned_to uuid references public.admin_staff(user_id) on delete set null,
 resolution_note text,
 created_by uuid references auth.users(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 resolved_at timestamptz
);
create index if not exists admin_support_cases_status_time on public.admin_support_cases(status, priority, created_at desc);

create table if not exists public.admin_incidents (
 id uuid primary key default gen_random_uuid(),
 incident_number text not null unique default ('INC-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,10))),
 category text not null check(category in ('safety','fraud_suspicion','harassment','damage','misconduct','account_abuse','other')),
 severity text not null default 'medium' check(severity in ('low','medium','high','critical')),
 status text not null default 'open' check(status in ('open','investigating','referred','resolved','closed')),
 description text not null,
 order_id uuid references public.delivery_orders(id) on delete set null,
 vendor_user_id uuid references public.vendor_profiles(user_id) on delete set null,
 rider_user_id uuid references public.rider_profiles(user_id) on delete set null,
 assigned_to uuid references public.admin_staff(user_id) on delete set null,
 outcome_note text,
 created_by uuid references auth.users(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 resolved_at timestamptz
);
create index if not exists admin_incidents_status_time on public.admin_incidents(status, severity, created_at desc);

alter table public.admin_support_cases enable row level security;
alter table public.admin_incidents enable row level security;
revoke all on public.admin_support_cases, public.admin_incidents from anon, authenticated;

create or replace function public.rabta_admin_write_audit(p_action text,p_target_type text,p_target_id text,p_details jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
 if not public.rabta_admin_is_active() then raise exception 'Active administrator required'; end if;
 insert into public.admin_audit_log(actor_id,action,target_type,target_id,details)
 values(auth.uid(),p_action,p_target_type,p_target_id,coalesce(p_details,'{}'::jsonb));
end; $$;

create or replace function public.rabta_admin_list_operations(p_status text default null,p_limit integer default 100)
returns table(order_id uuid,order_number text,status text,created_at timestamptz,scheduled_date date,customer_name text,delivery_address text,vendor_name text,vendor_number text,route_distance_km numeric,estimated_duration_minutes integer)
language plpgsql stable security definer set search_path = '' as $$
begin
 if not public.rabta_admin_has_permission('orders.view') then raise exception 'Permission denied'; end if;
 return query select o.id,o.order_number,o.status,o.created_at,o.scheduled_date,o.customer_name,o.delivery_address,v.business_name,v.vendor_number,o.route_distance_km,o.estimated_duration_minutes
 from public.delivery_orders o join public.vendor_profiles v on v.user_id=o.vendor_user_id
 where p_status is null or o.status=p_status
 order by o.created_at desc limit greatest(1,least(coalesce(p_limit,100),250));
end; $$;

create or replace function public.rabta_admin_list_support_cases(p_status text default null,p_limit integer default 100)
returns setof public.admin_support_cases language plpgsql stable security definer set search_path = '' as $$
begin
 if not public.rabta_admin_has_permission('support.view') then raise exception 'Permission denied'; end if;
 return query select * from public.admin_support_cases where p_status is null or status=p_status order by created_at desc limit greatest(1,least(coalesce(p_limit,100),250));
end; $$;

create or replace function public.rabta_admin_upsert_support_case(p_case_id uuid,p_category text,p_priority text,p_subject text,p_description text,p_order_id uuid,p_vendor_user_id uuid,p_rider_user_id uuid,p_assigned_to uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
 if not public.rabta_admin_has_permission('support.manage') then raise exception 'Permission denied'; end if;
 if p_case_id is null then
  insert into public.admin_support_cases(category,priority,subject,description,order_id,vendor_user_id,rider_user_id,assigned_to,created_by)
  values(p_category,p_priority,p_subject,p_description,p_order_id,p_vendor_user_id,p_rider_user_id,p_assigned_to,auth.uid()) returning id into v_id;
 else
  update public.admin_support_cases set category=p_category,priority=p_priority,subject=p_subject,description=p_description,order_id=p_order_id,vendor_user_id=p_vendor_user_id,rider_user_id=p_rider_user_id,assigned_to=p_assigned_to,updated_at=now()
  where id=p_case_id returning id into v_id;
  if v_id is null then raise exception 'Support case not found'; end if;
 end if;
 perform public.rabta_admin_write_audit(case when p_case_id is null then 'support.case_created' else 'support.case_updated' end,'support_case',v_id::text,jsonb_build_object('category',p_category,'priority',p_priority));
 return v_id;
end; $$;

create or replace function public.rabta_admin_update_support_case(p_case_id uuid,p_status text,p_resolution_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
 if not public.rabta_admin_has_permission('support.manage') then raise exception 'Permission denied'; end if;
 if p_status not in ('open','in_progress','waiting','resolved','closed') then raise exception 'Invalid status'; end if;
 update public.admin_support_cases set status=p_status,resolution_note=p_resolution_note,updated_at=now(),resolved_at=case when p_status in ('resolved','closed') then now() else null end where id=p_case_id;
 if not found then raise exception 'Support case not found'; end if;
 perform public.rabta_admin_write_audit('support.case_status_changed','support_case',p_case_id::text,jsonb_build_object('status',p_status));
end; $$;

create or replace function public.rabta_admin_list_incidents(p_status text default null,p_limit integer default 100)
returns setof public.admin_incidents language plpgsql stable security definer set search_path = '' as $$
begin
 if not public.rabta_admin_has_permission('incidents.view') then raise exception 'Permission denied'; end if;
 return query select * from public.admin_incidents where p_status is null or status=p_status order by created_at desc limit greatest(1,least(coalesce(p_limit,100),250));
end; $$;

create or replace function public.rabta_admin_create_incident(p_category text,p_severity text,p_description text,p_order_id uuid default null,p_vendor_user_id uuid default null,p_rider_user_id uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
 if not public.rabta_admin_has_permission('incidents.manage') then raise exception 'Permission denied'; end if;
 insert into public.admin_incidents(category,severity,description,order_id,vendor_user_id,rider_user_id,created_by)
 values(p_category,p_severity,p_description,p_order_id,p_vendor_user_id,p_rider_user_id,auth.uid()) returning id into v_id;
 perform public.rabta_admin_write_audit('compliance.incident_created','incident',v_id::text,jsonb_build_object('category',p_category,'severity',p_severity));
 return v_id;
end; $$;

create or replace function public.rabta_admin_update_incident(p_incident_id uuid,p_status text,p_outcome_note text default null,p_assigned_to uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
 if not public.rabta_admin_has_permission('incidents.manage') then raise exception 'Permission denied'; end if;
 if p_status not in ('open','investigating','referred','resolved','closed') then raise exception 'Invalid status'; end if;
 update public.admin_incidents set status=p_status,outcome_note=p_outcome_note,assigned_to=p_assigned_to,updated_at=now(),resolved_at=case when p_status in ('resolved','closed') then now() else null end where id=p_incident_id;
 if not found then raise exception 'Incident not found'; end if;
 perform public.rabta_admin_write_audit('compliance.incident_updated','incident',p_incident_id::text,jsonb_build_object('status',p_status));
end; $$;

create or replace function public.rabta_admin_list_staff()
returns table(user_id uuid,full_name text,role_key text,role_name text,is_active boolean,created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
 if not public.rabta_admin_has_permission('staff.view') then raise exception 'Permission denied'; end if;
 return query select s.user_id,s.full_name,s.role_key,r.role_name,s.is_active,s.created_at from public.admin_staff s join public.admin_roles r on r.role_key=s.role_key order by s.created_at;
end; $$;

create or replace function public.rabta_admin_assign_existing_staff(p_user_id uuid,p_full_name text,p_role_key text,p_is_active boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
begin
 if not public.rabta_admin_has_permission('staff.manage') then raise exception 'Only authorized administrators may manage staff'; end if;
 if p_role_key='owner' and not public.rabta_admin_has_permission('staff.owner_manage') then raise exception 'Owner role assignment is restricted'; end if;
 if not exists(select 1 from auth.users where id=p_user_id) then raise exception 'Auth user does not exist; create/invite the identity securely first'; end if;
 if not exists(select 1 from public.admin_roles where role_key=p_role_key) then raise exception 'Unknown staff role'; end if;
 insert into public.admin_staff(user_id,full_name,role_key,is_active,created_by)
 values(p_user_id,p_full_name,p_role_key,p_is_active,auth.uid())
 on conflict(user_id) do update set full_name=excluded.full_name,role_key=excluded.role_key,is_active=excluded.is_active;
 perform public.rabta_admin_write_audit('staff.assignment_changed','admin_staff',p_user_id::text,jsonb_build_object('role_key',p_role_key,'is_active',p_is_active));
end; $$;

create or replace function public.rabta_admin_set_staff_active(p_user_id uuid,p_is_active boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
 if not public.rabta_admin_has_permission('staff.manage') then raise exception 'Permission denied'; end if;
 if p_user_id=auth.uid() and not p_is_active then raise exception 'You cannot deactivate your own administrator account'; end if;
 update public.admin_staff set is_active=p_is_active where user_id=p_user_id;
 if not found then raise exception 'Staff account not found'; end if;
 perform public.rabta_admin_write_audit('staff.active_status_changed','admin_staff',p_user_id::text,jsonb_build_object('is_active',p_is_active));
end; $$;

-- Only explicit function execution is exposed; tables remain inaccessible directly.
revoke all on function public.rabta_admin_write_audit(text,text,text,jsonb) from public,anon,authenticated;
revoke all on function public.rabta_admin_list_operations(text,integer) from public,anon,authenticated;
revoke all on function public.rabta_admin_list_support_cases(text,integer) from public,anon,authenticated;
revoke all on function public.rabta_admin_upsert_support_case(uuid,text,text,text,text,uuid,uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function public.rabta_admin_update_support_case(uuid,text,text) from public,anon,authenticated;
revoke all on function public.rabta_admin_list_incidents(text,integer) from public,anon,authenticated;
revoke all on function public.rabta_admin_create_incident(text,text,text,uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function public.rabta_admin_update_incident(uuid,text,text,uuid) from public,anon,authenticated;
revoke all on function public.rabta_admin_list_staff() from public,anon,authenticated;
revoke all on function public.rabta_admin_assign_existing_staff(uuid,text,text,boolean) from public,anon,authenticated;
revoke all on function public.rabta_admin_set_staff_active(uuid,boolean) from public,anon,authenticated;
grant execute on function public.rabta_admin_list_operations(text,integer),public.rabta_admin_list_support_cases(text,integer),public.rabta_admin_upsert_support_case(uuid,text,text,text,text,uuid,uuid,uuid,uuid),public.rabta_admin_update_support_case(uuid,text,text),public.rabta_admin_list_incidents(text,integer),public.rabta_admin_create_incident(text,text,text,uuid,uuid,uuid),public.rabta_admin_update_incident(uuid,text,text,uuid),public.rabta_admin_list_staff(),public.rabta_admin_assign_existing_staff(uuid,text,text,boolean),public.rabta_admin_set_staff_active(uuid,boolean) to authenticated;

commit;
