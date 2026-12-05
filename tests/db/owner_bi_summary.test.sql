-- Post-migration structural/security checks for owner BI summary.
-- Run after database/rabta-admin-migrations/05-owner-bi-growth-summary.sql.
do $$
declare
  v_definer boolean;
  v_definition text;
begin
  if to_regprocedure('public.rabta_owner_bi_summary(date,date)') is null then
    raise exception 'Owner BI summary RPC is missing';
  end if;
  select p.prosecdef, pg_get_functiondef(p.oid)
    into v_definer, v_definition
  from pg_proc p
  where p.oid = 'public.rabta_owner_bi_summary(date,date)'::regprocedure;
  if v_definer is not true then
    raise exception 'BI summary must use the reviewed database permission boundary';
  end if;
  if position('role_key = ''owner''' in v_definition) = 0 then
    raise exception 'BI summary must explicitly restrict access to the Platform Owner';
  end if;
  if position('Asia/Kuwait' in v_definition) = 0 then
    raise exception 'BI date windows must use Kuwait local calendar days';
  end if;
  if has_function_privilege('anon','public.rabta_owner_bi_summary(date,date)','EXECUTE') then
    raise exception 'Anonymous users must not execute owner BI summary';
  end if;
  if not has_function_privilege('authenticated','public.rabta_owner_bi_summary(date,date)','EXECUTE') then
    raise exception 'Authenticated role must be able to call the owner-checked BI RPC';
  end if;
end;
$$;
