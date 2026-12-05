-- Rider push notifications (Expo Push API), built on the existing notifications table / rabta_notify helper.
-- NOT APPLIED to any database yet: requires explicit approval. Rollback notes at the bottom.
--
-- Design
--   * rider_push_devices   : one row per Expo push token, owned by a rider. No client policies; managed only via RPCs.
--   * rider_push_outbox    : one row per dispatchable order (or bulk batch). UNIQUE(dedupe_key) prevents duplicate pushes.
--   * rider_push_deliveries: one row per (outbox, device) send attempt, with Expo ticket and receipt state.
--   * Trigger on delivery_orders enqueues an outbox row exactly when an order first becomes dispatchable
--     (payment confirmed => rabta_dispatch_allowed). Unpaid / awaiting-verification orders never notify riders.
--   * Eligibility (approved rider, no active task, enabled device) is computed server-side in rider_push_claim.
--   * The Edge Function rider-push-dispatch is the only caller of rider_push_claim / record / receipts (service_role).

create table if not exists public.rider_push_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  expo_push_token text not null unique,
  platform text not null check (platform in ('android','ios')),
  device_label text,
  enabled boolean not null default true,
  failure_count integer not null default 0,
  last_error text,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint rider_push_token_format check (expo_push_token ~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,}\]$')
);
create index if not exists rider_push_devices_user_idx on public.rider_push_devices(user_id) where enabled;
alter table public.rider_push_devices enable row level security;

create table if not exists public.rider_push_outbox (
  id uuid primary key default gen_random_uuid(),
  dedupe_key text not null unique,
  order_id uuid not null,
  batch_id uuid,
  order_count integer not null default 1,
  status text not null default 'pending' check (status in ('pending','processing','done','failed','skipped')),
  attempts integer not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  processed_at timestamptz
);
create index if not exists rider_push_outbox_pending_idx on public.rider_push_outbox(created_at) where status in ('pending','processing');
alter table public.rider_push_outbox enable row level security;

create table if not exists public.rider_push_deliveries (
  id uuid primary key default gen_random_uuid(),
  outbox_id uuid not null references public.rider_push_outbox(id) on delete cascade,
  device_id uuid not null references public.rider_push_devices(id) on delete cascade,
  ticket_id text,
  status text not null default 'sent' check (status in ('sent','delivered','error','invalid_token')),
  error text,
  created_at timestamptz not null default now(),
  receipt_checked_at timestamptz,
  unique (outbox_id, device_id)
);
alter table public.rider_push_deliveries enable row level security;

revoke all on public.rider_push_devices, public.rider_push_outbox, public.rider_push_deliveries from public, anon, authenticated;

-- Rider registers (or refreshes) a device token. The token is bound to the caller; a token seen on another account
-- (shared phone / re-login) is reassigned to the current rider so the previous user stops receiving it.
create or replace function public.rider_register_push_token(p_token text, p_platform text, p_label text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Please sign in again.'; end if;
  if not exists (select 1 from public.rider_profiles where user_id = v_uid) then
    raise exception 'Only riders can register for delivery notifications.';
  end if;
  if p_token is null or p_token !~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,}\]$' then
    raise exception 'Invalid push token.';
  end if;
  if p_platform not in ('android','ios') then raise exception 'Invalid platform.'; end if;
  insert into public.rider_push_devices (user_id, expo_push_token, platform, device_label, enabled, failure_count, last_error, last_seen_at)
  values (v_uid, p_token, p_platform, left(p_label, 80), true, 0, null, now())
  on conflict (expo_push_token) do update
    set user_id = excluded.user_id, platform = excluded.platform, device_label = excluded.device_label,
        enabled = true, failure_count = 0, last_error = null, last_seen_at = now();
end $$;

