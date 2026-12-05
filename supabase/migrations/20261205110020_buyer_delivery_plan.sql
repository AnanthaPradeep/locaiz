-- Forecasts use original buyer deadlines and agreed allocation dates.
alter table public.journey_events add column delivery_risk jsonb;

create function sourcing_private.delivery_date(value text) returns date
language plpgsql immutable set search_path='' as $$
begin
  if value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return null; end if;
  return value::date;
exception when datetime_field_overflow or invalid_datetime_format then return null;
end $$;

create function sourcing_private.delivery_plan(o public.journey_orders) returns jsonb
language sql stable set search_path='' as $$
with inputs as (
  select sourcing_private.effective_order_quantity(o) total,
    sourcing_private.delivery_date(o.terms #>> '{requirement,deadline}') deadline,
    case when o.terms #>> '{quote,transit_days}' ~ '^[0-9]{1,4}$'
      then (o.terms #>> '{quote,transit_days}')::int end transit,
    case when o.terms #>> '{quote,method}'='pickup' then 'pickup' else 'shipping' end method
), legacy as (
  select h.*,i.total,
    least(i.total,coalesce(h.received_quantity,0)+coalesce(rr.received,0)) as actual_received,
    sr.quantity as replacement_units,sr.expected_date as replacement_date,sr.method as replacement_method
  from public.journey_order_handoffs h cross join inputs i
  left join lateral (select sum(received_quantity)::int received from public.journey_order_replacements where order_id=o.id) rr on true
  left join lateral (select quantity,expected_date,method from public.journey_order_replacements
    where order_id=o.id and accepted_at is not null and received_at is null order by proposed_at desc limit 1) sr on true
  where h.order_id=o.id
), batches as (
  select b.*, coalesce(receipts.units,0)::int as actual_received, receipts.last_receipt,
    handoff.id as handed_off, handoff.details as actual, approved.details as plan, replacement.details as replacement
  from public.journey_delivery_batches b
  left join lateral (select * from public.journey_batch_events where batch_id=b.id order by sequence desc limit 1) latest on true
  left join lateral (select * from public.journey_batch_events where batch_id=b.id and kind='handoff' order by sequence desc limit 1) handoff on true
  left join public.journey_batch_events approved on latest.kind='approve' and approved.id=latest.reference_id and approved.kind='proposal'
  left join public.journey_batch_events replacement on latest.kind='accept_replacement' and replacement.id=latest.reference_id and replacement.kind='replacement'
  left join lateral (select sum((details->>'quantity')::int) units,max(created_at) last_receipt
    from public.journey_batch_events where batch_id=b.id and kind in ('receipt','replacement_receipt')) receipts on true
  where b.order_id=o.id
), unbatched as (
  select cut as first_unit,lead(cut) over (order by cut)-1 as last_unit
  from inputs i cross join lateral (select 1 cut union select i.total+1
    union select first_unit from batches union select last_unit+1 from batches
    union select first_unit from public.journey_order_amendments where order_id=o.id
    union select last_unit+1 from public.journey_order_amendments where order_id=o.id
    union select effective_quantity+1 from public.journey_order_amendments where order_id=o.id) edges
  where cut between 1 and i.total+1 and not exists(select 1 from legacy)
), rows(label,first_unit,last_unit,method,ready,eta,pickup_start,pickup_end,location,state,source,receipt) as (
  select 'Production allocation',u.first_unit,u.last_unit,i.method,d.ready,
    case when i.method='shipping' then d.ready+i.transit end,
    null::text,null::text,null::text,'Planned','ready_plus_transit',null::timestamptz
  from unbatched u cross join inputs i
  left join lateral (
    select a.ready_date from public.journey_order_amendments a
    where a.order_id=o.id and u.first_unit between a.first_unit and a.last_unit
      and a.version>coalesce((select max(x.version) from public.journey_order_amendments x
        where x.order_id=o.id and x.effective_quantity<u.first_unit),0)
    order by a.version desc limit 1
  ) agreed on true
  cross join lateral (select coalesce(agreed.ready_date,o.original_ready_date) ready) d
  where u.last_unit is not null and not exists(select 1 from batches b where u.first_unit between b.first_unit and b.last_unit)
  union all
  select 'Batch '||b.batch_number,b.first_unit,b.first_unit+b.actual_received-1,i.method,b.ready_date,
    null,null,null,null,'Received','receipt',b.last_receipt
  from batches b cross join inputs i where b.actual_received>0
  union all
  select 'Batch '||b.batch_number,b.first_unit+b.actual_received,b.last_unit,i.method,b.ready_date,
    case when b.last_receipt is not null then null
      when i.method='pickup' then sourcing_private.delivery_date(left(p.pickup_terms->>'pickupEnd',10))
      when b.handed_off is not null then sourcing_private.delivery_date(b.actual->>'estimatedDelivery')
      when b.plan is not null then sourcing_private.delivery_date(b.plan->>'date')+i.transit
      else b.ready_date+i.transit end,
    case when b.last_receipt is null then p.pickup_terms->>'pickupStart' end,
    case when b.last_receipt is null then p.pickup_terms->>'pickupEnd' end,
    case when i.method='pickup' and b.last_receipt is null then p.pickup_terms->>'destination' end,
    case when b.last_receipt is not null then 'Shortage' when b.handed_off is not null then
      case when i.method='pickup' then 'Ready for pickup' else 'Dispatched' end
      when b.plan is not null then 'Approved for handoff' else 'Packed' end,
    case when b.last_receipt is not null then 'unavailable'
      when i.method='pickup' then 'pickup_window'
      when b.handed_off is not null then 'handoff_estimate' when b.plan is not null then 'approved_shipping_plan' else 'ready_plus_transit' end,null
  from batches b cross join inputs i cross join lateral (select coalesce(b.actual,b.plan) as pickup_terms) p
  where b.first_unit+b.actual_received<=b.last_unit and b.replacement is null
  union all
  select 'Batch '||b.batch_number||' replacement',b.first_unit+b.actual_received,
    least(b.last_unit,b.first_unit+b.actual_received+(b.replacement->>'quantity')::int-1),
    b.replacement->>'method',null,sourcing_private.delivery_date(b.replacement->>'date'),
    null,null,null,'Replacement planned','replacement_estimate',null
  from batches b where b.replacement is not null
  union all
  select 'Batch '||b.batch_number,b.first_unit+b.actual_received+(b.replacement->>'quantity')::int,b.last_unit,
    i.method,null,null,null,null,null,'Shortage','unavailable',null
  from batches b cross join inputs i where b.replacement is not null
    and b.first_unit+b.actual_received+(b.replacement->>'quantity')::int<=b.last_unit
  union all
  select 'Order handoff',1,l.actual_received,l.method,o.original_ready_date,
    null,null,null,null,'Received','receipt',greatest(l.received_at,(select max(received_at) from public.journey_order_replacements where order_id=o.id))
  from legacy l where l.actual_received>0
  union all
  select 'Order handoff',l.actual_received+1,l.total,l.method,o.original_ready_date,
    case when l.received_at is not null then null when l.method='pickup' then (l.pickup_end at time zone 'UTC')::date
      else l.estimated_delivery end,
    case when l.received_at is null then l.pickup_start::text end,case when l.received_at is null then l.pickup_end::text end,
    case when l.received_at is null then l.pickup_location end,
    case when l.received_at is not null then 'Shortage' when l.method='pickup' then 'Ready for pickup' else 'Dispatched' end,
    case when l.received_at is not null then 'unavailable' when l.method='pickup' then 'pickup_window' else 'handoff_estimate' end,null
  from legacy l where l.actual_received<l.total and l.replacement_units is null
  union all
  select 'Order replacement',l.actual_received+1,least(l.total,l.actual_received+l.replacement_units),
    l.replacement_method,null,l.replacement_date,null,null,null,'Replacement planned','replacement_estimate',null
  from legacy l where l.replacement_units is not null
  union all
  select 'Order shortage',l.actual_received+l.replacement_units+1,l.total,l.method,null,null,null,null,null,'Shortage','unavailable',null
  from legacy l where l.actual_received+l.replacement_units<l.total
), classified as (
  select r.*, case when r.state='Received' then 'received' when i.deadline is null then 'no_deadline'
    when r.eta is null then 'unknown' when r.eta>i.deadline then 'risk' else 'on_track' end as risk
  from rows r cross join inputs i where r.last_unit>=r.first_unit
)
select jsonb_build_object('id',o.id,'thread',o.thread_id,'status',o.status,
  'title',coalesce(o.terms #>> '{requirement,title}',(select r.title from public.journey_threads t join public.journey_rfqs r on r.id=t.rfq_id where t.id=o.thread_id),'Order'),
  'maker',(select name from public.sourcing_businesses where id=o.business_id),'deadline',i.deadline,
  'quantity',i.total,'method',i.method,'transitDays',i.transit,
  'rows',coalesce((select jsonb_agg(to_jsonb(c) order by c.first_unit,c.last_unit) from classified c),'[]'::jsonb))
from inputs i
$$;

create index delivery_plan_buyer_orders on public.journey_orders(buyer_id,id);
create function sourcing_private.buyer_delivery_plans(after_order uuid,only_order uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(sourcing_private.delivery_plan(page.order_row) order by page.id),'[]'::jsonb)
  from (select o as order_row,o.id from public.journey_orders o where buyer_id=auth.uid() and status<>'cancelled'
    and (after_order is null or id>after_order) and (only_order is null or id=only_order)
    order by id limit 40) page
$$;
create function public.buyer_delivery_plans(after_order uuid default null,only_order uuid default null) returns jsonb
language sql stable security invoker set search_path='' as $$
  select sourcing_private.buyer_delivery_plans(after_order,only_order)
$$;

-- An order's logical ranges survive packing, shipping and replacement.
create table sourcing_private.delivery_deadline_state (
  order_id uuid primary key references public.journey_orders on delete cascade,
  alerted_units int4multirange not null default '{}',
  episode integer not null default 0
);
revoke all on sourcing_private.delivery_deadline_state from public,anon,authenticated;

create function sourcing_private.reconcile_delivery_deadline(order_key uuid) returns void
language plpgsql set search_path='' as $$
declare
  o public.journey_orders;
  previous sourcing_private.delivery_deadline_state;
  forecast jsonb;
  risks int4multirange;
  uncertain int4multirange;
  newly_at_risk int4multirange;
  amount integer;
  next_episode integer;
begin
  select * into o from public.journey_orders where id=order_key;
  if not found or sourcing_private.delivery_date(o.terms #>> '{requirement,deadline}') is null then return; end if;
  insert into sourcing_private.delivery_deadline_state(order_id) values(order_key) on conflict do nothing;
  select * into previous from sourcing_private.delivery_deadline_state where order_id=order_key for update;
  forecast:=sourcing_private.delivery_plan(o);
  if o.status in ('completed','cancelled') then forecast:=jsonb_set(forecast,'{rows}','[]'); end if;
  select coalesce(range_agg(int4range((r->>'first_unit')::int,(r->>'last_unit')::int,'[]')) filter (where r->>'risk'='risk'),'{}'),
    coalesce(range_agg(int4range((r->>'first_unit')::int,(r->>'last_unit')::int,'[]')) filter (where r->>'risk'='unknown'),'{}')
  into risks,uncertain from jsonb_array_elements(forecast->'rows') r;
  newly_at_risk:=risks-previous.alerted_units;
  select coalesce(sum(upper(u)-lower(u)),0)::int into amount from unnest(newly_at_risk) u;
  next_episode:=previous.episode+case when amount>0 then 1 else 0 end;
  if amount>0 then
    insert into public.journey_events(thread_id,actor,recipient_side,event_key,kind,delivery_risk)
    values(o.thread_id,coalesce(auth.uid(),o.buyer_id),'buyer','deadline-risk:'||o.id||':'||next_episode,
      'Delivery deadline risk',jsonb_build_object('order',o.id,'title',forecast->>'title','quantity',amount,
        'deadline',forecast->>'deadline')) on conflict do nothing;
  end if;
  update sourcing_private.delivery_deadline_state set alerted_units=risks+(uncertain*previous.alerted_units),episode=next_episode
    where order_id=order_key;
end $$;

create function sourcing_private.update_delivery_deadline() returns trigger
language plpgsql security definer set search_path='' as $$
declare row_data jsonb:=to_jsonb(new); order_key uuid;
begin
  if tg_table_name='journey_orders' then order_key:=new.id;
  elsif tg_table_name='journey_batch_events' then
    select order_id into order_key from public.journey_delivery_batches where id=(row_data->>'batch_id')::uuid;
  else order_key:=(row_data->>'order_id')::uuid;
  end if;
  perform sourcing_private.reconcile_delivery_deadline(order_key);
  return null;
end $$;

create trigger delivery_deadline_order after insert or update of status on public.journey_orders
  for each row execute function sourcing_private.update_delivery_deadline();
create trigger delivery_deadline_fact after insert on public.journey_order_amendments
  for each row execute function sourcing_private.update_delivery_deadline();
create trigger delivery_deadline_fact after insert on public.journey_delivery_batches
  for each row execute function sourcing_private.update_delivery_deadline();
create trigger delivery_deadline_fact after insert on public.journey_batch_events
  for each row execute function sourcing_private.update_delivery_deadline();
create trigger delivery_deadline_fact after insert or update on public.journey_order_handoffs
  for each row execute function sourcing_private.update_delivery_deadline();
create trigger delivery_deadline_fact after insert or update on public.journey_order_replacements
  for each row execute function sourcing_private.update_delivery_deadline();

revoke all on function sourcing_private.delivery_date(text),sourcing_private.delivery_plan(public.journey_orders),
  sourcing_private.reconcile_delivery_deadline(uuid),sourcing_private.update_delivery_deadline(),
  sourcing_private.buyer_delivery_plans(uuid,uuid),public.buyer_delivery_plans(uuid,uuid) from public,anon,authenticated;
grant execute on function sourcing_private.buyer_delivery_plans(uuid,uuid),public.buyer_delivery_plans(uuid,uuid) to authenticated;
