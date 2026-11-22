begin;

-- Private Civil ID and rider document storage.
insert into storage.buckets (
  id, name, public, file_size_limit, allowed_mime_types
)
values (
  'rider-private-documents',
  'rider-private-documents',
  false,
  5242880,
  array['image/jpeg','image/png','image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = 5242880,
    allowed_mime_types = array['image/jpeg','image/png','image/webp'];

-- Riders may access only files in their own user-ID folder.
drop policy if exists "Rider documents own select" on storage.objects;
create policy "Rider documents own select"
on storage.objects for select to authenticated
using (
  bucket_id = 'rider-private-documents'
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "Rider documents own insert" on storage.objects;
create policy "Rider documents own insert"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'rider-private-documents'
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "Rider documents own update" on storage.objects;
create policy "Rider documents own update"
on storage.objects for update to authenticated
using (
  bucket_id = 'rider-private-documents'
  and (storage.foldername(name))[1] = auth.uid()::text
)
with check (
  bucket_id = 'rider-private-documents'
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "Rider documents own delete" on storage.objects;
create policy "Rider documents own delete"
on storage.objects for delete to authenticated
using (
  bucket_id = 'rider-private-documents'
  and (storage.foldername(name))[1] = auth.uid()::text
);

-- Permit the secure submission function to update verification timestamps.
create or replace function public.protect_rider_verification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if TG_OP = 'INSERT' then
    NEW.verification_status := 'unsubmitted';
    NEW.civil_id_submitted_at := NULL;
    NEW.approved_at := NULL;
  else
    NEW.user_id := OLD.user_id;

    if auth.role() is distinct from 'service_role'
       and current_setting('app.rider_verification_submission', true)
           is distinct from 'on' then
      if NEW.verification_status is distinct from OLD.verification_status
         or NEW.civil_id_submitted_at is distinct from OLD.civil_id_submitted_at
         or NEW.approved_at is distinct from OLD.approved_at then
        raise exception 'Rider verification can only be changed by authorized administrators or the secure submission function';
      end if;
    end if;
  end if;

  return NEW;
end;
$$;

-- Secure submission: requires Civil ID number and both document images.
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
      and p.verification_status <> 'approved'
  ) then
    raise exception 'Enter your Civil ID number and upload both sides before submitting.';
  end if;

  perform set_config('app.rider_verification_submission', 'on', true);

  update public.rider_profiles
  set civil_id_submitted_at = now()
  where user_id = rider_id;

  perform set_config('app.rider_verification_submission', 'off', true);
end;
$$;

-- Customer details are returned only to the assigned rider for an active task.
create or replace function public.rider_task_details(p_task_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  rider_id uuid := auth.uid();
  result jsonb;
begin
  if rider_id is null then
    raise exception 'Please sign in.';
  end if;

  if not exists (
    select 1
    from public.rider_tasks t
    where t.id = p_task_id
      and t.rider_user_id = rider_id
      and t.status in ('accepted','picked_up','in_progress','review_required')
  ) then
    raise exception 'Active task not found or access denied.';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'order_id', o.id,
        'order_number', o.order_number,
        'customer_name', o.customer_name,
        'customer_mobile', o.customer_mobile,
        'delivery_address', o.delivery_address,
        'delivery_area', o.delivery_area,
        'delivery_block', o.delivery_block,
        'delivery_street', o.delivery_street,
        'delivery_building', o.delivery_building,
        'delivery_instructions', o.delivery_instructions,
        'delivery_lat', o.delivery_lat,
        'delivery_lng', o.delivery_lng,
        'stop_sequence', rto.stop_sequence,
        'stop_status', rto.stop_status
      )
      order by rto.stop_sequence
    ),
    '[]'::jsonb
  )
  into result
  from public.rider_task_orders rto
  join public.delivery_orders o
    on o.id = rto.order_id
   and o.rider_task_id = p_task_id
  where rto.task_id = p_task_id;

  return result;
end;
$$;

revoke all on function public.rider_submit_verification() from public, anon;
grant execute on function public.rider_submit_verification() to authenticated;

revoke all on function public.rider_task_details(uuid) from public, anon;
grant execute on function public.rider_task_details(uuid) to authenticated;

commit;
