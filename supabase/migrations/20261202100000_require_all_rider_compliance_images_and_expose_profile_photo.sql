-- Keep the native Rider three-image submission and Owner review queue in sync.
-- The rider must submit both Civil ID sides and a profile photo.
-- The owner review queue returns all three private Storage paths.

begin;

drop function if exists public.rabta_admin_list_rider_verification_queue();

create function public.rabta_admin_list_rider_verification_queue()
returns table(
  user_id uuid,
  full_name text,
  whatsapp_mobile text,
  civil_id_number text,
  civil_id_front_path text,
  civil_id_back_path text,
  profile_photo_path text,
  verification_status text,
  submitted_at timestamptz,
  review_action text,
  review_note text,
  reviewed_at timestamptz,
  whatsapp_contact_checked boolean,
  local_call_checked boolean,
  contact_check_note text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.rabta_admin_has_permission('riders.verify') then
    raise exception 'Not authorized to review rider documents';
  end if;

  return query
  select
    r.user_id,
    r.full_name,
    r.whatsapp_mobile,
    r.civil_id_number,
    r.civil_id_front_path,
    r.civil_id_back_path,
    r.profile_photo_path,
    r.verification_status,
    r.civil_id_submitted_at,
    r.verification_review_action,
    r.verification_review_note,
    r.verification_reviewed_at,
    r.whatsapp_contact_checked,
    r.local_call_checked,
    r.contact_check_note
  from public.rider_profiles r
  where r.verification_status in ('submitted', 'rejected')
  order by r.civil_id_submitted_at desc nulls last
  limit 250;
end;
$$;

revoke all on function public.rabta_admin_list_rider_verification_queue() from public, anon;
grant execute on function public.rabta_admin_list_rider_verification_queue() to authenticated, service_role;

create or replace function public.rider_submit_verification()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  rider_id uuid := auth.uid();
begin
  if rider_id is null then
    raise exception 'Please sign in.';
  end if;

  if not exists (
    select 1
    from public.rider_profiles p
    where p.user_id = rider_id
      and nullif(trim(coalesce(p.civil_id_number, '')), '') is not null
      and nullif(trim(coalesce(p.civil_id_front_path, '')), '') is not null
      and nullif(trim(coalesce(p.civil_id_back_path, '')), '') is not null
      and nullif(trim(coalesce(p.profile_photo_path, '')), '') is not null
      and p.verification_status <> 'approved'
  ) then
    raise exception 'Enter your Civil ID number and upload both sides plus your profile photo before submitting.';
  end if;

  perform set_config('app.rider_verification_submission', 'on', true);

  update public.rider_profiles
  set
    verification_status = 'submitted',
    civil_id_submitted_at = now(),
    verification_review_action = null,
    verification_review_note = null,
    verification_reviewed_by = null,
    verification_reviewed_at = null,
    whatsapp_contact_checked = false,
    local_call_checked = false,
    contact_check_note = null
  where user_id = rider_id;

  perform set_config('app.rider_verification_submission', 'off', true);
end;
$$;

commit;
