-- RABTA Fraud & Risk — human-reviewed suspicion queue only.
-- No automated guilt finding, rider suspension, payment hold or adverse action is performed.
-- Apply after 04-incident-repairs-maintenance-lifecycle.sql.
begin;

create or replace function public.rabta_admin_list_fraud_risk_cases(
  p_status text default null,
  p_limit integer default 100
)
returns table(
  id uuid,
  category text,
  severity text,
  status text,
  description text,
  order_id uuid,
  rider_user_id uuid,
  vendor_user_id uuid,
  assigned_to uuid,
  outcome_note text,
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
    select i.id,i.category,i.severity,i.status,i.description,i.order_id,
      i.rider_user_id,i.vendor_user_id,i.assigned_to,i.outcome_note,i.created_at,i.updated_at
    from public.admin_incidents i
    where i.category='fraud_suspicion'
      and (p_status is null or i.status=p_status)
    order by i.created_at desc
    limit greatest(1,least(coalesce(p_limit,100),250));
end;
$$;

create or replace function public.rabta_admin_review_fraud_risk_case(
  p_incident_id uuid,
  p_decision text,
  p_note text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_previous_status text;
  v_new_status text;
  v_assigned_to uuid;
begin
  if not public.rabta_admin_has_permission('incidents.manage') then
    raise exception 'Permission denied';
  end if;
  if p_incident_id is null then raise exception 'Incident ID is required'; end if;
  if p_decision is null or p_decision not in ('investigate','substantiated','not_substantiated') then
    raise exception 'Invalid fraud/risk review decision';
  end if;
  if p_note is not null and length(trim(p_note)) > 2000 then
    raise exception 'Review note must be 2000 characters or fewer';
  end if;
  if p_decision in ('substantiated','not_substantiated')
     and nullif(trim(coalesce(p_note,'')),'') is null then
    raise exception 'A human review note is required for a final decision';
  end if;

  select i.status,i.assigned_to into v_previous_status,v_assigned_to
  from public.admin_incidents i
  where i.id=p_incident_id and i.category='fraud_suspicion'
  for update;
  if not found then raise exception 'Fraud/risk case not found'; end if;

  if v_previous_status in ('resolved','closed') and p_decision='investigate'
     and nullif(trim(coalesce(p_note,'')),'') is null then
    raise exception 'A reason is required to reopen a closed review';
  end if;

  v_new_status := case
    when p_decision='investigate' then 'investigating'
    when p_decision='substantiated' then 'resolved'
    when p_decision='not_substantiated' then 'closed'
  end;

  update public.admin_incidents
  set status=v_new_status,
      outcome_note=coalesce(nullif(trim(p_note),''),outcome_note),
      updated_at=now(),
      resolved_at=case when p_decision in ('substantiated','not_substantiated') then now() else null end
  where id=p_incident_id;

  insert into public.admin_incident_events(
    incident_id,event_type,previous_status,new_status,note,assigned_to,actor_id
  ) values (
    p_incident_id,'status_changed',v_previous_status,v_new_status,
    nullif(trim(p_note),''),v_assigned_to,auth.uid()
  );

  perform public.rabta_admin_write_audit(
    'fraud_risk.human_reviewed',
    'incident',
    p_incident_id::text,
    jsonb_build_object('decision',p_decision,'previous_status',v_previous_status,'status',v_new_status)
  );
end;
$$;

revoke all on function public.rabta_admin_list_fraud_risk_cases(text,integer) from public,anon,authenticated;
revoke all on function public.rabta_admin_review_fraud_risk_case(uuid,text,text) from public,anon,authenticated;
grant execute on function public.rabta_admin_list_fraud_risk_cases(text,integer) to authenticated;
grant execute on function public.rabta_admin_review_fraud_risk_case(uuid,text,text) to authenticated;

commit;
