-- RABTA Finance + Automation Foundation
-- Apply in Supabase SQL Editor after the existing RABTA admin foundation.
-- This migration is additive: it does not replace delivery/rider workflow functions.
-- Financial actions are recorded; no bank/WAMD transfer is initiated by this SQL.

begin;

-- Extend existing role permissions without removing permissions already assigned.
update public.admin_roles
set permissions = array(
  select distinct p
  from unnest(permissions || case role_key
    when 'finance_manager' then array[
      'finance.view','finance.manage','payment_accounts.view',
      'wallets.view','wallets.manage','vendor_payments.view',
      'vendor_payments.manage','rider_earnings.view','payouts.view','payouts.manage',
      'payment_accounts.view','wallets.view','vendor_payments.view','reports.finance','audit.view'
    ]::text[]
    when 'customer_care' then array['support.view','support.manage','orders.view','vendors.view','riders.view']::text[]
    when 'operations_manager' then array['dashboard.view','orders.view','orders.manage','tasks.manage','issues.view','issues.manage','audit.view']::text[]
    when 'rider_vendor_manager' then array['riders.view','riders.manage','riders.verify','vendors.view','vendors.manage']::text[]
    when 'compliance_officer' then array['incidents.view','incidents.manage','disputes.view','accounts.restrict','audit.view']::text[]
    else array[]::text[]
  end) as p
  order by p
)
where role_key in ('finance_manager','customer_care','operations_manager','rider_vendor_manager','compliance_officer');

-- Owner-only permission keys are intentionally not assigned to staff roles.
-- The owner role retains its existing wildcard permission ['*'].

create table if not exists public.platform_payment_accounts (
  id uuid primary key default gen_random_uuid(),
  account_label text not null default 'RABTA receiving account',
  account_holder_name text not null,
  bank_name text,
  iban text,
  wamd_number text,
  currency text not null default 'KWD' check (currency = 'KWD'),
  payment_instructions text,
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id),
  constraint platform_payment_account_method_check check (
    nullif(trim(coalesce(iban,'')), '') is not null
    or nullif(trim(coalesce(wamd_number,'')), '') is not null
  )
);
create unique index if not exists platform_payment_accounts_one_active
  on public.platform_payment_accounts ((is_active)) where is_active = true;

create table if not exists public.vendor_wallets (
  vendor_user_id uuid primary key references public.vendor_profiles(user_id) on delete restrict,
  currency text not null default 'KWD' check (currency = 'KWD'),
  created_at timestamptz not null default now()
);

create table if not exists public.vendor_wallet_transactions (
  id uuid primary key default gen_random_uuid(),
  vendor_user_id uuid not null references public.vendor_profiles(user_id) on delete restrict,
  direction text not null check (direction in ('credit','debit')),
  transaction_type text not null check (transaction_type in (
    'cancellation_credit','wallet_use','manual_credit','manual_debit','reversal','adjustment'
  )),
  amount numeric(10,3) not null check (amount > 0),
  currency text not null default 'KWD' check (currency = 'KWD'),
  order_id uuid references public.delivery_orders(id) on delete restrict,
  reference text,
  idempotency_key text not null unique,
  description text,
  metadata jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create index if not exists vendor_wallet_transactions_vendor_time
  on public.vendor_wallet_transactions(vendor_user_id, created_at desc);

insert into public.vendor_wallets(vendor_user_id)
select user_id from public.vendor_profiles
on conflict (vendor_user_id) do nothing;

create or replace function public.rabta_create_vendor_wallet()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.vendor_wallets(vendor_user_id)
  values (new.user_id)
  on conflict (vendor_user_id) do nothing;
  return new;
end;
$$;
drop trigger if exists rabta_create_vendor_wallet_trigger on public.vendor_profiles;
create trigger rabta_create_vendor_wallet_trigger
after insert on public.vendor_profiles
for each row execute function public.rabta_create_vendor_wallet();

-- Payment records: a submitted receipt is not treated as received money until confirmed.
create table if not exists public.vendor_payment_records (
  id uuid primary key default gen_random_uuid(),
  vendor_user_id uuid not null references public.vendor_profiles(user_id) on delete restrict,
  amount numeric(10,3) not null check (amount > 0),
  currency text not null default 'KWD' check (currency = 'KWD'),
  payment_reference text not null,
  receipt_path text,
  status text not null default 'pending_review'
    check (status in ('pending_review','confirmed','rejected')),
  submitted_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id),
  review_note text,
  unique(vendor_user_id, payment_reference)
);
create index if not exists vendor_payment_records_status_time
  on public.vendor_payment_records(status, submitted_at desc);

