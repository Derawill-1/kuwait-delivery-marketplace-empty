-- Post-migration security/structure checks for Rider Safety & Emergency Response.
-- Run after database/rabta-admin-migrations/07-rider-emergency-response.sql.
do $$
declare
  v_rls boolean;
  v_report_def text;
  v_admin_def text;
begin
  if to_regclass('public.rider_emergency_reports') is null then
    raise exception 'Rider emergency report table is missing';
  end if;
  select c.relrowsecurity into v_rls
  from pg_class c where c.oid='public.rider_emergency_reports'::regclass;
  if v_rls is not true then raise exception 'Rider emergency reports must have RLS enabled'; end if;
  if has_table_privilege('anon','public.rider_emergency_reports','SELECT')
     or has_table_privilege('authenticated','public.rider_emergency_reports','SELECT') then
    raise exception 'Emergency report records must not be directly readable';
  end if;

  if to_regprocedure('public.rider_report_emergency(uuid,text,text,double precision,double precision)') is null
     or to_regprocedure('public.rabta_admin_list_rider_emergency_reports(text,integer)') is null
     or to_regprocedure('public.rabta_admin_update_rider_emergency_report(uuid,text,text)') is null then
    raise exception 'Emergency response RPCs are missing';
  end if;

  select pg_get_functiondef('public.rider_report_emergency(uuid,text,text,double precision,double precision)'::regprocedure)
    into v_report_def;
  if position('auth.uid()' in v_report_def) = 0
     or position('rider_tasks' in v_report_def) = 0
     or position('admin_incidents' in v_report_def) = 0
     or position('admin_support_cases' in v_report_def) = 0
     or position('notifications' in v_report_def) = 0 then
    raise exception 'Rider emergency RPC must bind the caller and create linked Admin records/notifications';
  end if;

  if has_function_privilege('anon','public.rider_report_emergency(uuid,text,text,double precision,double precision)','EXECUTE')
     or not has_function_privilege('authenticated','public.rider_report_emergency(uuid,text,text,double precision,double precision)','EXECUTE') then
    raise exception 'Rider emergency submission grants are incorrect';
  end if;

  select pg_get_functiondef('public.rabta_admin_update_rider_emergency_report(uuid,text,text)'::regprocedure)
    into v_admin_def;
  if position('rabta_admin_has_permission' in v_admin_def) = 0
     or position('incidents.manage' in v_admin_def) = 0
     or position('admin_incident_events' in v_admin_def) = 0 then
    raise exception 'Emergency response updates must be permission-checked and appended to incident history';
  end if;

  if has_function_privilege('anon','public.rabta_admin_list_rider_emergency_reports(text,integer)','EXECUTE')
     or has_function_privilege('anon','public.rabta_admin_update_rider_emergency_report(uuid,text,text)','EXECUTE') then
    raise exception 'Anonymous users must not access emergency administration RPCs';
  end if;
end;
$$;
