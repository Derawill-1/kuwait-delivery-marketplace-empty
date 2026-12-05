-- Structural/security checks for the human-reviewed Fraud & Risk queue.
-- Run after database/rabta-admin-migrations/08-fraud-risk-human-review.sql.
do $$
declare
  v_list text;
  v_review text;
begin
  if to_regprocedure('public.rabta_admin_list_fraud_risk_cases(text,integer)') is null
     or to_regprocedure('public.rabta_admin_review_fraud_risk_case(uuid,text,text)') is null then
    raise exception 'Fraud/risk review RPCs are missing';
  end if;
  select pg_get_functiondef('public.rabta_admin_list_fraud_risk_cases(text,integer)'::regprocedure) into v_list;
  select pg_get_functiondef('public.rabta_admin_review_fraud_risk_case(uuid,text,text)'::regprocedure) into v_review;

  if position('incidents.view' in v_list) = 0 or position('fraud_suspicion' in v_list) = 0 then
    raise exception 'Fraud/risk queue must be permission-checked and category-filtered';
  end if;
  if position('incidents.manage' in v_review) = 0
     or position('admin_incident_events' in v_review) = 0
     or position('rabta_admin_write_audit' in v_review) = 0 then
    raise exception 'Human review must require manage permission and create event/audit history';
  end if;
  if position('substantiated' in v_review) = 0
     or position('not_substantiated' in v_review) = 0
     or position('human review note is required' in lower(v_review)) = 0 then
    raise exception 'Final review outcomes must require an explicit human note';
  end if;
  if position('update public.rider_profiles' in lower(v_review)) > 0
     or position('update public.vendor_profiles' in lower(v_review)) > 0 then
    raise exception 'Fraud review must not automatically suspend or restrict Riders or Vendors';
  end if;
  if has_function_privilege('anon','public.rabta_admin_list_fraud_risk_cases(text,integer)','EXECUTE')
     or has_function_privilege('anon','public.rabta_admin_review_fraud_risk_case(uuid,text,text)','EXECUTE') then
    raise exception 'Anonymous users must not access Fraud & Risk administration RPCs';
  end if;
end;
$$;
