-- RABTA rider payout workflow
-- Additive migration. Does not replace existing earnings or destination tables.
-- Earnings are created elsewhere; this migration only allocates existing ledger entries.

begin;

create table if not exists public.rider_payout_settings (
  id boolean primary key default true check (id),
  working_days_per_cycle integer not null default 3 check (working_days_per_cycle > 0),
  register_interval_hours integer not null default 48 check (register_interval_hours > 0),
  minimum_payout_amount numeric(10,3) not null default 0 check (minimum_payout_amount >= 0),
  cutoff_time time,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);

insert into public.rider_payout_settings (id)
values (true) on conflict (id) do nothing;

create table if not exists public.rabta_kuwait_holidays (
  holiday_date date primary key,
  description text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.rider_payout_batches (
  id uuid primary key default gen_random_uuid(),
  status text not null default 'compiled'
    check (status in ('compiled','approved','partially_approved','completed','cancelled')),
  compiled_at timestamptz not null default now(),
  compiled_by uuid references auth.users(id),
  register_interval_hours integer not null default 48,
  notes text
);

alter table public.rider_payouts
  add column if not exists batch_id uuid references public.rider_payout_batches(id),
  add column if not exists source_type text not null default 'manual'
    check (source_type in ('manual','automatic')),
  add column if not exists approved_at timestamptz,
  add column if not exists approved_by uuid references auth.users(id),
  add column if not exists rejection_reason text;

create table if not exists public.rider_payout_allocations (
  id uuid primary key default gen_random_uuid(),
  payout_id uuid not null references public.rider_payouts(id) on delete restrict,
  earning_id uuid not null references public.rider_earnings(id) on delete restrict,
  allocated_amount numeric(10,3) not null check (allocated_amount > 0),
  created_at timestamptz not null default now(),
  unique (payout_id, earning_id)
);

create table if not exists public.rider_payout_requests (
  id uuid primary key default gen_random_uuid(),
  payout_id uuid not null unique references public.rider_payouts(id) on delete restrict,
  rider_user_id uuid not null references public.rider_profiles(user_id) on delete restrict,
  requested_amount numeric(10,3) not null check (requested_amount > 0),
  status text not null default 'pending'
    check (status in ('pending','approved','rejected','paid')),
  requested_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id),
  rejection_reason text
);

create table if not exists public.rider_payout_batch_items (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.rider_payout_batches(id) on delete restrict,
  payout_id uuid not null unique references public.rider_payouts(id) on delete restrict,
  shared_destination_count integer not null default 1,
  requires_manual_review boolean not null default false,
  review_note text,
  created_at timestamptz not null default now()
);

create index if not exists rider_payouts_batch_idx
  on public.rider_payouts(batch_id);
create index if not exists rider_payout_allocations_payout_idx
  on public.rider_payout_allocations(payout_id);
create index if not exists rider_payout_allocations_earning_idx
  on public.rider_payout_allocations(earning_id);
create index if not exists rider_payout_requests_rider_idx
  on public.rider_payout_requests(rider_user_id, requested_at desc);
alter table public.rider_payout_batch_items
  drop constraint if exists rider_payout_batch_items_payout_id_key;

create unique index if not exists rider_payout_batch_items_batch_payout_uidx
  on public.rider_payout_batch_items(batch_id,payout_id);

create index if not exists rider_payout_batch_items_batch_idx
  on public.rider_payout_batch_items(batch_id);

alter table public.rider_payout_settings enable row level security;
alter table public.rabta_kuwait_holidays enable row level security;
alter table public.rider_payout_batches enable row level security;
alter table public.rider_payout_allocations enable row level security;
alter table public.rider_payout_requests enable row level security;
alter table public.rider_payout_batch_items enable row level security;

revoke all on public.rider_payout_settings from anon, authenticated;
revoke all on public.rabta_kuwait_holidays from anon, authenticated;
revoke all on public.rider_payout_batches from anon, authenticated;
revoke all on public.rider_payout_allocations from anon, authenticated;
revoke all on public.rider_payout_requests from anon, authenticated;
revoke all on public.rider_payout_batch_items from anon, authenticated;

