-- Minimal stand-ins (columns/constraints copied from the LIVE schema, read-only inspection) for a scratch PostgreSQL.
-- Only the objects rabta_vendor_api_set_status touches. Never run against a real project.
do $$ begin if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if; if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if; if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if; end $$;
create table public.admin_roles(role_key text primary key, permissions text[] not null default '{}');
create table public.admin_staff(user_id uuid primary key, role_key text not null references public.admin_roles(role_key), full_name text, is_active boolean not null default true);
create table public.admin_audit_log(id uuid primary key default gen_random_uuid(), actor_id uuid, action text not null, target_type text, target_id text, details jsonb not null default '{}', created_at timestamptz not null default now());
create table public.vendor_profiles(user_id uuid primary key, business_name text, account_status text not null default 'active');
create table public.vendor_api_accounts(vendor_user_id uuid primary key references public.vendor_profiles(user_id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','active','suspended','revoked')),
  billing_mode text not null default 'checkout_based_pending', approved_by uuid, approved_at timestamptz, suspended_at timestamptz,
  suspension_reason text, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table public.vendor_api_credentials(id uuid primary key default gen_random_uuid(), vendor_user_id uuid not null references public.vendor_api_accounts(vendor_user_id) on delete cascade,
  label text not null default 'k', key_prefix text not null default 'p', key_hash text not null unique, status text not null default 'active' check (status in ('active','revoked')),
  last_used_at timestamptz, expires_at timestamptz, revoked_at timestamptz, created_at timestamptz not null default now());
create table public.notifications(id uuid primary key default gen_random_uuid(), user_id uuid not null, kind text not null, title text not null, body text, link_section text, order_id uuid, data jsonb not null default '{}', read_at timestamptz, created_at timestamptz not null default now());
-- failure injection used only by the tests
create table public.test_flags(name text primary key, on_ boolean not null default false);
create function public.test_fail() returns trigger language plpgsql as $$ begin if exists (select 1 from public.test_flags where name = tg_table_name and on_) then raise exception 'injected failure on %', tg_table_name; end if; return new; end $$;
create trigger t_fail before insert on public.notifications for each row execute function public.test_fail();
create trigger t_fail before insert on public.admin_audit_log for each row execute function public.test_fail();
create trigger t_fail_cred before update on public.vendor_api_credentials for each row execute function public.test_fail();
