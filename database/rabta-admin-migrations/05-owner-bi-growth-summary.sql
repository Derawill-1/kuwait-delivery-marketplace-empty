-- RABTA Owner BI & Growth Summary
-- Additive read-only reporting RPC. No writes, estimates, or AI-generated values.
-- Apply after 04-incident-repairs-maintenance-lifecycle.sql.
begin;

create or replace function public.rabta_owner_bi_summary(
  p_from date,
  p_to date
)
returns table(metric_key text, metric_value numeric, metric_unit text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_start timestamptz;
  v_end timestamptz;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not exists (
    select 1 from public.admin_staff s
    where s.user_id = auth.uid() and s.is_active = true and s.role_key = 'owner'
  ) then
    raise exception 'Only the Platform Owner can view platform BI reports';
  end if;
  if p_from is null or p_to is null or p_to < p_from then
    raise exception 'A valid reporting date range is required';
  end if;
  if p_to - p_from > 365 then
    raise exception 'Reporting range cannot exceed 366 calendar days';
  end if;

  v_start := p_from::timestamp at time zone 'Asia/Kuwait';
  v_end := (p_to + 1)::timestamp at time zone 'Asia/Kuwait';

  return query
  select 'orders_total'::text, count(*)::numeric, 'count'::text
  from public.delivery_orders o where o.created_at >= v_start and o.created_at < v_end
  union all
  select 'orders_active', count(*)::numeric, 'count'
  from public.delivery_orders o
  where o.created_at >= v_start and o.created_at < v_end
    and o.status in ('pending','confirmed','assigned','picked_up','in_transit')
  union all
  select 'orders_delivered', count(*)::numeric, 'count'
  from public.delivery_orders o
  where o.created_at >= v_start and o.created_at < v_end and o.delivered_at is not null
  union all
  select 'orders_cancelled', count(*)::numeric, 'count'
  from public.delivery_orders o
  where o.created_at >= v_start and o.created_at < v_end and o.status = 'cancelled'
  union all
  select 'orders_returned', count(*)::numeric, 'count'
  from public.delivery_orders o
  where o.created_at >= v_start and o.created_at < v_end and o.returned_at is not null
  union all
  select 'vendors_with_orders', count(distinct o.vendor_user_id)::numeric, 'count'
  from public.delivery_orders o where o.created_at >= v_start and o.created_at < v_end
  union all
  select 'riders_with_accepted_tasks', count(distinct t.rider_user_id)::numeric, 'count'
  from public.rider_tasks t
  where t.rider_user_id is not null and t.accepted_at >= v_start and t.accepted_at < v_end
  union all
  select 'paid_delivery_fees_kwd', coalesce(sum(o.rabta_service_fee),0)::numeric, 'KWD'
  from public.delivery_orders o
  where o.created_at >= v_start and o.created_at < v_end and o.payment_status = 'paid'
  union all
  select 'recorded_platform_fees_kwd', coalesce(sum(o.platform_fee),0)::numeric, 'KWD'
  from public.delivery_orders o
  where o.created_at >= v_start and o.created_at < v_end and o.payment_status = 'paid'
  union all
  select 'recorded_rider_pay_kwd', coalesce(sum(o.rider_pay),0)::numeric, 'KWD'
  from public.delivery_orders o
  where o.created_at >= v_start and o.created_at < v_end and o.payment_status = 'paid'
  union all
  select 'rider_earnings_recorded_kwd', coalesce(sum(e.amount),0)::numeric, 'KWD'
  from public.rider_earnings e where e.created_at >= v_start and e.created_at < v_end
  union all
  select 'rider_payouts_paid_kwd', coalesce(sum(p.amount),0)::numeric, 'KWD'
  from public.rider_payouts p
  where p.status = 'paid' and p.processed_at >= v_start and p.processed_at < v_end
  union all
  select 'pending_vendor_payment_reviews_kwd', coalesce(sum(v.amount),0)::numeric, 'KWD'
  from public.vendor_payment_records v
  where v.status = 'pending_review' and v.submitted_at >= v_start and v.submitted_at < v_end
  union all
  select 'vendor_wallet_liability_snapshot_kwd',
    coalesce(sum(case when t.direction='credit' then t.amount else -t.amount end),0)::numeric, 'KWD'
  from public.vendor_wallet_transactions t;
end;
$$;

revoke all on function public.rabta_owner_bi_summary(date,date) from public, anon, authenticated;
grant execute on function public.rabta_owner_bi_summary(date,date) to authenticated;

commit;