-- Rider payout destinations are private. A changed destination returns to pending verification.
create table if not exists public.rider_payout_destinations (
  rider_user_id uuid primary key references public.rider_profiles(user_id) on delete restrict,
  payout_method text not null check (payout_method in ('WAMD','IBAN')),
  account_holder_name text not null,
  wamd_number text,
  bank_name text,
  iban text,
  verification_status text not null default 'pending'
    check (verification_status in ('pending','verified','rejected')),
  verification_note text,
  verified_by uuid references auth.users(id),
  verified_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint rider_payout_destination_fields check (
    (payout_method = 'WAMD' and nullif(trim(coalesce(wamd_number,'')), '') is not null)
    or
    (payout_method = 'IBAN' and nullif(trim(coalesce(iban,'')), '') is not null
      and nullif(trim(coalesce(bank_name,'')), '') is not null)
  )
);

-- Earnings are individual task/order records. Amount policy is deliberately not invented here.
create table if not exists public.rider_earnings (
  id uuid primary key default gen_random_uuid(),
  rider_user_id uuid not null references public.rider_profiles(user_id) on delete restrict,
  task_id uuid references public.rider_tasks(id) on delete restrict,
  order_id uuid references public.delivery_orders(id) on delete restrict,
  amount numeric(10,3) not null check (amount >= 0),
  currency text not null default 'KWD' check (currency = 'KWD'),
  earning_type text not null default 'delivery',
  status text not null default 'unpaid' check (status in ('unpaid','batched','paid','reversed')),
  idempotency_key text not null unique,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  payout_id uuid
);
create index if not exists rider_earnings_rider_time
  on public.rider_earnings(rider_user_id, created_at desc);

create table if not exists public.rider_payouts (
  id uuid primary key default gen_random_uuid(),
  rider_user_id uuid not null references public.rider_profiles(user_id) on delete restrict,
  amount numeric(10,3) not null check (amount > 0),
  currency text not null default 'KWD' check (currency = 'KWD'),
  payout_method text not null check (payout_method in ('WAMD','IBAN')),
  destination_snapshot jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending','processing','paid','failed','cancelled')),
  payment_reference text,
  created_at timestamptz not null default now(),
  processed_at timestamptz,
  processed_by uuid references auth.users(id),
  note text
);
alter table public.rider_earnings drop constraint if exists rider_earnings_payout_id_fkey;
alter table public.rider_earnings add constraint rider_earnings_payout_id_fkey
  foreign key (payout_id) references public.rider_payouts(id) on delete restrict;

-- Cancellation eligibility is recorded separately from the wallet transaction.
-- The policy evaluator will be connected only after the cancellation policy rules are approved.
create table if not exists public.vendor_cancellation_credit_cases (
  id uuid primary key default gen_random_uuid(),
  vendor_user_id uuid not null references public.vendor_profiles(user_id) on delete restrict,
  order_id uuid not null references public.delivery_orders(id) on delete restrict,
  policy_version text not null,
  eligibility_status text not null default 'pending_policy_check'
    check (eligibility_status in ('pending_policy_check','eligible','ineligible','credited')),
  eligible_amount numeric(10,3) check (eligible_amount is null or eligible_amount >= 0),
  reason text,
  wallet_transaction_id uuid references public.vendor_wallet_transactions(id) on delete restrict,
  evaluated_at timestamptz,
  created_at timestamptz not null default now(),
  unique(order_id)
);

-- Automation and audit records. These tables are not directly writable by browser clients.
create table if not exists public.admin_automation_events (
  id uuid primary key default gen_random_uuid(),
  automation_key text not null,
  event_status text not null check (event_status in ('completed','needs_review','failed','skipped')),
  target_type text,
  target_id text,
  summary text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists admin_automation_events_time
  on public.admin_automation_events(created_at desc);

create table if not exists public.admin_audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id),
  action text not null,
  target_type text,
  target_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists admin_audit_log_time
  on public.admin_audit_log(created_at desc);

