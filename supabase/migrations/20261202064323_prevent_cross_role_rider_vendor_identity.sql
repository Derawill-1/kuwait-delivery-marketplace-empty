-- Exported from the live Supabase migration history (version 20261202064323) so the repository can rebuild the database.
create or replace function public.rabta_guard_cross_role_identity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_mobile text;
  v_conflict boolean := false;
begin
  select lower(btrim(u.email)) into v_email
  from auth.users u where u.id = new.user_id;

  if tg_table_name = 'rider_profiles' then
    v_mobile := nullif(regexp_replace(coalesce(new.whatsapp_mobile, ''), '[^0-9]', '', 'g'), '');
    perform pg_advisory_xact_lock(hashtext('rabta-cross-role-email:' || coalesce(v_email, '')));
    if v_mobile is not null then
      perform pg_advisory_xact_lock(hashtext('rabta-cross-role-mobile:' || v_mobile));
    end if;
    select exists (
      select 1 from public.vendor_profiles v
      join auth.users u on u.id = v.user_id
      where v.user_id <> new.user_id
        and ((v_email is not null and lower(btrim(u.email)) = v_email)
          or (v_mobile is not null and nullif(regexp_replace(coalesce(v.mobile_number, ''), '[^0-9]', '', 'g'), '') = v_mobile))
    ) or exists (select 1 from public.vendor_profiles v where v.user_id = new.user_id)
    into v_conflict;
  elsif tg_table_name = 'vendor_profiles' then
    v_mobile := nullif(regexp_replace(coalesce(new.mobile_number, ''), '[^0-9]', '', 'g'), '');
    perform pg_advisory_xact_lock(hashtext('rabta-cross-role-email:' || coalesce(v_email, '')));
    if v_mobile is not null then
      perform pg_advisory_xact_lock(hashtext('rabta-cross-role-mobile:' || v_mobile));
    end if;
    select exists (
      select 1 from public.rider_profiles r
      join auth.users u on u.id = r.user_id
      where r.user_id <> new.user_id
        and ((v_email is not null and lower(btrim(u.email)) = v_email)
          or (v_mobile is not null and nullif(regexp_replace(coalesce(r.whatsapp_mobile, ''), '[^0-9]', '', 'g'), '') = v_mobile))
    ) or exists (select 1 from public.rider_profiles r where r.user_id = new.user_id)
    into v_conflict;
  end if;

  if v_conflict then
    raise exception using
      errcode = '23505',
      message = 'This email address or mobile number is already registered for the other RABTA account type. One person can register as either a Rider or a Vendor, not both.';
  end if;
  return new;
end;
$$;

drop trigger if exists rabta_rider_cross_role_identity_guard on public.rider_profiles;
create trigger rabta_rider_cross_role_identity_guard
before insert or update of user_id, whatsapp_mobile on public.rider_profiles
for each row execute function public.rabta_guard_cross_role_identity();

drop trigger if exists rabta_vendor_cross_role_identity_guard on public.vendor_profiles;
create trigger rabta_vendor_cross_role_identity_guard
before insert or update of user_id, mobile_number on public.vendor_profiles
for each row execute function public.rabta_guard_cross_role_identity();

revoke all on function public.rabta_guard_cross_role_identity() from public, anon;
grant execute on function public.rabta_guard_cross_role_identity() to authenticated;