-- Count Kuwait working days (Sunday-Thursday), excluding configured holidays.
create or replace function public.rabta_rider_working_days_elapsed(p_from timestamptz)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
  from generate_series(
    (p_from at time zone 'Asia/Kuwait')::date + 1,
    (now() at time zone 'Asia/Kuwait')::date,
    interval '1 day'
  ) d
  where extract(isodow from d) in (1,2,3,4,7)
    and not exists (
      select 1 from public.rabta_kuwait_holidays h
      where h.holiday_date = d::date and h.active
    );
$$;

-- Rider balance and payout summary.
create or replace function public.rider_payout_overview()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_available numeric(10,3);
  v_pending numeric(10,3);
  v_paid numeric(10,3);
  v_minimum numeric(10,3);
begin
  if v_uid is null then raise exception 'Authentication required'; end if;

  select coalesce(sum(e.amount - coalesce(a.allocated,0)),0)
    into v_available
  from public.rider_earnings e
  left join lateral (
    select sum(x.allocated_amount) allocated
    from public.rider_payout_allocations x
    join public.rider_payouts p on p.id=x.payout_id
    where x.earning_id=e.id
      and p.status not in ('failed','cancelled')
  ) a on true
  where e.rider_user_id=v_uid
    and e.status in ('unpaid','batched')
    and public.rabta_rider_working_days_elapsed(e.created_at) >=
      (select working_days_per_cycle from public.rider_payout_settings where id=true);

  select coalesce(sum(amount),0) into v_pending
  from public.rider_payouts
  where rider_user_id=v_uid and status in ('pending','processing');

  select coalesce(sum(amount),0) into v_paid
  from public.rider_payouts
  where rider_user_id=v_uid and status='paid';

  select minimum_payout_amount into v_minimum
  from public.rider_payout_settings where id=true;

  return jsonb_build_object(
    'available_balance',v_available,
    'pending_amount',v_pending,
    'paid_amount',v_paid,
    'minimum_payout_amount',coalesce(v_minimum,0),
    'currency','KWD'
  );
end;
$$;

