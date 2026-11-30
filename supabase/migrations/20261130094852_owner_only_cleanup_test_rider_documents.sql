create policy "RABTA owner can delete test rider documents"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'rider-private-documents'
  and exists (
    select 1
    from public.admin_staff s
    where s.user_id = (select auth.uid())
      and s.is_active = true
      and s.role_key = 'owner'
  )
);
