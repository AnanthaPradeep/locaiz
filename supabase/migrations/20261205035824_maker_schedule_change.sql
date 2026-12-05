alter table public.journey_order_change_requests add column initiator_side text not null default 'buyer'
  check (initiator_side in ('buyer','seller'));
alter table public.journey_order_change_requests add constraint maker_request_ready_date_only check (
  initiator_side='buyer' or (change_type='ready_date' and proposed_specification='' and target_quantity is null and preferred_ready_date is not null)
);
alter table public.journey_order_change_proposals add column schedule jsonb;
alter table public.journey_order_change_proposals add constraint maker_proposal_ready_date_only check (
  schedule is null or (jsonb_typeof(schedule)='object' and specification='' and target_quantity is null
    and cost_delta_minor=0 and charges='included' and (schedule->>'last')::integer-(schedule->>'first')::integer+1=affected_quantity)
);
alter table public.journey_order_amendments add column schedule_only boolean not null default false;
alter table public.journey_order_amendments drop constraint journey_order_amendments_check;
alter table public.journey_order_amendments add constraint journey_order_amendment_range check (
  ((not schedule_only and first_unit=completed_at_acceptance+1 and last_unit between completed_at_acceptance and effective_quantity)
  or (schedule_only and first_unit>completed_at_acceptance and last_unit between first_unit and effective_quantity
    and specification='' and cost_delta_minor=0))
);