create or replace function public.rider_payout_history()
returns table (
  id uuid,
  amount numeric,
  currency text,
  payout_method text,
  status text,
  payment_reference text,
  created_at timestamptz,
  processed_at timestamptz,
  source_type text,
  rejection_reason text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  return query
  select p.id,p.amount,p.currency,p.payout_method,p.status,p.payment_reference,
         p.created_at,p.processed_at,p.source_type,p.rejection_reason
  from public.rider_payouts p
  where p.rider_user_id=auth.uid()
  order by p.created_at desc;
end;
$$;

-- Rider submits a withdrawal request. Existing eligible earnings are reserved
-- in FIFO order; partial allocation is supported.
create or replace function public.rider_request_payout(p_amount numeric)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_destination public.rider_payout_destinations%rowtype;
  v_payout_id uuid;
  v_available numeric(10,3) := 0;
  v_remaining numeric(10,3);
  v_take numeric(10,3);
  v_earning record;
  v_minimum numeric(10,3);
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Enter a valid amount'; end if;

  select * into v_destination
  from public.rider_payout_destinations
  where rider_user_id=v_uid;

  if not found then raise exception 'Add a payout destination first'; end if;

  select minimum_payout_amount into v_minimum
  from public.rider_payout_settings where id=true;

  if p_amount < coalesce(v_minimum,0) then
    raise exception 'Requested amount is below the minimum payout amount';
  end if;

  perform e.id
  from public.rider_earnings e
  where e.rider_user_id=v_uid
    and e.status in ('unpaid','batched')
    and public.rabta_rider_working_days_elapsed(e.created_at) >=
      (select working_days_per_cycle from public.rider_payout_settings where id=true)
  order by e.created_at,e.id
  for update;

  select coalesce(sum(e.amount - coalesce(a.allocated,0)),0)
    into v_available
  from public.rider_earnings e
  left join lateral (
    select sum(x.allocated_amount) allocated
    from public.rider_payout_allocations x
    join public.rider_payouts p on p.id=x.payout_id
    where x.earning_id=e.id and p.status not in ('failed','cancelled')
  ) a on true
  where e.rider_user_id=v_uid
    and e.status in ('unpaid','batched')
    and public.rabta_rider_working_days_elapsed(e.created_at) >=
      (select working_days_per_cycle from public.rider_payout_settings where id=true);

  if p_amount > v_available then
    raise exception 'Requested amount exceeds your eligible available balance';
  end if;

  insert into public.rider_payouts
    (rider_user_id,amount,currency,payout_method,destination_snapshot,status,source_type)
  values
    (v_uid,p_amount,'KWD',v_destination.payout_method,to_jsonb(v_destination),'pending','manual')
  returning id into v_payout_id;

  insert into public.rider_payout_requests
    (payout_id,rider_user_id,requested_amount)
  values (v_payout_id,v_uid,p_amount);

  v_remaining := p_amount;

  for v_earning in
    select e.id,e.amount,
      e.amount - coalesce((
        select sum(x.allocated_amount)
        from public.rider_payout_allocations x
        join public.rider_payouts p on p.id=x.payout_id
        where x.earning_id=e.id and p.status not in ('failed','cancelled')
      ),0) as remaining
    from public.rider_earnings e
    where e.rider_user_id=v_uid
      and e.status in ('unpaid','batched')
      and public.rabta_rider_working_days_elapsed(e.created_at) >=
        (select working_days_per_cycle from public.rider_payout_settings where id=true)
    order by e.created_at,e.id
  loop
    exit when v_remaining <= 0;
    v_take := least(v_remaining,v_earning.remaining);
    if v_take > 0 then
      insert into public.rider_payout_allocations(payout_id,earning_id,allocated_amount)
      values(v_payout_id,v_earning.id,v_take);
      update public.rider_earnings set status='batched'
      where id=v_earning.id;
      v_remaining := v_remaining-v_take;
    end if;
  end loop;

  return v_payout_id;
end;
$$;

-- Admin settings.
create or replace function public.rabta_admin_list_payout_settings()
returns table (
  working_days_per_cycle integer,
  register_interval_hours integer,
  minimum_payout_amount numeric,
  cutoff_time time
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.rabta_admin_has_permission('payouts.view') then
    raise exception 'Permission denied';
  end if;
  return query
  select s.working_days_per_cycle,s.register_interval_hours,
         s.minimum_payout_amount,s.cutoff_time
  from public.rider_payout_settings s where s.id=true;
end;
$$;

create or replace function public.rabta_admin_set_payout_settings(
  p_minimum_payout_amount numeric,
  p_cutoff_time time
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.rabta_admin_has_permission('payouts.manage') then
    raise exception 'Permission denied';
  end if;
  if p_minimum_payout_amount is null or p_minimum_payout_amount < 0 then
    raise exception 'Invalid minimum payout amount';
  end if;
  update public.rider_payout_settings
  set minimum_payout_amount=p_minimum_payout_amount,
      cutoff_time=p_cutoff_time,updated_at=now(),updated_by=auth.uid()
  where id=true;

  perform public.rabta_write_admin_audit(
    'payout_settings_updated','rider_payout_settings',null,
    jsonb_build_object('minimum_payout_amount',p_minimum_payout_amount,
                       'cutoff_time',p_cutoff_time)
  );
end;
$$;

-- Compile all pending manual requests and newly eligible automatic payouts
-- into one finance register. This function is callable by authorized finance staff.
create or replace function public.rabta_admin_compile_rider_payout_register()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_batch uuid;
  v_rider record;
  v_earning record;
  v_payout uuid;
  v_destination public.rider_payout_destinations%rowtype;
  v_count integer := 0;
begin
  if not public.rabta_admin_has_permission('payouts.manage') then
    raise exception 'Permission denied';
  end if;

  perform pg_advisory_xact_lock(hashtext('rabta_rider_payout_register'));

  perform e.id
  from public.rider_earnings e
  where e.status in ('unpaid','batched')
  order by e.rider_user_id,e.created_at,e.id
  for update;

  insert into public.rider_payout_batches(status,compiled_by,register_interval_hours)
  values('compiled',auth.uid(),
    (select register_interval_hours from public.rider_payout_settings where id=true))
  returning id into v_batch;

  -- Create automatic payouts from eligible, unallocated earnings.
  for v_rider in
    select e.rider_user_id,
      sum(e.amount - coalesce(a.allocated,0))::numeric(10,3) as total
    from public.rider_earnings e
    left join lateral (
      select sum(x.allocated_amount) allocated
      from public.rider_payout_allocations x
      join public.rider_payouts p on p.id=x.payout_id
      where x.earning_id=e.id and p.status not in ('failed','cancelled')
    ) a on true
    where e.status in ('unpaid','batched')
      and public.rabta_rider_working_days_elapsed(e.created_at) >=
        (select working_days_per_cycle from public.rider_payout_settings where id=true)
    group by e.rider_user_id
    having sum(e.amount - coalesce(a.allocated,0)) > 0
       and sum(e.amount - coalesce(a.allocated,0)) >=
      (select minimum_payout_amount from public.rider_payout_settings where id=true)
  loop
    if not exists (
      select 1 from public.rider_payouts p
      where p.rider_user_id=v_rider.rider_user_id
        and p.source_type='automatic'
        and p.status in ('pending','processing')
    ) then
      select * into v_destination
      from public.rider_payout_destinations
      where rider_user_id=v_rider.rider_user_id;

      if found then
        insert into public.rider_payouts
          (rider_user_id,amount,currency,payout_method,destination_snapshot,status,source_type)
        values
          (v_rider.rider_user_id,v_rider.total,'KWD',
           v_destination.payout_method,to_jsonb(v_destination),
           'pending','automatic')
        returning id into v_payout;

        -- Separate record variable: never overwrite the outer rider record.
        for v_earning in
          select e.id,
            e.amount - coalesce((
              select sum(x.allocated_amount)
              from public.rider_payout_allocations x
              join public.rider_payouts p on p.id=x.payout_id
              where x.earning_id=e.id
                and p.status not in ('failed','cancelled')
            ),0) as remaining
          from public.rider_earnings e
          where e.rider_user_id=v_rider.rider_user_id
            and e.status in ('unpaid','batched')
            and public.rabta_rider_working_days_elapsed(e.created_at) >=
              (select working_days_per_cycle from public.rider_payout_settings where id=true)
          order by e.created_at,e.id
        loop
          if v_earning.remaining > 0 then
            insert into public.rider_payout_allocations
              (payout_id,earning_id,allocated_amount)
            values (v_payout,v_earning.id,v_earning.remaining);

            update public.rider_earnings
            set status='batched'
            where id=v_earning.id;
          end if;
        end loop;
      end if;
    end if;
  end loop;

  -- Add pending manual and automatic payouts to this finance register.
  for v_rider in
    select p.id,p.destination_snapshot
    from public.rider_payouts p
    where p.status='pending'
    order by p.created_at
  loop
    update public.rider_payouts
    set batch_id=v_batch
    where id=v_rider.id;

    insert into public.rider_payout_batch_items
      (batch_id,payout_id,shared_destination_count,requires_manual_review,review_note)
    select v_batch,v_rider.id,
      greatest(coalesce(shared.n,1),1),
      coalesce(shared.n,1)>5,
      case when coalesce(shared.n,1)>5
        then 'Destination is shared by more than five rider accounts'
        else null end
    from (
      select count(distinct d.rider_user_id) n
      from public.rider_payout_destinations d
      where
        case when v_rider.destination_snapshot->>'payout_method'='WAMD'
          then regexp_replace(upper(coalesce(d.wamd_number,'')),'\s','','g')
          else regexp_replace(upper(coalesce(d.iban,'')),'\s','','g')
        end =
        case when v_rider.destination_snapshot->>'payout_method'='WAMD'
          then regexp_replace(upper(coalesce(v_rider.destination_snapshot->>'wamd_number','')),'\s','','g')
          else regexp_replace(upper(coalesce(v_rider.destination_snapshot->>'iban','')),'\s','','g')
        end
    ) shared
    on conflict (batch_id,payout_id) do nothing;

    v_count := v_count+1;
  end loop;

  perform public.rabta_write_admin_audit(
    'payout_register_compiled','rider_payout_batches',v_batch,
    jsonb_build_object('payout_count',v_count)
  );

  return jsonb_build_object('batch_id',v_batch,'payout_count',v_count);
end;
$$;

create or replace function public.rabta_admin_list_rider_payout_register()
returns table (
  payout_id uuid,
  batch_id uuid,
  rider_user_id uuid,
  amount numeric,
  currency text,
  payout_method text,
  destination_snapshot jsonb,
  verification_status text,
  destination_verified boolean,
  status text,
  source_type text,
  created_at timestamptz,
  shared_destination_count integer,
  requires_manual_review boolean,
  review_note text,
  earnings_breakdown jsonb
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.rabta_admin_has_permission('payouts.view') then
    raise exception 'Permission denied';
  end if;

  return query
  select p.id,i.batch_id,p.rider_user_id,p.amount,p.currency,p.payout_method,
    p.destination_snapshot,coalesce(d.verification_status,'missing'),
    coalesce(d.verification_status='verified',false),
    p.status,p.source_type,p.created_at,
    i.shared_destination_count,i.requires_manual_review,i.review_note,
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'earning_id',e.id,'amount',a.allocated_amount,
        'earning_type',e.earning_type,'created_at',e.created_at,
        'order_id',e.order_id,'task_id',e.task_id
      ) order by e.created_at)
      from public.rider_payout_allocations a
      join public.rider_earnings e on e.id=a.earning_id
      where a.payout_id=p.id
    ),'[]'::jsonb)
  from public.rider_payouts p
  left join public.rider_payout_destinations d on d.rider_user_id=p.rider_user_id
  left join public.rider_payout_batch_items i on i.payout_id=p.id
  where i.batch_id = (
    select b.id from public.rider_payout_batches b
    order by b.compiled_at desc,b.id desc
    limit 1
  )
  order by p.created_at;