-- Generic audit writer for trusted database functions only.
create or replace function public.rabta_write_admin_audit(
  p_action text, p_target_type text default null,
  p_target_id text default null, p_details jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.admin_audit_log(actor_id, action, target_type, target_id, details)
  values (auth.uid(), p_action, p_target_type, p_target_id, coalesce(p_details, '{}'::jsonb));
end;
$$;

-- Vendor wallet balance is derived from the immutable ledger, never from a mutable balance column.
create or replace function public.vendor_wallet_summary()
returns table(currency text, available_balance numeric, transaction_count bigint)
language sql
security definer
set search_path = ''
as $$
  select 'KWD'::text,
    coalesce(sum(case when t.direction = 'credit' then t.amount else -t.amount end),0)::numeric,
    count(t.id)
  from public.vendor_wallets w
  left join public.vendor_wallet_transactions t on t.vendor_user_id = w.vendor_user_id
  where w.vendor_user_id = auth.uid()
  group by w.vendor_user_id
$$;

create or replace function public.vendor_wallet_history(p_limit integer default 50)
returns table(
  id uuid, direction text, transaction_type text, amount numeric,
  currency text, order_id uuid, reference text, description text, created_at timestamptz
)
language sql
security definer
set search_path = ''
as $$
  select t.id, t.direction, t.transaction_type, t.amount, t.currency,
         t.order_id, t.reference, t.description, t.created_at
  from public.vendor_wallet_transactions t
  where t.vendor_user_id = auth.uid()
    and exists (select 1 from public.vendor_profiles v where v.user_id = auth.uid())
  order by t.created_at desc
  limit greatest(1, least(coalesce(p_limit,50),100))
$$;

-- Owner-only: create/update RABTA receiving details. Activating a new account deactivates the old one.
create or replace function public.rabta_admin_save_payment_account(
  p_account_label text, p_account_holder_name text, p_bank_name text,
  p_iban text, p_wamd_number text, p_payment_instructions text, p_is_active boolean
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare v_id uuid;
begin
  if not public.rabta_admin_has_permission('payment_accounts.manage') then
    raise exception 'Not authorized to manage RABTA payment accounts';
  end if;
  if nullif(trim(coalesce(p_account_holder_name,'')), '') is null then
    raise exception 'Account holder name is required';
  end if;
  if nullif(trim(coalesce(p_iban,'')), '') is null and nullif(trim(coalesce(p_wamd_number,'')), '') is null then
    raise exception 'Enter an IBAN or WAMD receiving number';
  end if;
  if coalesce(p_is_active,false) then
    update public.platform_payment_accounts set is_active = false where is_active = true;
  end if;
  insert into public.platform_payment_accounts(
    account_label, account_holder_name, bank_name, iban, wamd_number,
    payment_instructions, is_active, updated_by
  ) values (
    coalesce(nullif(trim(p_account_label),''),'RABTA receiving account'),
    trim(p_account_holder_name), nullif(trim(coalesce(p_bank_name,'')),''),
    nullif(trim(coalesce(p_iban,'')),''), nullif(trim(coalesce(p_wamd_number,'')),''),
    nullif(trim(coalesce(p_payment_instructions,'')),''), coalesce(p_is_active,false), auth.uid()
  ) returning id into v_id;
  perform public.rabta_write_admin_audit('payment_account.created','payment_account',v_id::text,
    jsonb_build_object('is_active',coalesce(p_is_active,false),'currency','KWD'));
  return v_id;
end;
$$;

create or replace function public.vendor_active_payment_account()
returns table(account_label text, account_holder_name text, bank_name text,
              iban text, wamd_number text, currency text, payment_instructions text)
language sql
security definer
set search_path = ''
as $$
  select a.account_label, a.account_holder_name, a.bank_name,
         a.iban, a.wamd_number, a.currency, a.payment_instructions
  from public.platform_payment_accounts a
  where a.is_active = true
    and exists (select 1 from public.vendor_profiles v where v.user_id = auth.uid() and v.account_status = 'active')
  order by a.updated_at desc limit 1
$$;

-- Rider controls own destination; every change invalidates prior verification.
create or replace function public.rider_save_payout_destination(
  p_method text, p_account_holder_name text, p_wamd_number text,
  p_bank_name text, p_iban text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.rider_profiles r where r.user_id = auth.uid()) then
    raise exception 'Rider profile not found';
  end if;
  if p_method not in ('WAMD','IBAN') then raise exception 'Choose WAMD or IBAN'; end if;
  if nullif(trim(coalesce(p_account_holder_name,'')), '') is null then
    raise exception 'Account holder name is required';
  end if;
  if p_method = 'WAMD' and nullif(trim(coalesce(p_wamd_number,'')), '') is null then
    raise exception 'WAMD number is required';
  end if;
  if p_method = 'IBAN' and (nullif(trim(coalesce(p_iban,'')), '') is null or nullif(trim(coalesce(p_bank_name,'')), '') is null) then
    raise exception 'Bank name and IBAN are required';
  end if;
  insert into public.rider_payout_destinations(
    rider_user_id,payout_method,account_holder_name,wamd_number,bank_name,iban,
    verification_status,verification_note,verified_by,verified_at,updated_at
  ) values (
    auth.uid(),p_method,trim(p_account_holder_name),
    case when p_method='WAMD' then trim(p_wamd_number) else null end,
    case when p_method='IBAN' then trim(p_bank_name) else null end,
    case when p_method='IBAN' then trim(p_iban) else null end,
    'pending',null,null,null,now()
  ) on conflict (rider_user_id) do update set
    payout_method=excluded.payout_method,
    account_holder_name=excluded.account_holder_name,
    wamd_number=excluded.wamd_number,
    bank_name=excluded.bank_name,
    iban=excluded.iban,
    verification_status='pending',verification_note=null,
    verified_by=null,verified_at=null,updated_at=now();
  perform public.rabta_write_admin_audit('rider_payout_destination.changed','rider',auth.uid()::text,
    jsonb_build_object('method',p_method,'verification_status','pending'));
  return 'pending';
end;
$$;

create or replace function public.rider_get_payout_destination()
returns table(payout_method text, account_holder_name text, wamd_number text,
              bank_name text, iban text, verification_status text, verification_note text)
language sql
security definer
set search_path = ''
as $$
  select d.payout_method,d.account_holder_name,d.wamd_number,d.bank_name,d.iban,
         d.verification_status,d.verification_note
  from public.rider_payout_destinations d where d.rider_user_id=auth.uid()
$$;

-- Finance staff may verify a rider destination. This records a decision, not a payout.
create or replace function public.rabta_admin_review_rider_payout_destination(
  p_rider_user_id uuid, p_decision text, p_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.rabta_admin_has_permission('payouts.manage') then
    raise exception 'Not authorized to review payout destinations';
  end if;
  if p_decision not in ('verified','rejected') then raise exception 'Invalid review decision'; end if;
  update public.rider_payout_destinations
  set verification_status=p_decision, verification_note=nullif(trim(coalesce(p_note,'')),''),
      verified_by=auth.uid(), verified_at=now(), updated_at=now()
  where rider_user_id=p_rider_user_id;
  if not found then raise exception 'Payout destination not found'; end if;
  perform public.rabta_write_admin_audit('rider_payout_destination.reviewed','rider',p_rider_user_id::text,
    jsonb_build_object('decision',p_decision));
end;
$$;

-- Finance can add a cancellation credit only after policy eligibility has been evaluated.
-- Unique order_id + wallet idempotency key prevent duplicate credits.
create or replace function public.rabta_admin_issue_vendor_cancellation_credit(
  p_order_id uuid, p_amount numeric, p_policy_version text, p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare v_vendor uuid; v_case_id uuid; v_tx_id uuid; v_status text;
begin
  if not public.rabta_admin_has_permission('wallets.manage') then
    raise exception 'Not authorized to issue vendor wallet credits';
  end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Credit amount must be greater than zero'; end if;
  select o.vendor_user_id, o.status into v_vendor, v_status
  from public.delivery_orders o where o.id=p_order_id for update;
  if v_vendor is null then raise exception 'Order not found'; end if;
  if v_status <> 'cancelled' then raise exception 'Only cancelled orders can be considered for cancellation credit'; end if;
  insert into public.vendor_cancellation_credit_cases(
    vendor_user_id,order_id,policy_version,eligibility_status,eligible_amount,reason,evaluated_at
  ) values (v_vendor,p_order_id,p_policy_version,'eligible',p_amount,p_reason,now())
  on conflict (order_id) do update set
    policy_version=excluded.policy_version,
    eligibility_status='eligible',eligible_amount=excluded.eligible_amount,
    reason=excluded.reason,evaluated_at=now()
  where public.vendor_cancellation_credit_cases.eligibility_status <> 'credited'
  returning id into v_case_id;
  if v_case_id is null then raise exception 'A credit has already been issued for this order'; end if;
  insert into public.vendor_wallet_transactions(
    vendor_user_id,direction,transaction_type,amount,order_id,reference,
    idempotency_key,description,created_by
  ) values (
    v_vendor,'credit','cancellation_credit',p_amount,p_order_id,
    (select order_number from public.delivery_orders where id=p_order_id),
    'cancellation-credit:'||p_order_id::text,
    coalesce(nullif(trim(p_reason),''),'Eligible cancellation credit'),auth.uid()
  ) returning id into v_tx_id;
  update public.vendor_cancellation_credit_cases
  set eligibility_status='credited',wallet_transaction_id=v_tx_id where id=v_case_id;
  perform public.rabta_write_admin_audit('vendor_wallet.cancellation_credit','vendor',v_vendor::text,
    jsonb_build_object('order_id',p_order_id,'amount',p_amount,'transaction_id',v_tx_id));
  return v_tx_id;
exception when unique_violation then
  raise exception 'A wallet credit already exists for this order';
end;
$$;

-- Vendor submits a payment reference/receipt for finance review; it is not auto-confirmed.
create or replace function public.vendor_submit_payment(
  p_amount numeric, p_payment_reference text, p_receipt_path text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare v_id uuid;
begin
  if not exists (select 1 from public.vendor_profiles v where v.user_id=auth.uid() and v.account_status='active') then
    raise exception 'An active vendor account is required';
  end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Payment amount must be greater than zero'; end if;
  if nullif(trim(coalesce(p_payment_reference,'')), '') is null then raise exception 'Payment reference is required'; end if;
  insert into public.vendor_payment_records(vendor_user_id,amount,payment_reference,receipt_path)
  values (auth.uid(),p_amount,trim(p_payment_reference),nullif(trim(coalesce(p_receipt_path,'')),''))
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.rabta_admin_list_payment_accounts()
returns table(id uuid, account_label text, account_holder_name text, bank_name text,
              iban text, wamd_number text, currency text, payment_instructions text,
              is_active boolean, updated_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (public.rabta_admin_has_permission('payment_accounts.view')
       or public.rabta_admin_has_permission('payment_accounts.manage')) then
    raise exception 'Not authorized to view RABTA payment accounts';
  end if;
  return query select a.id,a.account_label,a.account_holder_name,a.bank_name,a.iban,
      a.wamd_number,a.currency,a.payment_instructions,a.is_active,a.updated_at
    from public.platform_payment_accounts a order by a.updated_at desc;
end;
$$;

create or replace function public.rabta_admin_list_vendor_wallets(p_search text default null)
returns table(vendor_user_id uuid,vendor_number text,business_name text,
              available_balance numeric,transaction_count bigint,last_activity timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.rabta_admin_has_permission('wallets.view') then
    raise exception 'Not authorized to view vendor wallets';
  end if;
  return query
  select v.user_id,v.vendor_number,v.business_name,
    coalesce(sum(case when t.direction='credit' then t.amount else -t.amount end),0)::numeric,
    count(t.id),max(t.created_at)
  from public.vendor_profiles v
  left join public.vendor_wallet_transactions t on t.vendor_user_id=v.user_id
  where p_search is null or v.business_name ilike '%'||p_search||'%' or v.vendor_number ilike '%'||p_search||'%'
  group by v.user_id,v.vendor_number,v.business_name
  order by v.business_name;
end;
$$;

create or replace function public.rabta_admin_list_rider_payout_destinations(p_status text default null)
returns table(rider_user_id uuid,full_name text,payout_method text,account_holder_name text,
              wamd_number text,bank_name text,iban text,verification_status text,
              verification_note text,updated_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.rabta_admin_has_permission('payouts.view') then
    raise exception 'Not authorized to view rider payout destinations';
  end if;
  return query
  select d.rider_user_id,r.full_name,d.payout_method,d.account_holder_name,
         d.wamd_number,d.bank_name,d.iban,d.verification_status,d.verification_note,d.updated_at
  from public.rider_payout_destinations d
  join public.rider_profiles r on r.user_id=d.rider_user_id
  where p_status is null or d.verification_status=p_status
  order by d.updated_at desc;
end;
$$;

create or replace function public.rabta_admin_list_vendor_payments(p_status text default null)
returns table(id uuid,vendor_user_id uuid,vendor_number text,business_name text,
              amount numeric,currency text,payment_reference text,receipt_path text,
              status text,submitted_at timestamptz,review_note text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.rabta_admin_has_permission('vendor_payments.view') then
    raise exception 'Not authorized to view vendor payments';
  end if;
  return query
  select p.id,p.vendor_user_id,v.vendor_number,v.business_name,p.amount,p.currency,
         p.payment_reference,p.receipt_path,p.status,p.submitted_at,p.review_note
  from public.vendor_payment_records p
  join public.vendor_profiles v on v.user_id=p.vendor_user_id
  where p_status is null or p.status=p_status
  order by p.submitted_at desc;
end;
$$;

create or replace function public.rabta_admin_review_vendor_payment(
  p_payment_id uuid,p_decision text,p_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.rabta_admin_has_permission('vendor_payments.manage') then
    raise exception 'Not authorized to review vendor payments';
  end if;
  if p_decision not in ('confirmed','rejected') then raise exception 'Invalid payment decision'; end if;
  update public.vendor_payment_records
  set status=p_decision,reviewed_at=now(),reviewed_by=auth.uid(),
      review_note=nullif(trim(coalesce(p_note,'')),'')
  where id=p_payment_id and status='pending_review';
  if not found then raise exception 'Payment not found or already reviewed'; end if;
  perform public.rabta_write_admin_audit('vendor_payment.reviewed','vendor_payment',p_payment_id::text,
    jsonb_build_object('decision',p_decision));
end;
$$;

-- Compact owner/manager overview. Counts only; sensitive records are not exposed here.
create or replace function public.rabta_admin_overview()
returns table(metric_key text, metric_value numeric)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.rabta_admin_has_permission('dashboard.view') then
    raise exception 'Not authorized to view the administrator dashboard';
  end if;
  return query select 'active_vendors'::text, count(*)::numeric
    from public.vendor_profiles where account_status='active';
  return query select 'active_riders'::text, count(*)::numeric
    from public.rider_profiles where verification_status='approved';
  return query select 'pending_rider_verification'::text, count(*)::numeric
    from public.rider_profiles where verification_status='submitted';
  return query select 'open_orders'::text, count(*)::numeric
    from public.delivery_orders where status in ('pending','confirmed','assigned','picked_up','in_transit');
  return query select 'pending_vendor_payments'::text, count(*)::numeric
    from public.vendor_payment_records where status='pending_review';
  return query select 'pending_rider_payout_destinations'::text, count(*)::numeric
    from public.rider_payout_destinations where verification_status='pending';
  return query select 'vendor_wallet_liability_kwd'::text,
    coalesce(sum(case when t.direction='credit' then t.amount else -t.amount end),0)::numeric
    from public.vendor_wallet_transactions t;
end;
$$;

create or replace function public.rabta_admin_recent_automation_events(p_limit integer default 30)
returns table(id uuid,automation_key text,event_status text,target_type text,
              target_id text,summary text,details jsonb,created_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (public.rabta_admin_has_permission('audit.view')
       or public.rabta_admin_has_permission('dashboard.view')) then
    raise exception 'Not authorized to view automation events';
  end if;
  return query select e.id,e.automation_key,e.event_status,e.target_type,e.target_id,
      e.summary,e.details,e.created_at
    from public.admin_automation_events e
    order by e.created_at desc limit greatest(1,least(coalesce(p_limit,30),100));
end;
$$;

create or replace function public.rabta_admin_recent_audit_log(p_limit integer default 50)
returns table(id uuid,actor_id uuid,action text,target_type text,target_id text,
              details jsonb,created_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.rabta_admin_has_permission('audit.view') then
    raise exception 'Not authorized to view audit history';
  end if;
  return query select a.id,a.actor_id,a.action,a.target_type,a.target_id,a.details,a.created_at
    from public.admin_audit_log a order by a.created_at desc
    limit greatest(1,least(coalesce(p_limit,50),100));
end;
$$;

-- Ledger entries are append-only, including for privileged application roles.
create or replace function public.rabta_prevent_wallet_ledger_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Vendor wallet ledger entries are immutable; use a reversal or adjustment entry';
end;
$$;
drop trigger if exists vendor_wallet_ledger_immutable on public.vendor_wallet_transactions;
create trigger vendor_wallet_ledger_immutable
before update or delete on public.vendor_wallet_transactions
for each row execute function public.rabta_prevent_wallet_ledger_mutation();

-- All new finance tables are RLS-protected. Browser clients use narrowly scoped RPCs.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'platform_payment_accounts','vendor_wallets','vendor_wallet_transactions',
    'vendor_payment_records','rider_payout_destinations','rider_earnings',
    'rider_payouts','vendor_cancellation_credit_cases',
    'admin_automation_events','admin_audit_log'
  ] LOOP
    EXECUTE format('alter table public.%I enable row level security',t);
    EXECUTE format('revoke all on public.%I from anon, authenticated',t);
  END LOOP;
END $$;

-- No direct table writes. All access is through the RPCs above and future narrow finance RPCs.
revoke all on function public.rabta_admin_overview() from public, anon;
revoke all on function public.rabta_admin_recent_automation_events(integer) from public, anon;
revoke all on function public.rabta_admin_recent_audit_log(integer) from public, anon;
revoke all on function public.vendor_submit_payment(numeric,text,text) from public, anon;
revoke all on function public.rabta_admin_list_payment_accounts() from public, anon;
revoke all on function public.rabta_admin_list_vendor_wallets(text) from public, anon;
revoke all on function public.rabta_admin_list_rider_payout_destinations(text) from public, anon;
revoke all on function public.rabta_admin_list_vendor_payments(text) from public, anon;
revoke all on function public.rabta_admin_review_vendor_payment(uuid,text,text) from public, anon;
revoke all on function public.vendor_wallet_summary() from public, anon;
revoke all on function public.vendor_wallet_history(integer) from public, anon;
revoke all on function public.vendor_active_payment_account() from public, anon;
revoke all on function public.rider_save_payout_destination(text,text,text,text,text) from public, anon;
revoke all on function public.rider_get_payout_destination() from public, anon;
revoke all on function public.rabta_admin_save_payment_account(text,text,text,text,text,text,boolean) from public, anon;
revoke all on function public.rabta_admin_review_rider_payout_destination(uuid,text,text) from public, anon;
revoke all on function public.rabta_admin_issue_vendor_cancellation_credit(uuid,numeric,text,text) from public, anon;
revoke all on function public.rabta_prevent_wallet_ledger_mutation() from public, anon, authenticated;

grant execute on function public.rabta_admin_overview() to authenticated;
grant execute on function public.rabta_admin_recent_automation_events(integer) to authenticated;
grant execute on function public.rabta_admin_recent_audit_log(integer) to authenticated;
grant execute on function public.vendor_submit_payment(numeric,text,text) to authenticated;
grant execute on function public.rabta_admin_list_payment_accounts() to authenticated;
grant execute on function public.rabta_admin_list_vendor_wallets(text) to authenticated;
grant execute on function public.rabta_admin_list_rider_payout_destinations(text) to authenticated;
grant execute on function public.rabta_admin_list_vendor_payments(text) to authenticated;
grant execute on function public.rabta_admin_review_vendor_payment(uuid,text,text) to authenticated;
grant execute on function public.vendor_wallet_summary() to authenticated;
grant execute on function public.vendor_wallet_history(integer) to authenticated;
grant execute on function public.vendor_active_payment_account() to authenticated;
grant execute on function public.rider_save_payout_destination(text,text,text,text,text) to authenticated;
grant execute on function public.rider_get_payout_destination() to authenticated;
grant execute on function public.rabta_admin_save_payment_account(text,text,text,text,text,text,boolean) to authenticated;
grant execute on function public.rabta_admin_review_rider_payout_destination(uuid,text,text) to authenticated;
grant execute on function public.rabta_admin_issue_vendor_cancellation_credit(uuid,numeric,text,text) to authenticated;

revoke all on function public.rabta_write_admin_audit(text,text,text,jsonb) from public, anon, authenticated;
revoke all on function public.rabta_create_vendor_wallet() from public, anon, authenticated;

commit;

-- IMPORTANT IMPLEMENTATION NOTES:
-- 1. Cancellation policy evaluation is not automated yet: the policy criteria and fee/refund treatment
--    must be approved before connecting the cancellation workflow to the credit RPC.
-- 2. Rider earning amounts and payout timing are not invented here. Connect them after the earning formula
--    and payout cycle are approved; actual WAMD/bank transfers remain external until an authorized integration exists.
-- 3. Vendor wallet debits against future orders are intentionally not enabled until the vendor payment
--    and order-confirmation flow is wired to reserve/consume wallet credit atomically.
-- 4. Payment receipt submission/review UI and account-detail UI must use RPCs, not direct table access.