create function sourcing_private.maker_schedule_ranges(o public.journey_orders) returns jsonb
language sql stable set search_path='' as $$
with state as (
  select sourcing_private.effective_order_quantity(o) total, coalesce(p.completed_quantity,0) completed, p.stage,
    coalesce(o.original_ready_date,p.ready_date) baseline
  from (select 1) base left join lateral (
    select * from public.journey_production_updates where order_id=o.id order by revision desc limit 1
  ) p on true
), boundaries as (
  select cut,lead(cut) over(order by cut)-1 as stop
  from state s cross join lateral (
    select s.completed+1 cut union select s.total+1
    union select a.first_unit from public.journey_order_amendments a where a.order_id=o.id
    union select a.last_unit+1 from public.journey_order_amendments a where a.order_id=o.id
    union select a.effective_quantity+1 from public.journey_order_amendments a where a.order_id=o.id
  ) edges
  where cut between s.completed+1 and s.total+1
    and o.status in ('confirmed','preparing') and coalesce(s.stage,'making')='making'
    and not exists (select 1 from public.journey_order_handoffs where order_id=o.id)
), details as (
  select b.cut,b.stop,coalesce(date_amend.ready_date,s.baseline) as ready,
    coalesce(spec_amend.specification,o.terms #>> '{requirement,specifications}','') as specification,
    coalesce(date_amend.version,0) as schedule_version,coalesce(spec_amend.version,0) as spec_version
  from boundaries b cross join state s
  left join lateral (
    select max(a.version) as last_removed from public.journey_order_amendments a
    where a.order_id=o.id and a.effective_quantity<b.cut
  ) reset on true
  left join lateral (
    select a.ready_date,a.version from public.journey_order_amendments a
    where a.order_id=o.id and a.version>coalesce(reset.last_removed,0)
      and b.cut between a.first_unit and a.last_unit order by a.version desc limit 1
  ) date_amend on true
  left join lateral (
    select a.specification,a.version from public.journey_order_amendments a
    where a.order_id=o.id and a.version>coalesce(reset.last_removed,0)
      and a.specification<>'' and b.cut between a.first_unit and a.last_unit order by a.version desc limit 1
  ) spec_amend on true
  where b.stop is not null
), packed as (
  select coalesce(range_agg(int4range(first_unit,last_unit,'[]')),'{}'::int4multirange) units
  from public.journey_delivery_batches where order_id=o.id
), eligible as (
  select d.*,unnest(int4multirange(int4range(d.cut,d.stop,'[]'))-p.units) as units
  from details d cross join packed p where d.ready is not null
)
select coalesce(jsonb_agg(jsonb_build_object('first',lower(units),'last',upper(units)-1,'readyDate',ready,
  'specification',specification,'scheduleVersion',schedule_version,'specificationVersion',spec_version) order by lower(units)),'[]'::jsonb)
from eligible
$$;
revoke all on function sourcing_private.maker_schedule_ranges(public.journey_orders) from public,anon,authenticated;

create function sourcing_private.maker_schedule_options(thread_key uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare o public.journey_orders;
begin
  if sourcing_private.journey_side(thread_key) is distinct from 'seller'
    then raise exception 'Seller membership required' using errcode='42501'; end if;
  select * into o from public.journey_orders where thread_id=thread_key;
  return sourcing_private.maker_schedule_ranges(o);
end $$;
create function public.maker_schedule_options(thread_key uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
  select sourcing_private.maker_schedule_options(thread_key)
$$;
revoke all on function sourcing_private.maker_schedule_options(uuid),public.maker_schedule_options(uuid) from public,anon,authenticated;
grant execute on function sourcing_private.maker_schedule_options(uuid),public.maker_schedule_options(uuid) to authenticated;

create function sourcing_private.verify_schedule_amendment(n public.journey_order_amendments) returns void
language plpgsql security definer set search_path='' as $$
declare
  o public.journey_orders;
  r public.journey_order_change_requests;
  p public.journey_order_change_proposals;
  baseline jsonb;
begin
  select * into o from public.journey_orders where id=n.order_id;
  select * into r from public.journey_order_change_requests where id=n.request_id and order_id=o.id;
  select * into p from public.journey_order_change_proposals where request_id=r.id order by revision desc limit 1;
  select j into baseline from jsonb_array_elements(sourcing_private.maker_schedule_ranges(o)) j
    where (j->>'first')::integer<=n.first_unit and (j->>'last')::integer>=n.last_unit;
  if auth.uid() is null or n.accepted_by is distinct from auth.uid() or o.buyer_id is distinct from auth.uid()
    or r.initiator_side is distinct from 'seller' or r.status is distinct from 'proposal_received'
    or p.id is distinct from n.proposal_id or p.schedule is null or baseline is null
    or (p.schedule - 'first' - 'last') is distinct from (baseline - 'first' - 'last')
    or n.first_unit is distinct from (p.schedule->>'first')::integer or n.last_unit is distinct from (p.schedule->>'last')::integer
    or n.ready_date is distinct from p.ready_date or n.effective_quantity is distinct from sourcing_private.effective_order_quantity(o)
    or n.version is distinct from p.order_version+1 or n.completed_at_acceptance is distinct from p.completed_quantity
    or n.currency is distinct from p.currency or n.specification<>'' or n.cost_delta_minor<>0
  then raise exception 'The schedule amendment no longer matches eligible production'; end if;
end $$;
revoke all on function sourcing_private.verify_schedule_amendment(public.journey_order_amendments) from public,anon,authenticated;

create or replace function sourcing_private.guard_batch_order() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name='journey_order_change_requests' and to_jsonb(new)->>'initiator_side'='seller' then
    if to_jsonb(new)->>'change_type' is distinct from 'ready_date'
      or to_jsonb(new)->>'requested_by' is distinct from auth.uid()::text
      or sourcing_private.journey_side((select thread_id from public.journey_orders where id=new.order_id)) is distinct from 'seller'
    then raise exception 'Maker schedule-only request required' using errcode='42501'; end if;
  elsif tg_table_name='journey_order_amendments' and (to_jsonb(new)->>'schedule_only')::boolean then
    perform sourcing_private.verify_schedule_amendment(new);
  elsif tg_table_name <> 'journey_orders' then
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

-- Continue to use the same thread and order locks as packing and production updates.
create function sourcing_private.maker_schedule_change(command text,payload jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  thread_key uuid:=(payload->>'thread')::uuid;
  retry uuid:=(payload->>'requestKey')::uuid;
  actor_side text:=sourcing_private.journey_side(thread_key);
  o public.journey_orders;
  r public.journey_order_change_requests;
  p public.journey_order_change_proposals;
  a public.journey_order_amendments;
  progress public.journey_production_updates;
  baseline jsonb;
  proposed jsonb;
  result uuid;
  low integer:=(payload->>'first')::integer;
  high integer:=(payload->>'last')::integer;
  ready date:=nullif(payload->>'readyDate','')::date;
  reason text:=btrim(coalesce(payload->>'reason',''));
  notes text:=btrim(coalesce(payload->>'notes',''));
  completed integer;
  version_now integer;
  total integer;
  packed integer;
  event_name text;
begin
  if actor is null or retry is null or actor_side is null
    or not ((actor_side='seller' and command in ('propose_schedule','revise_schedule','decline','clarify'))
      or (actor_side='buyer' and command in ('accept','decline','clarify')))
    then raise exception 'Schedule change permission required' using errcode='42501'; end if;
  perform 1 from public.journey_threads where id=thread_key for update;
  select * into o from public.journey_orders where thread_id=thread_key for update;
  if not found then raise exception 'Order required'; end if;
  if command='propose_schedule' then
    select * into r from public.journey_order_change_requests where order_id=o.id and request_key=retry;
    if found then
      select * into p from public.journey_order_change_proposals where request_id=r.id and revision=1;
      if r.initiator_side<>'seller' or r.requested_by<>actor
        or (p.schedule->>'first',p.schedule->>'last',p.ready_date,r.reason,r.notes)
          is distinct from (low::text,high::text,ready,reason,notes)
        then raise exception 'Request key already used with different schedule terms'; end if;
      return r.id;
    end if;
  else
    select * into r from public.journey_order_change_requests where order_id=o.id and initiator_side='seller' and id=(payload->>'request')::uuid;
    if not found then raise exception 'Maker schedule request unavailable'; end if;
    if command='accept' and r.status='accepted' then
      select * into a from public.journey_order_amendments where request_id=r.id;
      if a.accept_key=retry and a.proposal_id=(payload->>'proposal')::uuid and a.accepted_by=actor
        and exists(select 1 from public.journey_order_change_proposals q where q.id=a.proposal_id and q.revision=(payload->>'revision')::integer)
      then return a.id; end if;
      raise exception 'A different schedule decision was already recorded';
    end if;
    if command='decline' and r.status='declined' then return r.id; end if;
    if command='revise_schedule' then
      select * into p from public.journey_order_change_proposals where request_id=r.id and request_key=retry;
      if found then
        if p.proposed_by<>actor or (p.schedule->>'first',p.schedule->>'last',p.ready_date,p.impact_notes)
          is distinct from (low::text,high::text,ready,reason||case when notes='' then '' else E'\n'||notes end)
          then raise exception 'Request key already used with different schedule terms'; end if;
        return p.id;
      end if;
    end if;
    if r.status not in ('proposal_received','clarification_requested') then raise exception 'This schedule request is closed'; end if;
    select * into p from public.journey_order_change_proposals where request_id=r.id order by revision desc limit 1;
  end if;
  if command in ('clarify','decline') then
    if p.id is distinct from (payload->>'proposal')::uuid then raise exception 'Review the current schedule proposal'; end if;
    if char_length(reason) not between 3 and 1000 then raise exception 'Enter a reason from 3 to 1,000 characters'; end if;
    if exists(select 1 from public.journey_messages where thread_id=thread_key and author=actor and client_key=retry) then return r.id; end if;
    perform sourcing_private.journey_action('message',jsonb_build_object('id',thread_key,'requestKey',retry,
      'body',case when command='decline' then 'Schedule proposal declined: ' else 'Schedule clarification: ' end||reason));
    update public.journey_order_change_requests set status=case when command='decline' then 'declined' else 'clarification_requested' end,
      updated_at=clock_timestamp() where id=r.id;
    perform sourcing_private.journey_emit(thread_key,actor,case when actor_side='seller' then 'buyer' else 'seller' end,
      'maker-schedule-response:'||retry,case when command='decline' then 'Schedule change declined' else 'Schedule clarification requested' end);
    return r.id;
  end if;
  select * into progress from public.journey_production_updates where order_id=o.id order by revision desc limit 1;
  completed:=coalesce(progress.completed_quantity,0);
  select coalesce(max(version),0) into version_now from public.journey_order_amendments where order_id=o.id;
  total:=sourcing_private.effective_order_quantity(o);
  if command='accept' then
    if r.status<>'proposal_received' or p.id is distinct from (payload->>'proposal')::uuid
      or p.revision is distinct from (payload->>'revision')::integer then raise exception 'Review the current schedule proposal'; end if;
    if p.production_revision<>coalesce(progress.revision,0) or p.completed_quantity<>completed or p.order_version<>version_now
      or p.order_status<>o.status then raise exception 'Production or order status changed. Ask the maker for a revised schedule.'; end if;
    low:=(p.schedule->>'first')::integer;
    high:=(p.schedule->>'last')::integer;
    ready:=p.ready_date;
  else
    if (payload->>'expectedProduction')::integer is distinct from coalesce(progress.revision,0)
      or (payload->>'expectedOrderVersion')::integer is distinct from version_now or payload->>'expectedOrderStatus' is distinct from o.status
      then raise exception 'Production or terms changed. Review the current eligible range.'; end if;
    if char_length(reason) not between 3 and 1000 or char_length(notes)>1000
      or char_length(reason)+char_length(notes)+case when notes='' then 0 else 1 end>1000
      then raise exception 'Enter a delay reason and up to 1,000 total characters for the reason and notes'; end if;
  end if;
  if low is null or high is null or low>high or ready is null or ready not between current_date and date '9999-12-31'
    then raise exception 'Enter an eligible unit range and a current or future ready date'; end if;
  select j into baseline from jsonb_array_elements(sourcing_private.maker_schedule_ranges(o)) j
    where (j->>'first')::integer<=low and (j->>'last')::integer>=high;
  if baseline is null then raise exception 'Choose one unfinished allocation excluding packed or handed-off units'; end if;
  if ready=(baseline->>'readyDate')::date then raise exception 'Choose a different ready date'; end if;
  proposed:=baseline||jsonb_build_object('first',low,'last',high);
  if command='accept' then
    if p.schedule is distinct from proposed then raise exception 'Current agreed schedule changed. Ask for a revised proposal.'; end if;
    insert into public.journey_order_amendments(order_id,request_id,proposal_id,version,accept_key,accepted_by,
      completed_at_acceptance,effective_quantity,first_unit,last_unit,specification,ready_date,cost_delta_minor,currency,schedule_only)
    values(o.id,r.id,p.id,version_now+1,retry,actor,completed,total,low,high,'',ready,0,p.currency,true) returning id into result;
    update public.journey_order_change_requests set status='accepted',updated_at=clock_timestamp() where id=r.id;
    perform sourcing_private.journey_emit(thread_key,actor,'seller','order-change-accepted:'||result,'Schedule change accepted');
    perform sourcing_private.journey_emit(thread_key,actor,'buyer','order-amendment:'||result,'Agreed schedule updated');
  else
    if command='propose_schedule' then
      if exists(select 1 from public.journey_order_change_requests where order_id=o.id and status in ('requested','clarification_requested','proposal_received'))
        then raise exception 'This order already has an open change request'; end if;
      select coalesce(sum(last_unit-first_unit+1),0) into packed from public.journey_delivery_batches where order_id=o.id;
      insert into public.journey_order_change_requests(order_id,request_key,requested_by,change_type,proposed_specification,
        affected_quantity,preferred_ready_date,reason,notes,status,original,initiator_side)
      values(o.id,retry,actor,'ready_date','',high-low+1,ready,reason,notes,'proposal_received',
        jsonb_build_object('effectiveQuantity',total,'completedQuantity',completed,'readyDate',proposed->>'readyDate','packedQuantity',packed),'seller')
      returning * into r;
    end if;
    insert into public.journey_order_change_proposals(request_id,request_key,revision,proposed_by,affected_quantity,
      specification,ready_date,cost_delta_minor,currency,charges,impact_notes,production_revision,completed_quantity,order_version,order_status,schedule)
    values(r.id,retry,coalesce(p.revision,0)+1,actor,high-low+1,'',ready,0,o.terms #>> '{quote,currency}','included',
      reason||case when notes='' then '' else E'\n'||notes end,coalesce(progress.revision,0),completed,version_now,o.status,proposed)
    returning id into result;
    update public.journey_order_change_requests set status='proposal_received',updated_at=clock_timestamp() where id=r.id;
    event_name:=case when command='propose_schedule' then 'Maker proposed a schedule change' else 'Maker revised a schedule proposal' end;
    perform sourcing_private.journey_emit(thread_key,actor,'buyer','order-proposal:'||result,event_name);
    if command='propose_schedule' then result:=r.id; end if;
  end if;
  update public.journey_threads set updated_at=clock_timestamp() where id=thread_key;
  return result;
end $$;
revoke all on function sourcing_private.maker_schedule_change(text,jsonb) from public,anon,authenticated;

alter function sourcing_private.journey_order_change(text,jsonb) rename to general_order_change;
revoke all on function sourcing_private.general_order_change(text,jsonb) from public,anon,authenticated;
create function sourcing_private.journey_order_change(command text,payload jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
begin
  if command in ('propose_schedule','revise_schedule') or (command in ('accept','decline','clarify') and exists(
    select 1 from public.journey_order_change_requests r join public.journey_orders o on o.id=r.order_id
    where r.id=(payload->>'request')::uuid and o.thread_id=(payload->>'thread')::uuid and r.initiator_side='seller'
  )) then return sourcing_private.maker_schedule_change(command,payload); end if;
  if command='propose' and exists (
    select 1 from public.journey_order_change_requests r join public.journey_orders o on o.id=r.order_id
    where r.id=(payload->>'request')::uuid and o.thread_id=(payload->>'thread')::uuid and r.initiator_side='seller'
  ) then raise exception 'Use the schedule-only revision flow'; end if;
  return sourcing_private.general_order_change(command,payload);
end $$;
create or replace function public.journey_order_change(command text,payload jsonb) returns uuid
language sql security invoker set search_path='' as $$
  select sourcing_private.journey_order_change(command,payload)
$$;
revoke all on function sourcing_private.journey_order_change(text,jsonb) from public,anon,authenticated;
grant execute on function sourcing_private.journey_order_change(text,jsonb) to authenticated;

create or replace function sourcing_private.journey_batch_delivery(action text, payload jsonb) returns uuid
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
      and r.initiator_side='buyer' and r.status in ('requested','clarification_requested','proposal_received')) then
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

create or replace function sourcing_private.pending_seller_workload(business uuid)
returns table("orderId" uuid, thread uuid, title text, "first" integer, "last" integer,
  pending integer, packed integer, "readyDate" date, week date, "groupId" uuid, "batchAction" text)
language sql stable security invoker set search_path = '' as $$
with active as (
  select o.id, o.thread_id, o.quote_id, o.terms, o.original_ready_date,
    coalesce(nullif(o.terms #>> '{requirement,quantity}', '')::integer, 0) as original_quantity,
    coalesce(p.completed_quantity, 0) as completed, p.ready_date,
    coalesce(a.effective_quantity, nullif(o.terms #>> '{requirement,quantity}', '')::integer, 0) as effective
  from public.journey_orders o
  left join lateral (select * from public.journey_production_updates p where p.order_id=o.id order by revision desc limit 1) p on true
  left join lateral (select effective_quantity from public.journey_order_amendments a where a.order_id=o.id order by version desc limit 1) a on true
  where o.business_id=business and o.buyer_id is distinct from auth.uid()
    and o.status in ('confirmed','preparing') and p.stage is distinct from 'packed'
    and not exists (select 1 from public.journey_order_handoffs h where h.order_id=o.id)
), segments as (
  select o.*, edges.low, edges.high
  from active o
  cross join lateral (
    select cut as low, lead(cut) over (order by cut)-1 as high
    from (
      select 1 as cut union select o.effective+1 union select o.original_quantity+1
      union select a.first_unit from public.journey_order_amendments a where a.order_id=o.id
      union select a.last_unit+1 from public.journey_order_amendments a where a.order_id=o.id
      union select a.effective_quantity+1 from public.journey_order_amendments a where a.order_id=o.id
      union select m.first_unit from public.seller_order_capacity_allocations m where m.business_id=business and m.order_id=o.id
      union select m.last_unit+1 from public.seller_order_capacity_allocations m where m.business_id=business and m.order_id=o.id
    ) boundaries where cut between 1 and o.effective+1
  ) edges
  where edges.high > o.completed and o.original_quantity>0
), classified as (
  select s.*, coalesce(pm.group_id, mapping.group_id, qm.group_id) as group_id,
    coalesce(schedule.ready_date,s.original_ready_date,s.ready_date) as due,
    coalesce(packed_range.units,0)::integer as packed_units
  from segments s
  left join public.seller_product_capacity_groups pm on pm.business_id=business and pm.product_id=s.terms #>> '{requirement,product_id}'
  left join public.seller_quote_capacity_groups qm on qm.business_id=business and qm.quote_id=s.quote_id
  left join lateral (
    select group_id from public.seller_order_capacity_allocations m
    where m.business_id=business and m.order_id=s.id and m.first_unit<=s.low and m.last_unit>=s.high
    order by updated_at desc,first_unit,last_unit limit 1
  ) mapping on true
  left join lateral (
    select a.ready_date from public.journey_order_amendments a
    where a.order_id=s.id and a.version>coalesce((
      select max(x.version) from public.journey_order_amendments x where x.order_id=s.id and x.effective_quantity<s.low),0)
      and ((s.low between a.first_unit and a.last_unit) or
        (s.low>coalesce((select x.effective_quantity from public.journey_order_amendments x
          where x.order_id=s.id and x.version<a.version order by x.version desc limit 1),s.original_quantity)
          and s.low<=a.effective_quantity))
    order by a.version desc limit 1
  ) schedule on true
  left join lateral (
    select sum(upper(r)-lower(r)) as units
    from unnest((select range_agg(int4range(b.first_unit,b.last_unit+1) *
      int4range(greatest(s.low,s.completed+1),s.high+1)) from public.journey_delivery_batches b where b.order_id=s.id)) r
  ) packed_range on true
)
select id, thread_id, coalesce(terms #>> '{requirement,title}', (select r.title from public.journey_threads t
  join public.journey_rfqs r on r.id=t.rfq_id where t.id=thread_id), 'Order'), low, high,
  high-greatest(low,completed+1)+1-packed_units,packed_units,due,date_trunc('week',due::timestamp)::date,group_id,
  case when exists (select 1 from public.journey_orders o where o.id=classified.id and o.status='preparing')
    and completed>(select coalesce(sum(b.last_unit-b.first_unit+1),0) from public.journey_delivery_batches b where b.order_id=classified.id)
    and not exists (select 1 from public.journey_order_change_requests c where c.order_id=classified.id
      and c.initiator_side='buyer' and c.status in ('requested','clarification_requested','proposal_received'))
    then 'prepare-delivery-batch' end
from classified where high-greatest(low,completed+1)+1>packed_units
$$;