end;
$$;

-- Individual approval. Approval means ready for transfer, not paid.
create or replace function public.rabta_admin_approve_rider_payout(p_payout_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_p public.rider_payouts%rowtype;
  v_destination public.rider_payout_destinations%rowtype;
begin
  if not public.rabta_admin_has_permission('payouts.manage') then
    raise exception 'Permission denied';
  end if;

  select * into v_p from public.rider_payouts
  where id=p_payout_id for update;
  if not found or v_p.status <> 'pending' then
    raise exception 'Payout is not awaiting approval';
  end if;

  select * into v_destination
  from public.rider_payout_destinations
  where rider_user_id=v_p.rider_user_id;

  if not found or v_destination.verification_status is distinct from 'verified' then
    raise exception 'Payout destination is not verified';
  end if;

  if v_destination.payout_method is distinct from v_p.payout_method then
    raise exception 'Payout destination changed; manual review required';
  end if;

  if v_p.payout_method='WAMD'
     and regexp_replace(upper(coalesce(v_destination.wamd_number,'')),'\s','','g')
         is distinct from
         regexp_replace(upper(coalesce(v_p.destination_snapshot->>'wamd_number','')),'\s','','g') then
    raise exception 'WAMD destination changed; manual review required';
  end if;

  if v_p.payout_method='IBAN'
     and regexp_replace(upper(coalesce(v_destination.iban,'')),'\s','','g')
         is distinct from
         regexp_replace(upper(coalesce(v_p.destination_snapshot->>'iban','')),'\s','','g') then
    raise exception 'IBAN destination changed; manual review required';
  end if;

  if exists (
    select 1 from public.rider_payout_batch_items
    where payout_id=p_payout_id and requires_manual_review
  ) then raise exception 'This payout requires manual review'; end if;

  update public.rider_payouts
  set status='processing',approved_at=now(),approved_by=auth.uid()
  where id=p_payout_id;

  update public.rider_payout_requests
  set status='approved',reviewed_at=now(),reviewed_by=auth.uid()
  where payout_id=p_payout_id;

  perform public.rabta_write_admin_audit(
    'rider_payout_approved','rider_payouts',p_payout_id,
    jsonb_build_object('amount',v_p.amount,'rider_user_id',v_p.rider_user_id)
  );
end;
$$;

-- Bulk approval is all-or-nothing. Any unverified or flagged item blocks the batch.
create or replace function public.rabta_admin_approve_rider_payout_batch(p_batch_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if not public.rabta_admin_has_permission('payouts.manage') then
    raise exception 'Permission denied';
  end if;

  if not exists (select 1 from public.rider_payout_batches where id=p_batch_id) then
    raise exception 'Register batch not found';
  end if;

  if exists (
    select 1
    from public.rider_payout_batch_items i
    join public.rider_payouts p on p.id=i.payout_id
    left join public.rider_payout_destinations d on d.rider_user_id=p.rider_user_id
    where i.batch_id=p_batch_id and p.status='pending'
      and (
        i.requires_manual_review
        or d.verification_status is distinct from 'verified'
        or d.payout_method is distinct from p.payout_method
        or (
          p.payout_method='WAMD'
          and regexp_replace(upper(coalesce(d.wamd_number,'')),'\s','','g')
              is distinct from
              regexp_replace(upper(coalesce(p.destination_snapshot->>'wamd_number','')),'\s','','g')
        )
        or (
          p.payout_method='IBAN'
          and regexp_replace(upper(coalesce(d.iban,'')),'\s','','g')
              is distinct from
              regexp_replace(upper(coalesce(p.destination_snapshot->>'iban','')),'\s','','g')
        )
      )
  ) then
    raise exception 'Batch contains an unverified destination or a manual-review exception';
  end if;

  update public.rider_payouts p
  set status='processing',approved_at=now(),approved_by=auth.uid()
  from public.rider_payout_batch_items i
  where i.batch_id=p_batch_id and i.payout_id=p.id and p.status='pending';

  get diagnostics v_count = row_count;

  update public.rider_payout_requests r
  set status='approved',reviewed_at=now(),reviewed_by=auth.uid()
  from public.rider_payouts p
  where p.batch_id=p_batch_id and r.payout_id=p.id;

  update public.rider_payout_batches
  set status='approved' where id=p_batch_id;

  perform public.rabta_write_admin_audit(
    'rider_payout_batch_approved','rider_payout_batches',p_batch_id,
    jsonb_build_object('approved_count',v_count)
  );

  return v_count;
end;
$$;

create or replace function public.rabta_admin_reject_rider_payout(
  p_payout_id uuid,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_p public.rider_payouts%rowtype;
begin
  if not public.rabta_admin_has_permission('payouts.manage') then
    raise exception 'Permission denied';
  end if;
  if nullif(trim(p_reason),'') is null then
    raise exception 'A rejection reason is required';
  end if;

  select * into v_p from public.rider_payouts
  where id=p_payout_id for update;
  if not found or v_p.status not in ('pending','processing') then
    raise exception 'Payout cannot be rejected in its current state';
  end if;

  update public.rider_payouts
  set status='failed',rejection_reason=trim(p_reason),note=trim(p_reason),
      processed_at=now(),processed_by=auth.uid()
  where id=p_payout_id;

  update public.rider_payout_requests
  set status='rejected',rejection_reason=trim(p_reason),
      reviewed_at=now(),reviewed_by=auth.uid()
  where payout_id=p_payout_id;

  update public.rider_earnings e
  set status=case when e.status='paid' then 'paid' else 'unpaid' end
  where e.id in (
    select a.earning_id from public.rider_payout_allocations a
    where a.payout_id=p_payout_id
  )
  and not exists (
    select 1 from public.rider_payout_allocations a
    join public.rider_payouts p on p.id=a.payout_id
    where a.earning_id=e.id and p.status not in ('failed','cancelled')
  );

  perform public.rabta_write_admin_audit(
    'rider_payout_rejected','rider_payouts',p_payout_id,
    jsonb_build_object('reason',trim(p_reason),'amount',v_p.amount)
  );
end;
$$;

-- Finance records the actual transfer only after sending it through WAMD/bank.
create or replace function public.rabta_admin_mark_rider_payout_paid(
  p_payout_id uuid,
  p_transfer_reference text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_p public.rider_payouts%rowtype;
begin
  if not public.rabta_admin_has_permission('payouts.manage') then
    raise exception 'Permission denied';
  end if;
  if nullif(trim(p_transfer_reference),'') is null then
    raise exception 'Transfer reference is required';
  end if;

  select * into v_p from public.rider_payouts
  where id=p_payout_id for update;
  if not found or v_p.status <> 'processing' then
    raise exception 'Only approved payouts can be marked paid';
  end if;

  update public.rider_payouts
  set status='paid',payment_reference=trim(p_transfer_reference),
      processed_at=now(),processed_by=auth.uid()
  where id=p_payout_id;

  update public.rider_payout_requests
  set status='paid',reviewed_at=now(),reviewed_by=auth.uid()
  where payout_id=p_payout_id;

  update public.rider_earnings e
  set status='paid',paid_at=now(),payout_id=p_payout_id
  where e.id in (
    select a.earning_id from public.rider_payout_allocations a
    where a.payout_id=p_payout_id
      and (
        select coalesce(sum(a2.allocated_amount),0)
        from public.rider_payout_allocations a2
        join public.rider_payouts p2 on p2.id=a2.payout_id
        where a2.earning_id=e.id and p2.status='paid'
      ) >= e.amount
  );

  perform public.rabta_write_admin_audit(
    'rider_payout_marked_paid','rider_payouts',p_payout_id,
    jsonb_build_object('amount',v_p.amount,
                       'transfer_reference',trim(p_transfer_reference))
  );
end;
$$;

create or replace function public.rabta_admin_list_rider_earnings(p_payout_id uuid)
returns table (
  earning_id uuid,
  rider_user_id uuid,
  order_id uuid,
  task_id uuid,
  amount numeric,
  allocated_amount numeric,
  earning_type text,
  status text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.rabta_admin_has_permission('rider_earnings.view')
     and not public.rabta_admin_has_permission('payouts.view') then
    raise exception 'Permission denied';
  end if;
  return query
  select e.id,e.rider_user_id,e.order_id,e.task_id,e.amount,
         a.allocated_amount,e.earning_type,e.status,e.created_at
  from public.rider_payout_allocations a
  join public.rider_earnings e on e.id=a.earning_id
  where a.payout_id=p_payout_id
  order by e.created_at;
end;
$$;

create or replace function public.rider_payout_earnings(p_payout_id uuid)
returns table (
  earning_id uuid,
  order_id uuid,
  task_id uuid,
  amount numeric,
  allocated_amount numeric,
  earning_type text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not exists (
    select 1 from public.rider_payouts
    where id=p_payout_id and rider_user_id=auth.uid()
  ) then raise exception 'Payout not found'; end if;

  return query
  select e.id,e.order_id,e.task_id,e.amount,a.allocated_amount,
         e.earning_type,e.created_at
  from public.rider_payout_allocations a
  join public.rider_earnings e on e.id=a.earning_id
  where a.payout_id=p_payout_id
  order by e.created_at;
end;
$$;

-- Restrict all RPCs to authenticated callers; each function performs its own checks.
revoke all on function public.rabta_rider_working_days_elapsed(timestamptz) from public,anon;
revoke all on function public.rider_payout_overview() from public,anon;
revoke all on function public.rider_payout_history() from public,anon;
revoke all on function public.rider_request_payout(numeric) from public,anon;
revoke all on function public.rabta_admin_list_payout_settings() from public,anon;
revoke all on function public.rabta_admin_set_payout_settings(numeric,time) from public,anon;
revoke all on function public.rabta_admin_compile_rider_payout_register() from public,anon;
revoke all on function public.rabta_admin_list_rider_payout_register() from public,anon;
revoke all on function public.rabta_admin_approve_rider_payout(uuid) from public,anon;
revoke all on function public.rabta_admin_approve_rider_payout_batch(uuid) from public,anon;
revoke all on function public.rabta_admin_reject_rider_payout(uuid,text) from public,anon;
revoke all on function public.rabta_admin_mark_rider_payout_paid(uuid,text) from public,anon;
revoke all on function public.rabta_admin_list_rider_earnings(uuid) from public,anon;
revoke all on function public.rider_payout_earnings(uuid) from public,anon;

grant execute on function public.rabta_rider_working_days_elapsed(timestamptz) to authenticated;
grant execute on function public.rider_payout_overview() to authenticated;
grant execute on function public.rider_payout_history() to authenticated;
grant execute on function public.rider_request_payout(numeric) to authenticated;
grant execute on function public.rabta_admin_list_payout_settings() to authenticated;
grant execute on function public.rabta_admin_set_payout_settings(numeric,time) to authenticated;
grant execute on function public.rabta_admin_compile_rider_payout_register() to authenticated;
grant execute on function public.rabta_admin_list_rider_payout_register() to authenticated;
grant execute on function public.rabta_admin_approve_rider_payout(uuid) to authenticated;
grant execute on function public.rabta_admin_approve_rider_payout_batch(uuid) to authenticated;
grant execute on function public.rabta_admin_reject_rider_payout(uuid,text) to authenticated;
grant execute on function public.rabta_admin_mark_rider_payout_paid(uuid,text) to authenticated;
grant execute on function public.rabta_admin_list_rider_earnings(uuid) to authenticated;
grant execute on function public.rider_payout_earnings(uuid) to authenticated;

commit;