create or replace function public.rider_unregister_push_token(p_token text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  update public.rider_push_devices set enabled = false where expo_push_token = p_token and user_id = auth.uid();
end $$;

grant execute on function public.rider_register_push_token(text, text, text) to authenticated;
grant execute on function public.rider_unregister_push_token(text) to authenticated;

-- Enqueue exactly once per order (or per bulk batch) when an order first becomes dispatchable.
create or replace function public.rabta_enqueue_rider_push()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_key text; v_count integer;
begin
  if new.status is distinct from 'pending' then return new; end if;
  if not public.rabta_dispatch_allowed(new.payment_status) then return new; end if;
  if tg_op = 'UPDATE' then
    if public.rabta_dispatch_allowed(old.payment_status) and old.status is not distinct from 'pending' then
      return new; -- was already dispatchable
    end if;
  end if;
  v_key := coalesce('batch:' || new.batch_id::text, 'order:' || new.id::text);
  select count(*) into v_count from public.delivery_orders where new.batch_id is not null and batch_id = new.batch_id;
  insert into public.rider_push_outbox (dedupe_key, order_id, batch_id, order_count)
  values (v_key, new.id, new.batch_id, greatest(coalesce(v_count, 1), 1))
  on conflict (dedupe_key) do nothing;
  return new;
end $$;

drop trigger if exists rabta_enqueue_rider_push_trigger on public.delivery_orders;
create trigger rabta_enqueue_rider_push_trigger
  after insert or update of payment_status, status on public.delivery_orders
  for each row execute function public.rabta_enqueue_rider_push();

-- Service-role only. Claims pending outbox rows (SKIP LOCKED => safe with concurrent invocations). Every claimed outbox
-- row is returned at least once: with the eligible devices (approved rider, no active task, enabled device), or with
-- NULL device columns when nobody is eligible / the order is no longer dispatchable, so the caller can close it.
create or replace function public.rider_push_claim(p_limit integer default 20)
returns table (outbox_id uuid, order_id uuid, batch_id uuid, order_count integer, device_id uuid, user_id uuid, expo_push_token text)
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(auth.role(), current_setting('request.jwt.claim.role', true), '') <> 'service_role' and session_user not in ('postgres','supabase_admin') then
    raise exception 'service role required';
  end if;
  -- Re-queue rows stuck in processing for more than 5 minutes (crashed invocation); give up after 5 attempts.
  update public.rider_push_outbox set status = 'pending' where status = 'processing' and claimed_at < now() - interval '5 minutes' and attempts < 5;
  update public.rider_push_outbox set status = 'failed', last_error = coalesce(last_error, 'too many attempts'), processed_at = now()
    where status in ('pending','processing') and attempts >= 5 and (status = 'pending' or claimed_at < now() - interval '5 minutes');
  return query
  with claimed as (
    select o.id from public.rider_push_outbox o where o.status = 'pending' and o.attempts < 5 order by o.created_at limit greatest(p_limit, 1) for update skip locked
  ), upd as (
    update public.rider_push_outbox o set status = 'processing', claimed_at = now(), attempts = o.attempts + 1,
      -- bulk size is counted at claim time, once every order of the batch exists and is dispatchable
      order_count = greatest(o.order_count, coalesce((select count(*) from public.delivery_orders b
        where o.batch_id is not null and b.batch_id = o.batch_id and b.status = 'pending' and public.rabta_dispatch_allowed(b.payment_status)), 1)::int)
    from claimed c where o.id = c.id returning o.*
  )
  select u.id, u.order_id, u.batch_id, u.order_count, e.dev_id, e.dev_user, e.dev_token
  from upd u
  left join lateral (
    select d.id as dev_id, d.user_id as dev_user, d.expo_push_token as dev_token
    from public.rider_push_devices d
    join public.rider_profiles rp on rp.user_id = d.user_id and rp.verification_status = 'approved'
    where d.enabled
      and exists (select 1 from public.delivery_orders dord where dord.id = u.order_id and dord.status = 'pending' and public.rabta_dispatch_allowed(dord.payment_status))
      and not exists (select 1 from public.rider_tasks t where t.rider_user_id = d.user_id and t.status in ('accepted','picked_up','in_progress','review_required'))
      and not exists (select 1 from public.rider_push_deliveries x where x.outbox_id = u.id and x.device_id = d.id)
  ) e on true;
end $$;

-- Service-role only. Records one send result and writes the in-app history row through the existing rabta_notify helper.
create or replace function public.rider_push_record(p_outbox uuid, p_device uuid, p_ticket text, p_status text, p_error text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_user uuid; v_order uuid; v_count integer;
begin
  if coalesce(auth.role(), current_setting('request.jwt.claim.role', true), '') <> 'service_role' and session_user not in ('postgres','supabase_admin') then
    raise exception 'service role required';
  end if;
  insert into public.rider_push_deliveries (outbox_id, device_id, ticket_id, status, error)
  values (p_outbox, p_device, p_ticket, p_status, left(p_error, 300))
  on conflict (outbox_id, device_id) do update set ticket_id = excluded.ticket_id, status = excluded.status, error = excluded.error;
  select user_id into v_user from public.rider_push_devices where id = p_device;
  if p_status = 'invalid_token' then
    update public.rider_push_devices set enabled = false, last_error = 'DeviceNotRegistered' where id = p_device;
  elsif p_status = 'error' then
    update public.rider_push_devices set failure_count = failure_count + 1, last_error = left(p_error, 200),
      enabled = (failure_count + 1) < 5 where id = p_device;
  elsif p_status = 'sent' and v_user is not null then
    select order_id, order_count into v_order, v_count from public.rider_push_outbox where id = p_outbox;
    -- one in-app history entry per rider and outbox row, even if the rider has several devices
    if not exists (select 1 from public.notifications where user_id = v_user and kind = 'new_delivery' and data->>'outbox_id' = p_outbox::text) then
      perform public.rabta_notify(v_user, 'new_delivery', 'New delivery available',
        case when v_count > 1 then v_count || ' new deliveries are available. Open Jobs to review.' else 'A new delivery is available. Open Jobs to review.' end,
        'jobs', v_order, jsonb_build_object('outbox_id', p_outbox, 'order_count', v_count));
    end if;
  end if;
end $$;

create or replace function public.rider_push_finish(p_outbox uuid, p_status text, p_error text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if coalesce(auth.role(), current_setting('request.jwt.claim.role', true), '') <> 'service_role' and session_user not in ('postgres','supabase_admin') then
    raise exception 'service role required';
  end if;
  if p_status not in ('done','failed','skipped','pending') then raise exception 'bad status'; end if;
  update public.rider_push_outbox set status = p_status, last_error = left(p_error, 300),
    processed_at = case when p_status = 'pending' then null else now() end where id = p_outbox;
end $$;

-- Service-role only. Tickets older than 2 minutes that have no receipt yet.
create or replace function public.rider_push_pending_receipts(p_limit integer default 200)
returns table (delivery_id uuid, device_id uuid, ticket_id text)
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(auth.role(), current_setting('request.jwt.claim.role', true), '') <> 'service_role' and session_user not in ('postgres','supabase_admin') then
    raise exception 'service role required';
  end if;
  return query select x.id, x.device_id, x.ticket_id from public.rider_push_deliveries x
    where x.status = 'sent' and x.ticket_id is not null and x.receipt_checked_at is null and x.created_at < now() - interval '2 minutes'
    order by x.created_at limit p_limit;
end $$;

create or replace function public.rider_push_apply_receipt(p_delivery uuid, p_ok boolean, p_error text default null, p_invalid boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare v_device uuid;
begin
  if coalesce(auth.role(), current_setting('request.jwt.claim.role', true), '') <> 'service_role' and session_user not in ('postgres','supabase_admin') then
    raise exception 'service role required';
  end if;
  update public.rider_push_deliveries set receipt_checked_at = now(),
    status = case when p_ok then 'delivered' when p_invalid then 'invalid_token' else 'error' end, error = left(p_error, 300)
    where id = p_delivery returning device_id into v_device;
  if p_invalid and v_device is not null then
    update public.rider_push_devices set enabled = false, last_error = 'DeviceNotRegistered' where id = v_device;
  end if;
end $$;

revoke all on function public.rider_push_claim(integer), public.rider_push_record(uuid, uuid, text, text, text),
  public.rider_push_finish(uuid, text, text), public.rider_push_pending_receipts(integer),
  public.rider_push_apply_receipt(uuid, boolean, text, boolean), public.rabta_enqueue_rider_push() from public, anon, authenticated;
grant execute on function public.rider_push_claim(integer), public.rider_push_record(uuid, uuid, text, text, text),
  public.rider_push_finish(uuid, text, text), public.rider_push_pending_receipts(integer),
  public.rider_push_apply_receipt(uuid, boolean, text, boolean) to service_role;

-- Rollback (if ever applied and needed):
--   drop trigger rabta_enqueue_rider_push_trigger on public.delivery_orders;
--   drop function public.rabta_enqueue_rider_push, public.rider_push_claim, public.rider_push_record, public.rider_push_finish,
--     public.rider_push_pending_receipts, public.rider_push_apply_receipt, public.rider_register_push_token, public.rider_unregister_push_token;
--   drop table public.rider_push_deliveries, public.rider_push_outbox, public.rider_push_devices;
