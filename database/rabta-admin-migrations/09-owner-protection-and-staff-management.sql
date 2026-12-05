-- RABTA Departments & Staff — protect the single Platform Owner identity.
-- The current staff form manages departmental roles only. Ownership transfer is intentionally not implemented here.
begin;

-- The reviewed dev database currently has one active Owner. Fail safely if duplicate owner records exist.
create unique index if not exists admin_staff_single_owner_record
  on public.admin_staff(role_key)
  where role_key='owner';

create or replace function public.rabta_admin_assign_existing_staff(
  p_user_id uuid,
  p_full_name text,
  p_role_key text,
  p_is_active boolean default true
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_target_role text;
begin
  if not public.rabta_admin_has_permission('staff.manage') then
    raise exception 'Only authorized administrators may manage staff';
  end if;
  if p_user_id is null or p_is_active is null then
    raise exception 'A staff identity and active state are required';
  end if;
  if nullif(trim(coalesce(p_full_name,'')),'') is null or length(trim(p_full_name)) > 160 then
    raise exception 'Enter a staff name between 1 and 160 characters';
  end if;
  if not exists(select 1 from auth.users where id=p_user_id) then
    raise exception 'Auth user does not exist; create/invite the identity securely first';
  end if;
  if not exists(select 1 from public.admin_roles where role_key=p_role_key) then
    raise exception 'Unknown staff role';
  end if;

  select s.role_key into v_target_role
  from public.admin_staff s
  where s.user_id=p_user_id
  for update;

  if v_target_role='owner' then
    if not exists(select 1 from public.admin_staff o where o.user_id=auth.uid() and o.role_key='owner' and o.is_active) then
      raise exception 'Only the active Platform Owner may edit the Owner identity';
    end if;
    if p_role_key<>'owner' or p_is_active is not true then
      raise exception 'The single Platform Owner cannot be demoted or deactivated through staff management';
    end if;
  elsif p_role_key='owner' then
    raise exception 'A second Owner cannot be created. Ownership transfer requires a separate controlled process';
  end if;

  if p_user_id=auth.uid() and (p_role_key<>'owner' or p_is_active is not true) then
    raise exception 'You cannot demote or deactivate your own administrator account';
  end if;

  insert into public.admin_staff(user_id,full_name,role_key,is_active,created_by)
  values(p_user_id,trim(p_full_name),p_role_key,p_is_active,auth.uid())
  on conflict(user_id) do update
    set full_name=excluded.full_name,
        role_key=excluded.role_key,
        is_active=excluded.is_active;

  perform public.rabta_admin_write_audit(
    'staff.assignment_changed',
    'admin_staff',
    p_user_id::text,
    jsonb_build_object('role_key',p_role_key,'is_active',p_is_active)
  );
end;
$$;

create or replace function public.rabta_admin_set_staff_active(
  p_user_id uuid,
  p_is_active boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
begin
  if not public.rabta_admin_has_permission('staff.manage') then
    raise exception 'Permission denied';
  end if;
  if p_user_id is null or p_is_active is null then
    raise exception 'A staff identity and active state are required';
  end if;
  select s.role_key into v_role
  from public.admin_staff s
  where s.user_id=p_user_id
  for update;
  if not found then raise exception 'Staff account not found'; end if;
  if v_role='owner' and p_is_active is false then
    raise exception 'The single Platform Owner cannot be deactivated through staff management';
  end if;
  if p_user_id=auth.uid() and p_is_active is false then
    raise exception 'You cannot deactivate your own administrator account';
  end if;

  update public.admin_staff set is_active=p_is_active where user_id=p_user_id;
  perform public.rabta_admin_write_audit(
    'staff.active_status_changed',
    'admin_staff',
    p_user_id::text,
    jsonb_build_object('is_active',p_is_active)
  );
end;
$$;

commit;
