-- Financial integrity: outstanding balances are derived from the ledger and
-- administrative settlements are atomic, session-independent adjustments.
alter table public.outstanding_settlements
  add column if not exists idempotency_key text;

create unique index if not exists outstanding_settlements_idempotency_key_unique
  on public.outstanding_settlements (idempotency_key)
  where idempotency_key is not null;

-- Historical duplicate FK caused PostgREST to reject product embeds with
-- PGRST201. Keep the named FK used by the product UI and remove the duplicate.
alter table public.products drop constraint if exists fk_product_category;

drop view if exists public.outstanding_balances;
create view public.outstanding_balances with (security_invoker = true) as
with sales_totals as (
  select shop_id, coalesce(sum(total_amount),0) total_sold,
         count(*) total_transactions, max(sold_at) last_sale_at
  from public.sales where voided_at is null group by shop_id
), return_totals as (
  select shop_id, coalesce(sum(total_loss),0) total_returned
  from public.returns where voided_at is null group by shop_id
), payment_totals as (
  select shop_id, coalesce(sum(amount),0) total_paid, max(paid_at) last_payment_at
  from public.payments where voided_at is null group by shop_id
), settlement_totals as (
  select shop_id, coalesce(sum(settled_amount),0) total_settled,
         max(settled_at) last_settled_at
  from public.outstanding_settlements group by shop_id
)
select s.id shop_id, s.name shop_name, s.owner_name, s.phone, s.address,
       s.credit_limit, s.is_active, s.session_active, s.route_order,
       coalesce(st.total_sold,0) total_sold,
       coalesce(rt.total_returned,0) total_returns,
       coalesce(pt.total_paid,0) total_paid,
       coalesce(xt.total_settled,0) total_settled,
       greatest(0::numeric, coalesce(st.total_sold,0)-coalesce(rt.total_returned,0)
         -coalesce(pt.total_paid,0)-coalesce(xt.total_settled,0)) outstanding_amount,
       coalesce(st.total_transactions,0) total_transactions,
       st.last_sale_at, pt.last_payment_at, xt.last_settled_at
from public.shops s
left join sales_totals st on st.shop_id=s.id
left join return_totals rt on rt.shop_id=s.id
left join payment_totals pt on pt.shop_id=s.id
left join settlement_totals xt on xt.shop_id=s.id
where s.is_active=true and (select private.is_admin());

grant select on public.outstanding_balances to authenticated;

create or replace function private.admin_settle_outstanding(
  p_shop_id uuid, p_amount numeric, p_note text default null,
  p_paid_at timestamptz default now())
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_shop public.shops%rowtype; v_outstanding numeric; v_id uuid;
begin
  if not coalesce((select private.is_admin()),false) then raise exception 'Admin access required'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Settlement amount must be greater than zero'; end if;
  select * into v_shop from public.shops where id=p_shop_id and is_active=true for update;
  if not found then raise exception 'Active shop not found'; end if;
  select greatest(0::numeric,
    coalesce((select sum(total_amount) from public.sales where shop_id=p_shop_id and voided_at is null),0)
    -coalesce((select sum(total_loss) from public.returns where shop_id=p_shop_id and voided_at is null),0)
    -coalesce((select sum(amount) from public.payments where shop_id=p_shop_id and voided_at is null),0)
    -coalesce((select sum(settled_amount) from public.outstanding_settlements where shop_id=p_shop_id),0))
    into v_outstanding;
  if p_amount > v_outstanding then raise exception 'Settlement exceeds current outstanding balance (%).',v_outstanding; end if;
  insert into public.outstanding_settlements(shop_id,settled_amount,settled_by,notes,settled_at)
  values(p_shop_id,p_amount,coalesce((select auth.uid())::text,'admin'),nullif(trim(p_note),''),coalesce(p_paid_at,now()))
  returning id into v_id;
  return v_id;
end; $$;

create or replace function public.settle_outstanding(p_shop_id uuid,p_amount numeric,p_note text default null)
returns uuid language plpgsql security invoker set search_path=''
as $$ begin return private.admin_settle_outstanding(p_shop_id,p_amount,p_note,now()); end; $$;

grant execute on function private.admin_settle_outstanding(uuid,numeric,text,timestamptz) to authenticated;

create or replace function private.admin_settle_outstanding_idempotent(
  p_shop_id uuid,p_amount numeric,p_note text,p_idempotency_key text)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_id uuid;
begin
  if nullif(trim(p_idempotency_key),'') is null then raise exception 'Idempotency key is required'; end if;
  if not coalesce((select private.is_admin()),false) then raise exception 'Admin access required'; end if;
  select id into v_id from public.outstanding_settlements where idempotency_key=trim(p_idempotency_key);
  if v_id is not null then return v_id; end if;
  begin
    insert into public.outstanding_settlements(shop_id,settled_amount,settled_by,notes,settled_at,idempotency_key)
    values(p_shop_id,p_amount,coalesce((select auth.uid())::text,'admin'),nullif(trim(p_note),''),now(),trim(p_idempotency_key))
    returning id into v_id;
  exception when unique_violation then
    select id into v_id from public.outstanding_settlements where idempotency_key=trim(p_idempotency_key);
  end;
  if v_id is null then raise exception 'Settlement amount must be greater than zero'; end if;
  return v_id;
end; $$;

grant execute on function private.admin_settle_outstanding_idempotent(uuid,numeric,text,text) to authenticated;

create or replace function public.settle_outstanding_idempotent(
  p_shop_id uuid,p_amount numeric,p_note text,p_idempotency_key text)
returns uuid language plpgsql security invoker set search_path=''
as $$ begin return private.admin_settle_outstanding_idempotent(p_shop_id,p_amount,p_note,p_idempotency_key); end; $$;

revoke all on function public.settle_outstanding(uuid,numeric,text) from public;
grant execute on function public.settle_outstanding(uuid,numeric,text) to authenticated;
revoke all on function public.settle_outstanding_idempotent(uuid,numeric,text,text) from public;
grant execute on function public.settle_outstanding_idempotent(uuid,numeric,text,text) to authenticated;

