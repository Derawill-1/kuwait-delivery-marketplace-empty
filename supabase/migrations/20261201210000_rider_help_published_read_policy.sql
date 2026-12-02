-- Rider help articles are public to signed-in app users, but only when published.
-- Use SECURITY INVOKER so normal table RLS remains in force for the Rider read RPC.
grant select on table public.rider_help_articles to authenticated;

drop policy if exists rider_read_published_help_articles on public.rider_help_articles;
create policy rider_read_published_help_articles
on public.rider_help_articles
for select
to authenticated
using (is_published and (select auth.uid()) is not null);

alter function public.rider_list_help_articles() security invoker;
revoke all on function public.rider_list_help_articles() from public, anon;
grant execute on function public.rider_list_help_articles() to authenticated, service_role;
