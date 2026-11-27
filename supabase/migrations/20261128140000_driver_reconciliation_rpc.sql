-- Online session summaries are derived on the server; offline UI remains a
-- provisional local projection until the outbox has been acknowledged.
create or replace function private.driver_session_reconciliation(p_session_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_session public.route_sessions%rowtype; v_result jsonb;
begin
  select * into v_session from public.route_sessions where id=p_session_id for share;
  if not found then raise exception 'Route session not found'; end if;
  if v_session.driver_id is distinct from (select auth.uid())
     and not coalesce((select private.is_admin()),false) then
    raise exception 'Session access denied';
  end if;
  with a as (
    select
      coalesce((select sum(s.total_amount) from public.sales s where s.session_id=p_session_id and s.voided_at is null),0) total_sales,
      coalesce((select sum(s.quantity) from public.sales s where s.session_id=p_session_id and s.voided_at is null),0) units_sold,
      coalesce((select sum(p.amount) from public.payments p where p.session_id=p_session_id and p.voided_at is null),0) total_collected,
      coalesce((select sum(e.amount) from public.expenses e where e.session_id=p_session_id and e.voided_at is null),0) total_expenses,
      coalesce((select sum(r.total_loss) from public.returns r where r.session_id=p_session_id and r.voided_at is null),0) total_returns,
      coalesce((select sum(r.quantity) from public.returns r where r.session_id=p_session_id and r.voided_at is null),0) units_returned,
      coalesce((select sum(t.quantity_loaded) from public.truck_loads t where t.session_id=p_session_id),0) units_loaded
  )
  select jsonb_build_object('session_id',p_session_id,'session_date',v_session.session_date,'status',v_session.status,
    'total_sales',a.total_sales,'total_collected',a.total_collected,'total_expenses',a.total_expenses,
    'total_returns',a.total_returns,'units_loaded',a.units_loaded,'units_sold',a.units_sold,
    'units_returned',a.units_returned,'units_remaining',greatest(0,a.units_loaded-a.units_sold-a.units_returned),
    'expected_cash',a.total_collected-a.total_expenses) into v_result from a;
  return v_result;
end; $$;

grant execute on function private.driver_session_reconciliation(uuid) to authenticated;
create or replace function public.driver_session_reconciliation(p_session_id uuid)
returns jsonb language sql security invoker set search_path=''
as $$ select private.driver_session_reconciliation(p_session_id); $$;
revoke all on function public.driver_session_reconciliation(uuid) from public;
grant execute on function public.driver_session_reconciliation(uuid) to authenticated;

