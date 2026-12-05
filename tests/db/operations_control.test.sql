-- Structural/security checks for the first server-enforced Operations Control Centre switch.
-- Run after database/rabta-admin-migrations/06-owner-task-acceptance-control.sql.
do $$
declare
  v_control_def text;
  v_accept_def text;
  v_definer boolean;
begin
  if to_regprocedure('public.rabta_owner_set_task_acceptance_enabled(boolean,text)') is null then
    raise exception 'Owner task acceptance control RPC is missing';
  end if;

  if not exists (
    select 1 from public.platform_settings
    where setting_key='rider_task_acceptance_enabled'
      and setting_value in ('1'::jsonb,'true'::jsonb)
  ) then
    raise exception 'Task acceptance control must default to enabled';
  end if;

  select pg_get_functiondef('public.rabta_owner_set_task_acceptance_enabled(boolean,text)'::regprocedure)
    into v_control_def;
  if position('role_key = ''owner''' in v_control_def) = 0
     or position('admin_audit_log' in v_control_def) = 0 then
    raise exception 'Control RPC must enforce active Owner access and write an audit event';
  end if;

  if has_function_privilege('anon','public.rabta_owner_set_task_acceptance_enabled(boolean,text)','EXECUTE')
     or not has_function_privilege('authenticated','public.rabta_owner_set_task_acceptance_enabled(boolean,text)','EXECUTE') then
    raise exception 'Control RPC grants are incorrect';
  end if;

  select pg_get_functiondef('public.rider_accept_task(uuid,uuid[])'::regprocedure)
    into v_accept_def;
  if position('rider_task_acceptance_enabled' in v_accept_def) = 0
     or position('for share' in lower(v_accept_def)) = 0
     or position('rabta_dispatch_allowed' in v_accept_def) = 0 then
    raise exception 'Rider acceptance must lock/read the control and preserve payment dispatch gating';
  end if;

  if position('already accepted remains unaffected' in lower(v_accept_def)) = 0 then
    raise exception 'Pause rejection must explicitly preserve already accepted tasks';
  end if;
  if not has_function_privilege('authenticated','public.rider_accept_task(uuid,uuid[])','EXECUTE') then
    raise exception 'Rider task acceptance execution grant was not preserved';
  end if;
end;
$$;
