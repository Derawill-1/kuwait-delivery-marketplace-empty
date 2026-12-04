-- RABTA: price integrity and creation lock-down.
-- Impact: (1) vendors can no longer INSERT into delivery_orders directly (RLS policy removed); the only creation
-- path is the SECURITY DEFINER RPC vendor_submit_order_with_payment / create_delivery_batch, which prices the order
-- server-side. (2) an order can only become 'paid' once the server has locked its price and rider earning.
-- Data safety: no rows are modified. Existing unpriced orders keep their state and simply cannot be marked paid.
-- Rollback: recreate policy "Vendors can create their own single orders" (insert, authenticated,
--   with check (vendor_user_id = auth.uid() and batch_id is null)) and drop trigger rabta_require_price_before_paid_trigger.

drop policy if exists "Vendors can create their own single orders" on public.delivery_orders;

create or replace function public.rabta_require_price_before_paid()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.payment_status = 'paid' and old.payment_status is distinct from 'paid'
     and (new.price_locked_at is null or new.rider_pay is null or new.rider_pay <= 0 or new.rabta_service_fee is null) then
    raise exception 'This order has no server-calculated price yet, so it cannot be marked paid or released to riders.';
  end if;
  return new;
end;
$$;

drop trigger if exists rabta_require_price_before_paid_trigger on public.delivery_orders;
create trigger rabta_require_price_before_paid_trigger
  before update of payment_status on public.delivery_orders
  for each row execute function public.rabta_require_price_before_paid();
