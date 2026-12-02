-- RABTA vendor API integration foundation. Schema only; no raw API keys are stored.
create table if not exists public.vendor_api_accounts (
 vendor_user_id uuid primary key references public.vendor_profiles(user_id) on delete cascade,
 status text not null default 'pending' check(status in ('pending','active','suspended','revoked')),
 billing_mode text not null default 'prepaid' check(billing_mode='prepaid'),
 available_balance numeric(12,3) not null default 0 check(available_balance>=0),
 reserved_balance numeric(12,3) not null default 0 check(reserved_balance>=0),
 low_balance_threshold numeric(12,3) not null default 5 check(low_balance_threshold>=0),
 approved_by uuid, approved_at timestamptz, suspended_at timestamptz, suspension_reason text,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.vendor_api_credentials (
 id uuid primary key default gen_random_uuid(),
 vendor_user_id uuid not null references public.vendor_api_accounts(vendor_user_id) on delete cascade,
 label text not null default 'Primary integration', key_prefix text not null,
 key_hash text not null unique,
 status text not null default 'active' check(status in ('active','revoked')),
 last_used_at timestamptz, expires_at timestamptz, revoked_at timestamptz,
 created_at timestamptz not null default now()
);
create index if not exists vendor_api_credentials_vendor_idx on public.vendor_api_credentials(vendor_user_id,created_at desc);
create table if not exists public.vendor_api_ledger (
 id uuid primary key default gen_random_uuid(),
 vendor_user_id uuid not null references public.vendor_api_accounts(vendor_user_id) on delete cascade,
 entry_type text not null check(entry_type in ('top_up','order_reserve','order_charge','reservation_release','cancellation_charge','return_charge','refund','adjustment')),
 amount numeric(12,3) not null check(amount>0),
 balance_effect text not null check(balance_effect in ('credit','debit','reserve','release')),
 available_balance_after numeric(12,3) not null check(available_balance_after>=0),
 reserved_balance_after numeric(12,3) not null check(reserved_balance_after>=0),
 order_id uuid references public.delivery_orders(id) on delete set null,
 external_reference text, description text not null, created_by uuid, created_at timestamptz not null default now()
);
create index if not exists vendor_api_ledger_vendor_created_idx on public.vendor_api_ledger(vendor_user_id,created_at desc);
create unique index if not exists vendor_api_ledger_external_reference_uidx on public.vendor_api_ledger(vendor_user_id,external_reference) where external_reference is not null;
create table if not exists public.vendor_api_topup_requests (
 id uuid primary key default gen_random_uuid(),
 vendor_user_id uuid not null references public.vendor_api_accounts(vendor_user_id) on delete cascade,
 amount numeric(12,3) not null check(amount>0), payment_reference text not null,
 payment_method text not null default 'manual_transfer',
 status text not null default 'pending' check(status in ('pending','confirmed','rejected')),
 submitted_at timestamptz not null default now(), reviewed_at timestamptz, reviewed_by uuid, review_note text,
 unique(vendor_user_id,payment_reference)
);
create index if not exists vendor_api_topups_review_idx on public.vendor_api_topup_requests(status,submitted_at desc);
create table if not exists public.vendor_api_webhooks (
 id uuid primary key default gen_random_uuid(),
 vendor_user_id uuid not null references public.vendor_api_accounts(vendor_user_id) on delete cascade,
 endpoint_url text not null,
 subscribed_events text[] not null default array['order.created','order.status_changed','order.cancelled','order.returned'],
 status text not null default 'pending' check(status in ('pending','active','paused','disabled')),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 constraint vendor_api_webhook_https check(endpoint_url ~ '^https://')
);
create table if not exists public.vendor_api_event_outbox (
 id uuid primary key default gen_random_uuid(),
 vendor_user_id uuid not null references public.vendor_api_accounts(vendor_user_id) on delete cascade,
 webhook_id uuid references public.vendor_api_webhooks(id) on delete set null,
 order_id uuid references public.delivery_orders(id) on delete set null,
 event_type text not null, payload jsonb not null,
 delivery_status text not null default 'pending' check(delivery_status in ('pending','delivering','delivered','retrying','failed')),
 attempts integer not null default 0 check(attempts>=0), next_attempt_at timestamptz not null default now(),
 last_http_status integer, last_error text, created_at timestamptz not null default now(), delivered_at timestamptz
);
create index if not exists vendor_api_outbox_dispatch_idx on public.vendor_api_event_outbox(delivery_status,next_attempt_at) where delivery_status in ('pending','retrying');
create table if not exists public.vendor_api_idempotency (
 vendor_user_id uuid not null references public.vendor_api_accounts(vendor_user_id) on delete cascade,
 idempotency_key text not null, request_hash text not null, response_status integer, response_body jsonb,
 created_at timestamptz not null default now(), expires_at timestamptz not null default(now()+interval '48 hours'),
 primary key(vendor_user_id,idempotency_key)
);
alter table public.delivery_orders add column if not exists source_channel text not null default 'manual';
alter table public.delivery_orders add column if not exists external_order_reference text;
alter table public.delivery_orders add column if not exists api_integration_vendor_user_id uuid references public.vendor_api_accounts(vendor_user_id) on delete set null;
alter table public.delivery_orders drop constraint if exists delivery_orders_source_channel_check;
alter table public.delivery_orders add constraint delivery_orders_source_channel_check check(source_channel in ('manual','vendor_api','admin'));
create unique index if not exists delivery_orders_vendor_external_reference_uidx on public.delivery_orders(vendor_user_id,external_order_reference) where external_order_reference is not null;
alter table public.vendor_api_accounts enable row level security;
alter table public.vendor_api_credentials enable row level security;
alter table public.vendor_api_ledger enable row level security;
alter table public.vendor_api_topup_requests enable row level security;
alter table public.vendor_api_webhooks enable row level security;
alter table public.vendor_api_event_outbox enable row level security;
alter table public.vendor_api_idempotency enable row level security;
drop policy if exists vendor_api_accounts_select_own on public.vendor_api_accounts;
create policy vendor_api_accounts_select_own on public.vendor_api_accounts for select to authenticated using(vendor_user_id=(select auth.uid()));
drop policy if exists vendor_api_accounts_insert_own on public.vendor_api_accounts;
create policy vendor_api_accounts_insert_own on public.vendor_api_accounts for insert to authenticated with check(
 vendor_user_id=(select auth.uid()) and exists(select 1 from public.vendor_profiles vp where vp.user_id=(select auth.uid()))
 and status='pending' and billing_mode='prepaid' and available_balance=0 and reserved_balance=0
);
drop policy if exists vendor_api_ledger_select_own on public.vendor_api_ledger;
create policy vendor_api_ledger_select_own on public.vendor_api_ledger for select to authenticated using(vendor_user_id=(select auth.uid()));
drop policy if exists vendor_api_topups_select_own on public.vendor_api_topup_requests;
create policy vendor_api_topups_select_own on public.vendor_api_topup_requests for select to authenticated using(vendor_user_id=(select auth.uid()));
drop policy if exists vendor_api_webhooks_select_own on public.vendor_api_webhooks;
create policy vendor_api_webhooks_select_own on public.vendor_api_webhooks for select to authenticated using(vendor_user_id=(select auth.uid()));
revoke all on public.vendor_api_credentials,public.vendor_api_event_outbox,public.vendor_api_idempotency from anon,authenticated;
revoke insert,update,delete on public.vendor_api_accounts,public.vendor_api_ledger,public.vendor_api_topup_requests,public.vendor_api_webhooks from anon,authenticated;
grant select on public.vendor_api_accounts,public.vendor_api_ledger,public.vendor_api_topup_requests,public.vendor_api_webhooks to authenticated;
comment on table public.vendor_api_accounts is 'Separate prepaid API delivery balance; never merged with cancellation/refund credit.';
comment on table public.vendor_api_ledger is 'Append-only financial ledger for API reservations, charges, releases, top-ups and refunds.';
comment on table public.vendor_api_topup_requests is 'Vendor top-up submissions remain pending until Finance verifies actual receipt.';
comment on table public.vendor_api_credentials is 'Server-only credential hashes. Raw API keys are shown once and never stored.';
comment on table public.vendor_api_event_outbox is 'Durable webhook outbox for order lifecycle, cancellation and return events.';
