create table public.journey_delivery_batches (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.journey_orders(id),
  batch_number integer not null,
  first_unit integer not null check (first_unit > 0),
  last_unit integer not null check (last_unit >= first_unit),
  order_version integer not null,
  specification_version integer not null,
  schedule_version integer not null,
  specification text not null,
  ready_date date not null,
  note text not null,
  packed_at timestamptz not null default clock_timestamp(),
  unique (order_id, batch_number)
);

create table public.journey_batch_events (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.journey_delivery_batches(id),
  sequence integer not null,
  kind text not null check (kind in ('proposal','approve','decline','handoff','receipt','replacement','accept_replacement','replacement_receipt','unresolved')),
  reference_id uuid references public.journey_batch_events(id),
  actor uuid not null,
  details jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  unique (batch_id, sequence)
);

create table sourcing_private.batch_delivery_retries (
  order_id uuid not null references public.journey_orders(id),
  actor uuid not null,
  request_key uuid not null,
  command text not null,
  payload jsonb not null,
  result uuid not null,
  primary key (order_id, actor, request_key)
);

alter table public.journey_delivery_batches enable row level security;
alter table public.journey_batch_events enable row level security;
revoke all on public.journey_delivery_batches, public.journey_batch_events from public, anon, authenticated;
grant select on public.journey_delivery_batches, public.journey_batch_events to authenticated;
create policy batch_order_participants on public.journey_delivery_batches for select to authenticated
  using (exists (select 1 from public.journey_orders o where o.id = order_id));
create policy batch_event_participants on public.journey_batch_events for select to authenticated
  using (exists (select 1 from public.journey_delivery_batches b where b.id = batch_id));
create policy batch_activity_actor on public.journey_events for select to authenticated
  using (event_key like 'batch:%' and actor = (select auth.uid()) and sourcing_private.journey_side(thread_id) is not null);

create function sourcing_private.batch_received(order_key uuid) returns bigint
language sql stable set search_path = '' as $$
  select coalesce(sum((e.details->>'quantity')::integer), 0)
  from public.journey_batch_events e
  join public.journey_delivery_batches b on b.id = e.batch_id
  where b.order_id = order_key and e.kind in ('receipt', 'replacement_receipt')
$$;

create function sourcing_private.guard_batch_order() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name <> 'journey_orders' then
    if exists (select 1 from public.journey_delivery_batches where order_id = new.order_id) then
      raise exception 'This order already has packed delivery batches';
    end if;
  elsif old.status is distinct from new.status and exists (
    select 1 from public.journey_delivery_batches where order_id = new.id
  ) then
    if new.status = 'completed' then
      if sourcing_private.batch_received(new.id) is distinct from sourcing_private.effective_order_quantity(new)::bigint then
        raise exception 'Confirm receipt of the full order quantity before completing';
      end if;
    elsif new.status <> 'preparing' then
      raise exception 'Use the batch delivery workflow for this order';
    end if;
  end if;
  return new;
end;
$$;

create trigger guard_batch_order_status before update of status on public.journey_orders
  for each row execute function sourcing_private.guard_batch_order();
create trigger guard_batch_legacy_handoff before insert on public.journey_order_handoffs
  for each row execute function sourcing_private.guard_batch_order();
create trigger guard_batch_amendment before insert on public.journey_order_amendments
  for each row execute function sourcing_private.guard_batch_order();
create trigger guard_batch_change_request before insert on public.journey_order_change_requests
  for each row execute function sourcing_private.guard_batch_order();

