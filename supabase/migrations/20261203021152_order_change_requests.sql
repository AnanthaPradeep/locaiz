create table public.journey_order_change_requests (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.journey_orders(id),
  request_key uuid not null,
  requested_by uuid not null references auth.users(id),
  change_type text not null check (change_type in ('specification','quantity','ready_date','combined')),
  proposed_specification text not null check (char_length(proposed_specification)<=3000),
  affected_quantity integer not null check (affected_quantity between 1 and 1000000),
  target_quantity integer check (target_quantity between 1 and 1000000),
  preferred_ready_date date,
  reason text not null check (char_length(reason) between 3 and 1000),
  notes text not null default '' check (char_length(notes)<=1000),
  status text not null default 'requested' check (status in ('requested','clarification_requested','proposal_received','accepted','declined')),
  original jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  unique(order_id,request_key),
  unique(order_id,id)
);
create unique index journey_one_open_order_change on public.journey_order_change_requests(order_id)
  where status in ('requested','clarification_requested','proposal_received');

create table public.journey_order_change_proposals (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.journey_order_change_requests(id),
  request_key uuid not null,
  revision integer not null check (revision>0),
  proposed_by uuid not null references auth.users(id),
  affected_quantity integer not null check (affected_quantity between 1 and 1000000),
  target_quantity integer check (target_quantity between 1 and 1000000),
  specification text not null check (char_length(specification)<=3000),
  ready_date date not null,
  cost_delta_minor bigint not null check (cost_delta_minor between -999999999999 and 999999999999),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  charges text not null check (charges in ('included','pending')),
  impact_notes text not null check (char_length(impact_notes) between 3 and 1000),
  production_revision integer not null,
  completed_quantity integer not null,
  order_version integer not null,
  order_status text not null,
  created_at timestamptz not null default clock_timestamp(),
  unique(request_id,revision),
  unique(request_id,request_key),
  unique(request_id,id)
);

create table public.journey_order_amendments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.journey_orders(id),
  request_id uuid not null unique,
  proposal_id uuid not null,
  version integer not null check (version>0),
  accept_key uuid not null,
  accepted_by uuid not null references auth.users(id),
  completed_at_acceptance integer not null,
  effective_quantity integer not null check (effective_quantity between 1 and 1000000),
  first_unit integer not null,
  last_unit integer not null,
  specification text not null,
  ready_date date not null,
  cost_delta_minor bigint not null,
  currency text not null,
  accepted_at timestamptz not null default clock_timestamp(),
  foreign key (order_id,request_id) references public.journey_order_change_requests(order_id,id),
  foreign key (request_id,proposal_id) references public.journey_order_change_proposals(request_id,id),
  unique(order_id,version),
  unique(order_id,accept_key),
  check (first_unit=completed_at_acceptance+1 and last_unit between completed_at_acceptance and effective_quantity)
);

alter table public.journey_order_change_requests enable row level security;
alter table public.journey_order_change_proposals enable row level security;
alter table public.journey_order_amendments enable row level security;
revoke all on public.journey_order_change_requests,public.journey_order_change_proposals,public.journey_order_amendments from public,anon,authenticated;
grant select on public.journey_order_change_requests,public.journey_order_change_proposals,public.journey_order_amendments to authenticated;
create policy order_change_participant on public.journey_order_change_requests for select to authenticated
  using (exists(select 1 from public.journey_orders o where o.id=order_id));
create policy order_proposal_participant on public.journey_order_change_proposals for select to authenticated
  using (exists(select 1 from public.journey_order_change_requests r where r.id=request_id));
create policy order_amendment_participant on public.journey_order_amendments for select to authenticated
  using (exists(select 1 from public.journey_orders o where o.id=order_id));

