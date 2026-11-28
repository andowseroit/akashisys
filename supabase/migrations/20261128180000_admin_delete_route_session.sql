create table if not exists public.route_session_deletion_audit (
  id uuid primary key default gen_random_uuid(),
  deleted_session_id uuid not null,
  deleted_by uuid not null,
  deleted_at timestamptz not null default now(),
  session_snapshot jsonb not null,
  records_snapshot jsonb not null
);

alter table public.route_session_deletion_audit enable row level security;
revoke all on public.route_session_deletion_audit from anon, authenticated;

create or replace function public.guard_truck_load_mutation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  session_status text;
begin
  if tg_op = 'DELETE'
     and current_user = 'postgres'
     and current_setting('akashisys.admin_delete_route_session', true) = 'on' then
    return old;
  end if;

  select rs.status into session_status
  from public.route_sessions rs
  where rs.id = coalesce(new.session_id, old.session_id)
  for share;

  if not found then
    raise exception 'Route session does not exist' using errcode = 'P0001';
  end if;

  if tg_op = 'DELETE' then
    if session_status <> 'pending' then
      raise exception 'Truck loads cannot be deleted after the route starts' using errcode = 'P0001';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if session_status <> 'pending' then
      raise exception 'Truck loads can only be added before the route starts' using errcode = 'P0001';
    end if;
    return new;
  end if;

  if old.session_id is distinct from new.session_id
     or old.product_id is distinct from new.product_id then
    raise exception 'Loaded stock identity cannot be changed' using errcode = 'P0001';
  end if;

  if old.quantity_loaded is distinct from new.quantity_loaded then
    if current_user <> 'postgres'
       or current_setting('akashisys.admin_correct_truck_load_v2', true) <> 'on' then
      raise exception 'Loaded stock quantity can only be changed through the admin correction RPC' using errcode = 'P0001';
    end if;
  end if;

  if session_status = 'completed' then
    if old.quantity_returned is distinct from new.quantity_returned
       or old.quantity_loaded is distinct from new.quantity_loaded then
      raise exception 'Completed route stock is immutable' using errcode = 'P0001';
    end if;
  elsif session_status not in ('pending', 'active', 'paused') then
    raise exception 'Invalid route session status' using errcode = 'P0001';
  end if;

  return new;
end;
$$;

create or replace function private.admin_delete_route_session(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session public.route_sessions%rowtype;
  v_user uuid := auth.uid();
  v_records jsonb;
  v_deleted jsonb;
begin
  if v_user is null then
    raise exception 'Authenticated user required' using errcode = 'P0001';
  end if;
  if not coalesce((select private.is_admin()), false) then
    raise exception 'Admin access required' using errcode = 'P0001';
  end if;
  if p_session_id is null then
    raise exception 'Route session is required' using errcode = 'P0001';
  end if;

  select * into v_session
  from public.route_sessions
  where id = p_session_id
  for update;
  if not found then
    raise exception 'Route session not found' using errcode = 'P0001';
  end if;
  if v_session.status in ('active', 'paused') then
    raise exception 'End the active or paused route before deleting its session' using errcode = 'P0001';
  end if;

  select jsonb_build_object(
    'sales', coalesce((select jsonb_agg(to_jsonb(x)) from public.sales x where x.session_id = p_session_id), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(to_jsonb(x)) from public.payments x where x.session_id = p_session_id), '[]'::jsonb),
    'returns', coalesce((select jsonb_agg(to_jsonb(x)) from public.returns x where x.session_id = p_session_id), '[]'::jsonb),
    'expenses', coalesce((select jsonb_agg(to_jsonb(x)) from public.expenses x where x.session_id = p_session_id), '[]'::jsonb),
    'truck_loads', coalesce((select jsonb_agg(to_jsonb(x)) from public.truck_loads x where x.session_id = p_session_id), '[]'::jsonb),
    'stock_reconciliation', coalesce((select jsonb_agg(to_jsonb(x)) from public.session_stock_reconciliation x where x.session_id = p_session_id), '[]'::jsonb)
  ) into v_records;

  insert into public.route_session_deletion_audit (
    deleted_session_id, deleted_by, session_snapshot, records_snapshot
  ) values (p_session_id, v_user, to_jsonb(v_session), v_records);

  perform set_config('akashisys.admin_delete_route_session', 'on', true);
  delete from public.sales where session_id = p_session_id;
  delete from public.payments where session_id = p_session_id;
  delete from public.returns where session_id = p_session_id;
  delete from public.expenses where session_id = p_session_id;
  delete from public.session_stock_reconciliation where session_id = p_session_id;
  delete from public.truck_loads where session_id = p_session_id;
  delete from public.route_sessions where id = p_session_id;

  v_deleted := jsonb_build_object(
    'sales', jsonb_array_length(v_records->'sales'),
    'payments', jsonb_array_length(v_records->'payments'),
    'returns', jsonb_array_length(v_records->'returns'),
    'expenses', jsonb_array_length(v_records->'expenses'),
    'truck_loads', jsonb_array_length(v_records->'truck_loads'),
    'stock_reconciliation', jsonb_array_length(v_records->'stock_reconciliation')
  );
  return jsonb_build_object('deleted_session_id', p_session_id, 'deleted_records', v_deleted);
end;
$$;

create or replace function public.admin_delete_route_session(p_session_id uuid)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select private.admin_delete_route_session(p_session_id);
$$;

revoke all on function private.admin_delete_route_session(uuid) from public;
revoke all on function public.admin_delete_route_session(uuid) from public;
grant execute on function public.admin_delete_route_session(uuid) to authenticated;

notify pgrst, 'reload schema';