create function sourcing_private.journey_batch_delivery(action text, payload jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  actor_id uuid := auth.uid();
  thread_key uuid := (payload->>'thread')::uuid;
  retry_key uuid := (payload->>'requestKey')::uuid;
  ref uuid := (payload->>'reference')::uuid;
  role_name text := sourcing_private.journey_side(thread_key);
  order_row public.journey_orders;
  batch public.journey_delivery_batches;
  prior sourcing_private.batch_delivery_retries;
  latest public.journey_batch_events;
  terms public.journey_batch_events;
  amendment public.journey_order_amendments;
  result_id uuid;
  quantity integer := (payload->>'quantity')::integer;
  first_unit integer := (payload->>'first')::integer;
  last_unit integer;
  total integer;
  version integer;
  completed integer;
  specification text;
  spec_version integer := 0;
  date_version integer := 0;
  method text;
  details jsonb;
  outstanding bigint;
begin
  if actor_id is null or role_name is null or retry_key is null then
    raise exception 'Order participant required' using errcode = '42501';
  end if;
  if action is null or action not in ('pack','proposal','approve','decline','handoff','receipt','replacement','accept_replacement','replacement_receipt','unresolved')
    or role_name is distinct from (case when action in ('pack','proposal','handoff','replacement') then 'seller' else 'buyer' end) then
    raise exception 'Action is unavailable for this participant' using errcode = '42501';
  end if;
  perform 1 from public.journey_threads where id = thread_key for update;
  select * into order_row from public.journey_orders where thread_id = thread_key for update;
  if order_row.id is null then raise exception 'Bulk order required'; end if;
  select * into prior from sourcing_private.batch_delivery_retries
    where order_id = order_row.id and actor = actor_id and request_key = retry_key;
  if found then
    if prior.command is distinct from action or prior.payload is distinct from payload then
      raise exception 'This request key was used with different details';
    end if;
    return prior.result;
  end if;
  method := order_row.terms #>> '{quote,method}';
  total := sourcing_private.effective_order_quantity(order_row);
  if order_row.status <> 'preparing' or total is null or method is null or method not in ('shipping','pickup')
    or exists (select 1 from public.journey_order_handoffs where order_id = order_row.id) then
    raise exception 'Batch delivery is unavailable for this order';
  end if;

  if action = 'pack' then
    if exists (select 1 from public.journey_order_change_requests r where r.order_id = order_row.id
      and r.status in ('requested','clarification_requested','proposal_received')) then
      raise exception 'Resolve the open order change before packing a batch';
    end if;
    select coalesce(max(a.version),0) into version from public.journey_order_amendments a where a.order_id = order_row.id;
    select coalesce(max(p.completed_quantity),0) into completed from public.journey_production_updates p where p.order_id = order_row.id;
    if (payload->>'version')::integer is distinct from version or (payload->>'completed')::integer is distinct from completed then
      raise exception 'Production or agreement changed. Review the latest allocation.';
    end if;
    if first_unit is null or first_unit not between 1 and total or quantity is null or quantity not between 1 and total - first_unit + 1
      or payload->>'readyDate' is null or not isfinite((payload->>'readyDate')::date)
      or length(coalesce(payload->>'note','')) > 1000 then
      raise exception 'Enter a valid range and ready date';
    end if;
    last_unit := first_unit + quantity - 1;
    if last_unit > completed or exists (
      select 1 from public.journey_delivery_batches b where b.order_id = order_row.id
        and int4range(b.first_unit,b.last_unit,'[]') && int4range(first_unit,last_unit,'[]')
    ) then raise exception 'Every unit must be completed and available to pack'; end if;
    specification := coalesce(order_row.terms #>> '{requirement,specifications}', '');
    -- Walk backwards until the whole range has a common schedule and specification.
    for amendment in select a.* from public.journey_order_amendments a
      where a.order_id = order_row.id and a.first_unit <= last_unit and a.last_unit >= first_unit
      order by a.version desc
    loop
      if date_version = 0 or (spec_version = 0 and amendment.specification <> '') then
        if amendment.first_unit > first_unit or amendment.last_unit < last_unit then
          raise exception 'Pack units from one effective allocation at a time';
        end if;
        if date_version = 0 then date_version := amendment.version; end if;
        if spec_version = 0 and amendment.specification <> '' then
          spec_version := amendment.version;
          specification := amendment.specification;
        end if;
      end if;
    end loop;
    insert into public.journey_delivery_batches (
      order_id,batch_number,first_unit,last_unit,order_version,specification_version,schedule_version,specification,ready_date,note
    ) values (
      order_row.id,(select count(*) + 1 from public.journey_delivery_batches where order_id = order_row.id),
      first_unit,last_unit,version,spec_version,date_version,specification,(payload->>'readyDate')::date,coalesce(payload->>'note','')
    ) returning id into result_id;
  else
    select * into batch from public.journey_delivery_batches where id = (payload->>'batch')::uuid and order_id = order_row.id;
    if batch.id is null then raise exception 'Batch not found for this order'; end if;
    select * into latest from public.journey_batch_events where batch_id = batch.id order by sequence desc limit 1;
    if ref is distinct from latest.id then raise exception 'Batch changed. Review the latest details.'; end if;
    select * into terms from public.journey_batch_events where id = latest.reference_id and batch_id = batch.id;
    details := '{}'::jsonb;
    quantity := (payload->>'quantity')::integer;
    outstanding := batch.last_unit - batch.first_unit + 1 - (
      select coalesce(sum((e.details->>'quantity')::integer),0) from public.journey_batch_events e
      where e.batch_id = batch.id and e.kind in ('receipt','replacement_receipt')
    );
    case action
      when 'proposal' then
        if latest.kind is not null and latest.kind not in ('proposal','decline','approve') then raise exception 'Batch already handed off'; end if;
        if not coalesce(isfinite((payload->>'date')::date),false) or trim(coalesce(payload->>'destination','')) = ''
          or length(payload->>'destination') > 500 or length(coalesce(payload->>'instructions','')) > 1000 then
          raise exception 'Enter a handoff date and destination or collection point';
        end if;
        if method = 'pickup' and (not coalesce(payload->>'pickupStart' ~ '(Z|[+-][0-9]{2}:[0-9]{2})$',false)
          or not coalesce(payload->>'pickupEnd' ~ '(Z|[+-][0-9]{2}:[0-9]{2})$',false)
          or not coalesce(isfinite((payload->>'pickupStart')::timestamptz)
            and isfinite((payload->>'pickupEnd')::timestamptz)
            and (payload->>'pickupStart')::timestamptz < (payload->>'pickupEnd')::timestamptz,false)) then
          raise exception 'Enter a valid pickup window with timezone';
        end if;
        details := jsonb_build_object('method',method,'quantity',outstanding,'date',payload->>'date',
          'destination',payload->>'destination','instructions',payload->>'instructions',
          'pickupStart',payload->>'pickupStart','pickupEnd',payload->>'pickupEnd');
      when 'approve', 'decline' then
        if latest.kind is distinct from 'proposal' then raise exception 'Review a pending handoff proposal'; end if;
      when 'handoff' then
        if latest.kind is distinct from 'approve' or terms.kind is distinct from 'proposal' then
          raise exception 'Buyer approval required before handoff';
        end if;
        if method = 'shipping' and (trim(coalesce(payload->>'carrier','')) = '' or trim(coalesce(payload->>'tracking','')) = ''
          or length(payload->>'carrier') > 120 or length(payload->>'tracking') > 120
          or not coalesce(isfinite((payload->>'estimatedDelivery')::date),false)) then
          raise exception 'Enter carrier, tracking number and estimated delivery';
        end if;
        details := terms.details || jsonb_build_object('carrier',payload->>'carrier','tracking',payload->>'tracking','estimatedDelivery',payload->>'estimatedDelivery');
      when 'receipt' then
        if latest.kind is distinct from 'handoff' or quantity is null or quantity not between 0 and outstanding then
          raise exception 'Record one receipt for the batch within its handed-off quantity';
        end if;
        details := jsonb_build_object('quantity',quantity);
      when 'replacement' then
        if latest.kind is null or latest.kind not in ('receipt','replacement_receipt','unresolved','replacement')
          or quantity is null or quantity not between 1 and outstanding or not coalesce(isfinite((payload->>'date')::date),false)
          or length(coalesce(payload->>'instructions','')) > 1000 then
          raise exception 'Replacement must fit the shortage for this batch';
        end if;
        details := jsonb_build_object('quantity',quantity,'date',payload->>'date','instructions',payload->>'instructions','method',method);
      when 'accept_replacement' then
        if latest.kind is distinct from 'replacement' then raise exception 'Review a pending replacement'; end if;
      when 'replacement_receipt' then
        if latest.kind is distinct from 'accept_replacement' or terms.kind is distinct from 'replacement'
          or quantity is null or quantity not between 0 and least(outstanding,(terms.details->>'quantity')::integer) then
          raise exception 'Record receipt against an accepted replacement';
        end if;
        details := jsonb_build_object('quantity',quantity);
      when 'unresolved' then
        if latest.kind is null or latest.kind not in ('receipt','replacement_receipt','replacement','accept_replacement') or outstanding <= 0 then
          raise exception 'No open batch shortage';
        end if;
    end case;
    insert into public.journey_batch_events(batch_id,sequence,kind,reference_id,actor,details)
      values(batch.id,coalesce(latest.sequence,0)+1,action,ref,actor_id,details) returning id into result_id;
    if action in ('receipt','replacement_receipt') and sourcing_private.batch_received(order_row.id) = total then
      update public.journey_orders set status = 'completed' where id = order_row.id;
      perform sourcing_private.journey_emit(thread_key,actor_id,'seller','batch:order-complete:' || order_row.id,'Batch order fully received');
    end if;
  end if;
  insert into sourcing_private.batch_delivery_retries values (order_row.id,actor_id,retry_key,action,payload,result_id);
  update public.journey_threads set updated_at = clock_timestamp() where id = thread_key;
  perform sourcing_private.journey_emit(thread_key,actor_id,case when role_name = 'seller' then 'buyer' else 'seller' end,
    'batch:' || result_id, case action
      when 'pack' then 'Batch packed' when 'proposal' then 'Batch handoff proposed'
      when 'approve' then 'Batch handoff approved' when 'decline' then 'Batch handoff declined'
      when 'handoff' then case method when 'shipping' then 'Batch dispatched' else 'Batch ready for pickup' end
      when 'receipt' then case when quantity < outstanding then 'Batch shortage reported' else 'Batch receipt recorded' end
      when 'replacement' then 'Batch replacement proposed' when 'accept_replacement' then 'Batch replacement accepted'
      when 'replacement_receipt' then 'Batch replacement receipt recorded' else 'Batch shortage remains open' end);
  return result_id;
end;
$$;

create function public.journey_batch_delivery(action text, payload jsonb) returns uuid
language sql security invoker set search_path = '' as $$
  select sourcing_private.journey_batch_delivery(action, payload)
$$;
revoke all on function sourcing_private.guard_batch_order(), sourcing_private.batch_received(uuid),
  sourcing_private.journey_batch_delivery(text,jsonb), public.journey_batch_delivery(text,jsonb) from public, anon, authenticated;
grant execute on function sourcing_private.journey_batch_delivery(text,jsonb), public.journey_batch_delivery(text,jsonb) to authenticated;