create function sourcing_private.effective_order_quantity(order_row public.journey_orders) returns integer
language sql stable set search_path='' as $$
  select coalesce((select a.effective_quantity from public.journey_order_amendments a
    where a.order_id=order_row.id order by a.version desc limit 1),(order_row.terms #>> '{requirement,quantity}')::integer);
$$;
revoke all on function sourcing_private.effective_order_quantity(public.journey_orders) from public,anon,authenticated;

create function sourcing_private.journey_order_change(command text,payload jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  thread_key uuid:=(payload->>'thread')::uuid;
  retry uuid:=(payload->>'requestKey')::uuid;
  actor_side text;
  recipient text;
  o public.journey_orders;
  progress public.journey_production_updates;
  r public.journey_order_change_requests;
  p public.journey_order_change_proposals;
  a public.journey_order_amendments;
  result uuid;
  completed integer;
  total integer;
  order_version_value integer;
  affected integer:=(payload->>'affected')::integer;
  target integer:=(payload->>'target')::integer;
  spec text:=btrim(coalesce(payload->>'specification',''));
  ready date:=nullif(payload->>'readyDate','')::date;
  reason text:=btrim(coalesce(payload->>'reason',''));
  notes text:=btrim(coalesce(payload->>'notes',''));
  kind text:=payload->>'type';
  delta bigint:=(payload->>'delta')::bigint;
  charges_scope text:=payload->>'charges';
  agreed_currency text;
begin
  actor_side:=sourcing_private.journey_side(thread_key);
  if actor is null or actor_side is null or retry is null or command is null
    or not ((actor_side='buyer' and command in ('request','accept','decline','clarify'))
      or (actor_side='seller' and command in ('propose','decline','clarify')))
  then raise exception 'Order participant permission required' using errcode='42501'; end if;
  recipient:=case when actor_side='buyer' then 'seller' else 'buyer' end;
  -- Match production, delivery, replacement and legacy fulfilment's lock order.
  perform 1 from public.journey_threads where id=thread_key for update;
  select * into o from public.journey_orders where thread_id=thread_key for update;
  if not found then raise exception 'An order is required'; end if;
  if actor_side='buyer' and o.buyer_id is distinct from actor
  then raise exception 'Order owner permission required' using errcode='42501'; end if;
  agreed_currency:=o.terms #>> '{quote,currency}';

  if command='request' then
    select * into r from public.journey_order_change_requests where order_id=o.id and request_key=retry;
    if found then
      if (r.change_type,r.affected_quantity,r.target_quantity,r.proposed_specification,r.preferred_ready_date,r.reason,r.notes)
        is distinct from (kind,affected,target,spec,ready,reason,notes) then raise exception 'Request key already used with different terms'; end if;
      return r.id;
    end if;
  else
    select * into r from public.journey_order_change_requests where order_id=o.id and id=(payload->>'request')::uuid;
    if not found then raise exception 'Change request unavailable'; end if;
    if command='accept' and r.status='accepted' then
      select * into a from public.journey_order_amendments where request_id=r.id;
      if a.proposal_id=(payload->>'proposal')::uuid and a.accepted_by=actor
        and exists(select 1 from public.journey_order_change_proposals q where q.id=a.proposal_id and q.revision=(payload->>'revision')::integer)
      then return a.id; end if;
      raise exception 'A different proposal was already accepted';
    end if;
    if command='propose' then
      select * into p from public.journey_order_change_proposals where request_id=r.id and request_key=retry;
      if found then
        if (p.affected_quantity,p.target_quantity,p.specification,p.ready_date,p.cost_delta_minor,p.charges,p.impact_notes)
          is distinct from (affected,target,spec,ready,delta,charges_scope,notes) then raise exception 'Proposal key already used with different terms'; end if;
        return p.id;
      end if;
    end if;
    if command='decline' and r.status='declined' then return r.id; end if;
    if r.status not in ('requested','clarification_requested','proposal_received') then raise exception 'This request is closed'; end if;
  end if;

  select * into progress from public.journey_production_updates where order_id=o.id order by revision desc limit 1;
  select * into a from public.journey_order_amendments where order_id=o.id order by version desc limit 1;
  order_version_value:=coalesce(a.version,0);
  completed:=coalesce(progress.completed_quantity,0);
  total:=sourcing_private.effective_order_quantity(o);
  if o.status not in ('confirmed','preparing') or total is null or completed>=total
    or coalesce(progress.stage,'making')<>'making'
    or exists(select 1 from public.journey_order_handoffs h where h.order_id=o.id)
  then raise exception 'This order is closed to changes after completion, packing, or delivery handoff'; end if;

  if command in ('request','propose') then
    if affected is null or affected not between 1 and total-completed
    then raise exception 'Affected quantity must fit the unfinished order quantity'; end if;
    if target is not null and (target not between greatest(completed,1) and 1000000 or target=total or affected<>total-completed or spec='')
    then raise exception 'A total quantity change must cover all unfinished units, include their specification, and preserve all completed units'; end if;
    if ready is not null and (not isfinite(ready) or ready not between current_date and date '9999-12-31')
    then raise exception 'Enter a valid current or future ready date'; end if;
  end if;

  case command
    when 'request' then
      if kind is null or kind not in ('specification','quantity','ready_date','combined')
        or (kind='quantity' and target is null) or (kind not in ('quantity','combined') and target is not null)
        or (kind='specification' and spec='') or (kind='ready_date' and ready is null)
        or (kind='combined' and spec='' and target is null and ready is null)
      then raise exception 'Enter details for the selected change type'; end if;
      if exists(select 1 from public.journey_order_change_requests where order_id=o.id and status in ('requested','clarification_requested','proposal_received'))
      then raise exception 'This order already has an open change request'; end if;
      insert into public.journey_order_change_requests(order_id,request_key,requested_by,change_type,proposed_specification,
        affected_quantity,target_quantity,preferred_ready_date,reason,notes,original)
      values(o.id,retry,actor,kind,spec,affected,target,ready,reason,notes,
        jsonb_build_object('effectiveQuantity',total,'completedQuantity',completed,'productionRevision',coalesce(progress.revision,0),
          'orderVersion',order_version_value,'readyDate',coalesce(progress.ready_date,o.original_ready_date)))
      returning id into result;
      perform sourcing_private.journey_emit(thread_key,actor,recipient,'order-change:'||result,'Order change requested');
    when 'propose' then
      if (payload->>'expectedProduction')::integer is distinct from coalesce(progress.revision,0)
        or (payload->>'expectedOrderVersion')::integer is distinct from order_version_value
        or payload->>'expectedOrderStatus' is distinct from o.status
      then raise exception 'Production or order status changed. Review the latest progress before proposing.'; end if;
      if ready is null or delta is null or charges_scope is null
        or (r.target_quantity is null and target is not null)
        or (r.change_type='specification' and spec='')
      then raise exception 'Enter the affected terms, ready date, cost and charge treatment'; end if;
      if affected > r.affected_quantity then raise exception 'The proposal exceeds the buyer-requested quantity'; end if;
      if (coalesce((o.terms->>'totalMinor')::numeric,0) + (select coalesce(sum(x.cost_delta_minor),0) from public.journey_order_amendments x where x.order_id=o.id) + delta) < 0
      then raise exception 'Agreed order amount cannot be negative'; end if;
      insert into public.journey_order_change_proposals(request_id,request_key,revision,proposed_by,affected_quantity,target_quantity,
        specification,ready_date,cost_delta_minor,currency,charges,impact_notes,production_revision,completed_quantity,order_version,order_status)
      values(r.id,retry,(select coalesce(max(q.revision),0)+1 from public.journey_order_change_proposals q where q.request_id=r.id),
        actor,affected,target,spec,ready,delta,agreed_currency,charges_scope,notes,coalesce(progress.revision,0),completed,order_version_value,o.status)
      returning id into result;
      update public.journey_order_change_requests set status='proposal_received',updated_at=clock_timestamp() where id=r.id;
      perform sourcing_private.journey_emit(thread_key,actor,recipient,'order-proposal:'||result,'Order change proposal received');
    when 'clarify' then
      if char_length(reason) not between 3 and 1000 then raise exception 'Enter a clarification from 3 to 1,000 characters'; end if;
      if exists(select 1 from public.journey_messages m where m.thread_id=thread_key and m.author=actor and m.client_key=retry) then return r.id; end if;
      perform sourcing_private.journey_action('message',jsonb_build_object('id',thread_key,'requestKey',retry,
        'body','Order change '||r.id||' clarification: '||reason));
      update public.journey_order_change_requests set status='clarification_requested',updated_at=clock_timestamp() where id=r.id;
      perform sourcing_private.journey_emit(thread_key,actor,recipient,'order-change-clarification:'||retry,'Order change clarification requested');
      result:=r.id;
    when 'decline' then
      select * into p from public.journey_order_change_proposals q where q.request_id=r.id order by q.revision desc limit 1;
      if actor_side='buyer' and (r.status<>'proposal_received' or p.id is distinct from (payload->>'proposal')::uuid)
      then raise exception 'Review the current proposal before declining'; end if;
      if char_length(reason) not between 3 and 1000 then raise exception 'Enter a decline reason from 3 to 1,000 characters'; end if;
      perform sourcing_private.journey_action('message',jsonb_build_object('id',thread_key,'requestKey',retry,
        'body','Order change '||r.id||' declined: '||reason));
      update public.journey_order_change_requests set status='declined',updated_at=clock_timestamp() where id=r.id;
      perform sourcing_private.journey_emit(thread_key,actor,recipient,'order-change-declined:'||r.id,'Order change declined');
      result:=r.id;
    when 'accept' then
      select * into p from public.journey_order_change_proposals q where q.request_id=r.id order by q.revision desc limit 1;
      if r.status<>'proposal_received' or p.id is distinct from (payload->>'proposal')::uuid or p.revision is distinct from (payload->>'revision')::integer
      then raise exception 'Review the current maker proposal before accepting'; end if;
      if p.production_revision<>coalesce(progress.revision,0) or p.completed_quantity<>completed or p.order_version<>order_version_value
        or p.order_status<>o.status or p.affected_quantity>total-completed
      then raise exception 'Production or order status changed. Ask the maker for a revised proposal.'; end if;
      if p.ready_date < current_date then raise exception 'The proposed ready date has passed. Ask for a revised proposal.'; end if;
      insert into public.journey_order_amendments(order_id,request_id,proposal_id,version,accept_key,accepted_by,completed_at_acceptance,
        effective_quantity,first_unit,last_unit,specification,ready_date,cost_delta_minor,currency)
      values(o.id,r.id,p.id,order_version_value+1,retry,actor,completed,coalesce(p.target_quantity,total),
        completed+1,coalesce(p.target_quantity,completed+p.affected_quantity),p.specification,p.ready_date,p.cost_delta_minor,p.currency)
      returning id into result;
      update public.journey_order_change_requests set status='accepted',updated_at=clock_timestamp() where id=r.id;
      perform sourcing_private.journey_emit(thread_key,actor,recipient,'order-change-accepted:'||result,'Order change proposal accepted');
      perform sourcing_private.journey_emit(thread_key,actor,'buyer','order-amendment:'||result,'Order amendment applied');
  end case;
  update public.journey_threads set updated_at=clock_timestamp() where id=thread_key;
  return result;
end $$;
create function public.journey_order_change(command text,payload jsonb) returns uuid
language sql security invoker set search_path='' as $$
  select sourcing_private.journey_order_change(command,payload);
$$;
revoke all on function public.journey_order_change(text,jsonb),sourcing_private.journey_order_change(text,jsonb) from public,anon,authenticated;
grant execute on function public.journey_order_change(text,jsonb),sourcing_private.journey_order_change(text,jsonb) to authenticated;

create function sourcing_private.require_packed_amendment() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.status in ('ready','dispatched') and old.status is distinct from new.status
    and exists(select 1 from public.journey_order_amendments a where a.order_id=new.id)
    and not exists(select 1 from public.journey_production_updates p where p.order_id=new.id and p.stage='packed'
      and p.completed_quantity=sourcing_private.effective_order_quantity(new))
  then raise exception 'Pack the whole amended order before delivery handoff'; end if;
  return new;
end $$;
revoke all on function sourcing_private.require_packed_amendment() from public,anon,authenticated;
create trigger require_packed_amendment before update of status on public.journey_orders
  for each row execute function sourcing_private.require_packed_amendment();

-- Keep the existing production and handoff actions and their privileges.
create or replace function sourcing_private.journey_record_production(payload jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  thread_key uuid := (payload->>'thread')::uuid;
  retry_key uuid := (payload->>'requestKey')::uuid;
  stage_name text := payload->>'stage';
  quantity integer := (payload->>'completed')::integer;
  ready_on date := (payload->>'readyDate')::date;
  reason text := trim(coalesce(payload->>'dateReason', ''));
  progress_note text := trim(coalesce(payload->>'note', ''));
  order_row public.journey_orders;
  previous public.journey_production_updates;
  expected integer := (payload->>'expectedRevision')::integer;
  agreed_quantity integer;
  previous_ready date;
  update_id uuid;
begin
  if actor is null or sourcing_private.journey_side(thread_key) is distinct from 'seller' then
    raise exception 'Only the order maker can record production progress' using errcode = '42501';
  end if;
  -- Serialize progress and fulfilment in the same order as the journey action.
  perform 1 from public.journey_threads where id = thread_key for update;
  select * into order_row from public.journey_orders where thread_id = thread_key for update;
  if order_row.id is null then raise exception 'Bulk order required'; end if;

  select id into update_id from public.journey_production_updates
    where order_id = order_row.id and request_key = retry_key;
  if found then return update_id; end if;
  if order_row.status not in ('confirmed', 'preparing') then
    raise exception 'Production updates are closed for this order';
  end if;

  select * into previous from public.journey_production_updates
    where order_id = order_row.id order by revision desc limit 1;
  if expected is distinct from coalesce(previous.revision, 0) then
    raise exception 'Production changed. Reopen the form and review the latest update.';
  end if;

  if coalesce((payload->>'expectedOrderVersion')::integer,0) is distinct from
    coalesce((select max(a.version) from public.journey_order_amendments a where a.order_id=order_row.id),0)
  then raise exception 'Order terms changed. Review the latest specification allocations before recording progress.'; end if;

  agreed_quantity := sourcing_private.effective_order_quantity(order_row);
  if agreed_quantity is null or quantity is null or quantity < coalesce(previous.completed_quantity, 0)
    or quantity > agreed_quantity then
    raise exception 'Completed quantity cannot decrease or exceed the agreed order quantity';
  end if;
  if stage_name is null or not (
    (previous.stage is null and stage_name = 'making')
    or (previous.stage = 'making' and stage_name in ('making', 'quality_check'))
    or (previous.stage = 'quality_check' and stage_name in ('quality_check', 'packed'))
    or (previous.stage = 'packed' and stage_name = 'packed')
  ) then
    raise exception 'Production must progress from making to quality check to packed';
  end if;
  if stage_name <> 'making' and quantity <> agreed_quantity then
    raise exception 'Complete the full order quantity before quality check or packing';
  end if;

  previous_ready := coalesce(previous.ready_date, order_row.original_ready_date);
  if ready_on is null or not isfinite(ready_on) or ready_on not between date '1900-01-01' and date '9999-12-31' then
    raise exception 'Enter a valid estimated ready date';
  end if;
  if previous_ready is not null and ready_on <> previous_ready and reason = '' then
    raise exception 'Add a reason for changing the ready date';
  end if;

  insert into public.journey_production_updates (
    order_id, revision, request_key, stage, completed_quantity, ready_date, previous_ready_date, date_reason, note
  ) values (
    order_row.id, coalesce(previous.revision, 0) + 1, retry_key, stage_name, quantity, ready_on, previous_ready,
    case when ready_on <> previous_ready then reason else '' end, progress_note
  ) returning id into update_id;

  if order_row.status = 'confirmed' then
    perform sourcing_private.journey_action('fulfil', jsonb_build_object('id', thread_key, 'state', 'preparing'));
  end if;
  update public.journey_threads set updated_at = clock_timestamp() where id = thread_key;
  perform sourcing_private.journey_emit(thread_key, actor, 'buyer', 'production:' || update_id,
    case when ready_on > previous_ready then 'Production delayed'
         when ready_on < previous_ready then 'Production ready date revised'
         else 'Production progress updated' end);
  return update_id;
end;
$$;

create or replace function sourcing_private.journey_order_delivery(command text, payload jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  thread_key uuid := (payload->>'thread')::uuid;
  retry_key uuid := (payload->>'requestKey')::uuid;
  actor_side text := sourcing_private.journey_side(thread_key);
  order_row public.journey_orders;
  handoff public.journey_order_handoffs;
  delivery_method text;
  quantity integer;
  received integer;
begin
  if actor is null or actor_side is null
    or command is null or not ((command = 'handoff' and actor_side = 'seller') or (command = 'receipt' and actor_side = 'buyer'))
  then
    raise exception 'Delivery action unavailable to this participant' using errcode = '42501';
  end if;
  if retry_key is null then raise exception 'Delivery request key required'; end if;

  perform 1 from public.journey_threads where id = thread_key for update;
  select * into order_row from public.journey_orders where thread_id = thread_key for update;
  if order_row.id is null then raise exception 'Bulk order required'; end if;
  select * into handoff from public.journey_order_handoffs where order_id = order_row.id;
  delivery_method := order_row.terms #>> '{quote,method}';
  quantity := sourcing_private.effective_order_quantity(order_row);

  if command = 'handoff' then
    if handoff.request_key = retry_key then return order_row.id; end if;
    if handoff.order_id is not null or order_row.status <> 'preparing'
      or quantity is null or delivery_method is null or delivery_method not in ('shipping', 'pickup')
    then raise exception 'Order is unavailable for a delivery handoff'; end if;

    insert into public.journey_order_handoffs (
      order_id, request_key, method, ordered_quantity, carrier, tracking_number, estimated_delivery,
      pickup_location, pickup_start, pickup_end, instructions
    ) values (
      order_row.id, retry_key, delivery_method, quantity,
      case when delivery_method = 'shipping' then nullif(trim(payload->>'carrier'), '') end,
      case when delivery_method = 'shipping' then nullif(trim(payload->>'tracking'), '') end,
      case when delivery_method = 'shipping' then (payload->>'estimatedDelivery')::date end,
      case when delivery_method = 'pickup' then nullif(trim(payload->>'location'), '') end,
      case when delivery_method = 'pickup' then (payload->>'pickupStart')::timestamptz end,
      case when delivery_method = 'pickup' then (payload->>'pickupEnd')::timestamptz end,
      case when delivery_method = 'pickup' then trim(coalesce(payload->>'instructions', '')) else '' end
    );
    perform sourcing_private.journey_action('fulfil', jsonb_build_object(
      'id', thread_key, 'state', case when delivery_method = 'shipping' then 'dispatched' else 'ready' end
    ));
  else
    if handoff.receipt_key = retry_key then return order_row.id; end if;
    if handoff.order_id is null or handoff.received_at is not null or order_row.status not in ('dispatched', 'ready') then
      raise exception 'Order is unavailable for receipt confirmation';
    end if;
    received := (payload->>'quantity')::integer;
    if received is null or received < 0 or received > handoff.ordered_quantity then
      raise exception 'Received quantity must be between zero and the agreed quantity';
    end if;
    update public.journey_order_handoffs
      set received_quantity = received, received_at = clock_timestamp(), receipt_key = retry_key,
          receipt_note = trim(coalesce(payload->>'note', ''))
      where order_id = order_row.id;
    update public.journey_orders set
      status = case when received = handoff.ordered_quantity then 'completed' else 'disputed' end,
      updated_at = clock_timestamp()
      where id = order_row.id;
    update public.journey_threads set updated_at = clock_timestamp() where id = thread_key;
    perform sourcing_private.journey_emit(thread_key, actor, 'seller', 'delivery-receipt:' || order_row.id,
      case when received = handoff.ordered_quantity then 'Receipt confirmed' else 'Order shortage reported' end);
  end if;
  return order_row.id;
end;
$$;
