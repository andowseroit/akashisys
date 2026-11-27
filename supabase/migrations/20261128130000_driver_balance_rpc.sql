-- Drivers receive the same authoritative balance projection as admin without
-- direct access to the admin-only outstanding_settlements table.
create or replace function private.driver_outstanding_balances()
returns table(
  shop_id uuid, shop_name text, owner_name text, address text,
  outstanding_amount numeric, last_transaction_at timestamptz)
language plpgsql security definer set search_path=''
as $$
begin
  if not exists (select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='driver') then
    raise exception 'Driver access required';
  end if;
  return query
  with sales_totals as (
    select s.shop_id, coalesce(sum(s.total_amount),0) total_sold, max(s.sold_at) last_at
    from public.sales s where s.voided_at is null group by s.shop_id
  ), return_totals as (
    select r.shop_id, coalesce(sum(r.total_loss),0) total_returned, max(r.returned_at) last_at
    from public.returns r where r.voided_at is null group by r.shop_id
  ), payment_totals as (
    select p.shop_id, coalesce(sum(p.amount),0) total_paid, max(p.paid_at) last_at
    from public.payments p where p.voided_at is null group by p.shop_id
  ), settlement_totals as (
    select os.shop_id, coalesce(sum(os.settled_amount),0) total_settled, max(os.settled_at) last_at
    from public.outstanding_settlements os group by os.shop_id
  )
  select sh.id, sh.name, sh.owner_name, sh.address,
    greatest(0::numeric,coalesce(st.total_sold,0)-coalesce(rt.total_returned,0)
      -coalesce(pt.total_paid,0)-coalesce(xt.total_settled,0)),
    greatest(coalesce(st.last_at,'epoch'::timestamptz),coalesce(rt.last_at,'epoch'::timestamptz),
      coalesce(pt.last_at,'epoch'::timestamptz),coalesce(xt.last_at,'epoch'::timestamptz))
  from public.shops sh
  left join sales_totals st on st.shop_id=sh.id
  left join return_totals rt on rt.shop_id=sh.id
  left join payment_totals pt on pt.shop_id=sh.id
  left join settlement_totals xt on xt.shop_id=sh.id
  where sh.is_active=true;
end; $$;

grant execute on function private.driver_outstanding_balances() to authenticated;

create or replace function public.driver_outstanding_balances()
returns table(
  shop_id uuid, shop_name text, owner_name text, address text,
  outstanding_amount numeric, last_transaction_at timestamptz)
language sql security invoker set search_path=''
as $$ select * from private.driver_outstanding_balances(); $$;

revoke all on function public.driver_outstanding_balances() from public;
grant execute on function public.driver_outstanding_balances() to authenticated;

