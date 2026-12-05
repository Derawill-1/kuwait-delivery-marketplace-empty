-- Post-migration structural/security regression checks for the incident lifecycle.
-- Run only after database/rabta-admin-migrations/04-incident-repairs-maintenance-lifecycle.sql.
do $$
declare
  v_status_check text;
  v_rls boolean;
  v_definer boolean;
  v_trigger boolean;
begin
  select pg_get_constraintdef(c.oid) into v_status_check
  from pg_constraint c
  where c.conrelid = 'public.admin_incidents'::regclass
    and c.conname = 'admin_incidents_status_check';
  if v_status_check is null
     or position('fixing' in v_status_check) = 0
     or position('monitoring' in v_status_check) = 0 then
    raise exception 'Incident lifecycle status constraint is missing fixing/monitoring';
  end if;

  select c.relrowsecurity into v_rls
  from pg_class c
  where c.oid = 'public.admin_incident_events'::regclass;
  if coalesce(v_rls, false) is not true then
    raise exception 'Incident events table must have RLS enabled';
  end if;

  if has_table_privilege('anon','public.admin_incident_events','SELECT')
     or has_table_privilege('authenticated','public.admin_incident_events','SELECT') then
    raise exception 'Incident events must not be directly readable through table grants';
  end if;

  if to_regprocedure('public.rabta_admin_list_incident_events(uuid)') is null
     or to_regprocedure('public.rabta_admin_update_incident_lifecycle(uuid,text,text,uuid)') is null then
    raise exception 'Incident lifecycle RPCs are missing';
  end if;

  select p.prosecdef into v_definer
  from pg_proc p
  where p.oid = 'public.rabta_admin_update_incident_lifecycle(uuid,text,text,uuid)'::regprocedure;
  if v_definer is not true then
    raise exception 'Lifecycle update RPC must execute under its reviewed privileged boundary';
  end if;

  if has_function_privilege('anon','public.rabta_admin_list_incident_events(uuid)','EXECUTE')
     or has_function_privilege('anon','public.rabta_admin_update_incident_lifecycle(uuid,text,text,uuid)','EXECUTE') then
    raise exception 'Anonymous users must not execute incident lifecycle RPCs';
  end if;
  if not has_function_privilege('authenticated','public.rabta_admin_list_incident_events(uuid)','EXECUTE')
     or not has_function_privilege('authenticated','public.rabta_admin_update_incident_lifecycle(uuid,text,text,uuid)','EXECUTE') then
    raise exception 'Authenticated role must be able to call permission-checked lifecycle RPCs';
  end if;

  select exists(
    select 1 from pg_trigger t
    where t.tgrelid='public.admin_incidents'::regclass
      and t.tgname='rabta_admin_incident_created_event'
      and not t.tgisinternal
  ) into v_trigger;
  if not v_trigger then
    raise exception 'Incident creation timeline trigger is missing';
  end if;
end;
$$;
