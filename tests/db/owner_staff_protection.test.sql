-- Structural/security checks for single Platform Owner protection.
-- Run after database/rabta-admin-migrations/09-owner-protection-and-staff-management.sql.
do $$
declare
  v_assign text;
  v_active text;
begin
  if not exists(
    select 1 from pg_indexes
    where schemaname='public' and indexname='admin_staff_single_owner_record' and indexdef ilike '%unique%'
  ) then
    raise exception 'Single Owner unique index is missing';
  end if;

  if (select count(*) from public.admin_staff where role_key='owner') <> 1
     or (select count(*) from public.admin_staff where role_key='owner' and is_active) <> 1 then
    raise exception 'Exactly one active Platform Owner must remain';
  end if;

  select pg_get_functiondef('public.rabta_admin_assign_existing_staff(uuid,text,text,boolean)'::regprocedure)
    into v_assign;
  select pg_get_functiondef('public.rabta_admin_set_staff_active(uuid,boolean)'::regprocedure)
    into v_active;
  if position('A second Owner cannot be created' in v_assign) = 0
     or position('cannot be demoted or deactivated' in v_assign) = 0 then
    raise exception 'Staff assignment must protect the single Owner identity';
  end if;
  if position('role_key=''owner''' in replace(v_active,' ','')) = 0
     or position('cannot be deactivated' in v_active) = 0 then
    raise exception 'Staff activation RPC must protect the Owner account';
  end if;
end;
$$;
