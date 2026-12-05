-- One authoritative set of pending allocation rows for Workload and confirmation.
create function sourcing_private.pending_seller_workload(business uuid)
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
    coalesce(schedule.ready_date,s.ready_date,s.original_ready_date) as due,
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
      and c.status in ('requested','clarification_requested','proposal_received'))
    then 'prepare-delivery-batch' end
from classified where high-greatest(low,completed+1)+1>packed_units
$$;

create function public.seller_workload_allocations(business uuid) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
begin
  if not sourcing_private.can_catalogue(business) then raise exception 'Seller membership required' using errcode='42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(w) order by w."orderId",w."first") from sourcing_private.pending_seller_workload(business) w),'[]'::jsonb);
end $$;
revoke all on function sourcing_private.pending_seller_workload(uuid),public.seller_workload_allocations(uuid) from public, anon, authenticated;
grant execute on function sourcing_private.pending_seller_workload(uuid),public.seller_workload_allocations(uuid) to authenticated;

create table sourcing_private.quote_capacity_reviews (
  actor uuid not null references auth.users on delete cascade,
  quote_id uuid not null references public.journey_quote_revisions on delete cascade,
  snapshot jsonb not null,
  token uuid not null default gen_random_uuid(),
  expires_at timestamptz not null,
  confirmation_key uuid,
  primary key(actor,quote_id)
);
revoke all on sourcing_private.quote_capacity_reviews from public, anon, authenticated;

create function sourcing_private.quote_capacity_snapshot(thread_key uuid, quote_key uuid) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  t public.journey_threads;
  q public.journey_quote_revisions;
  r public.journey_rfqs;
  g public.seller_capacity_groups;
  b public.seller_weekly_capacities;
  brief_key uuid;
  week_key date;
  used_units bigint := 0;
  relevant jsonb;
  incomplete boolean := false;
begin
  select * into t from public.journey_threads where id=thread_key;
  if not found or sourcing_private.journey_side(thread_key) is distinct from 'seller'
    then raise exception 'Seller membership required' using errcode='42501'; end if;
  if t.quote_state <> 'selected' or t.selected_quote is distinct from quote_key or t.latest_quote is distinct from quote_key
    then raise exception 'Selected quote changed. Review the current quote.'; end if;
  select * into q from public.journey_quote_revisions where id=quote_key and thread_id=thread_key;
  if not found or q.expires_at<=statement_timestamp() then raise exception 'Current unexpired quote required'; end if;
  select * into r from public.journey_rfqs where id=t.rfq_id;
  select id into brief_key from public.journey_brief_revisions where rfq_id=r.id order by version desc limit 1;
  if q.brief_revision_id is distinct from brief_key and (q.brief_revision_id is not null or r.brief_managed)
    then raise exception 'Brief changed. Revise the quote before confirming.'; end if;
  select cg.* into g from public.seller_quote_capacity_groups m
    join public.seller_capacity_groups cg on cg.business_id=m.business_id and cg.id=m.group_id
    where m.business_id=t.business_id and m.quote_id=q.id;
  week_key := date_trunc('week',q.proposed_ready_date::timestamp)::date;
  if g.id is not null and week_key is not null then
    select * into b from public.seller_weekly_capacities
      where business_id=t.business_id and group_id=g.id and week_start=week_key;
    select coalesce(sum(w.pending) filter (where w."groupId"=g.id and w.week=week_key),0),
      coalesce(bool_or(w."groupId" is null or w.week is null),false),
      coalesce(jsonb_agg(to_jsonb(w) order by w."orderId",w."first"),'[]'::jsonb)
    into used_units,incomplete,relevant
    from sourcing_private.pending_seller_workload(t.business_id) w
    where (w."groupId"=g.id or w."groupId" is null) and (w.week=week_key or w.week is null);
  end if;
  return jsonb_build_object('quote',q.id,'revision',q.revision,'brief',brief_key,'expires',q.expires_at,
    'name',r.title,'quantity',r.quantity,'quantityUnit',r.unit,'readyDate',q.proposed_ready_date,
    'week',week_key,'group',g.id,'groupName',g.name,'unit',g.unit,'active',g.active,
    'capacity',b.capacity_units,'capacityUpdatedAt',b.updated_at,'pending',used_units,'incomplete',incomplete,
    'available',case when b.capacity_units is not null then greatest(0,b.capacity_units-used_units) end,
    'overbooked',case when b.capacity_units is not null then greatest(0,used_units-b.capacity_units) end,
    'projected',case when b.capacity_units is not null then greatest(0,used_units+r.quantity-b.capacity_units) end,
    'requiresAcknowledgement', coalesce(used_units+r.quantity>b.capacity_units,false),'allocations',relevant);
end $$;
revoke all on function sourcing_private.quote_capacity_snapshot(uuid,uuid) from public, anon, authenticated;

create function sourcing_private.review_quote_capacity(thread_key uuid, quote_key uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  reviewed jsonb := sourcing_private.quote_capacity_snapshot(thread_key,quote_key);
  review_token uuid;
begin
  insert into sourcing_private.quote_capacity_reviews(actor,quote_id,snapshot,expires_at)
    values(auth.uid(),quote_key,reviewed,clock_timestamp()+interval '15 minutes')
    on conflict(actor,quote_id) do update set
      snapshot=excluded.snapshot, token=case when quote_capacity_reviews.snapshot=excluded.snapshot
        and quote_capacity_reviews.expires_at>clock_timestamp() then quote_capacity_reviews.token else gen_random_uuid() end,
      expires_at=excluded.expires_at
    returning token into review_token;
  return (reviewed - 'allocations' - 'capacityUpdatedAt') || jsonb_build_object('token',review_token);
end $$;
create function public.review_quote_capacity(thread_key uuid, quote_key uuid) returns jsonb
language sql security invoker set search_path = '' as $$
  select sourcing_private.review_quote_capacity(thread_key,quote_key)
$$;
revoke all on function sourcing_private.review_quote_capacity(uuid,uuid),public.review_quote_capacity(uuid,uuid) from public, anon, authenticated;
grant execute on function sourcing_private.review_quote_capacity(uuid,uuid),public.review_quote_capacity(uuid,uuid) to authenticated;

create function sourcing_private.lock_seller_capacity() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  row_data jsonb := case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end;
  business uuid := (row_data->>'business_id')::uuid;
begin
  if business is null then
    select business_id into business from public.journey_orders where id=(row_data->>'order_id')::uuid;
  end if;
  if business is not null then perform pg_advisory_xact_lock(hashtextextended(business::text,905)); end if;
  return null;
end $$;
revoke all on function sourcing_private.lock_seller_capacity() from public, anon, authenticated;

create trigger lock_seller_capacity after insert or update or delete on public.journey_orders
  for each row execute function sourcing_private.lock_seller_capacity();
create trigger lock_seller_capacity after insert or update or delete on public.journey_production_updates
  for each row execute function sourcing_private.lock_seller_capacity();
create trigger lock_seller_capacity after insert or update or delete on public.journey_delivery_batches
  for each row execute function sourcing_private.lock_seller_capacity();
create trigger lock_seller_capacity after insert or update or delete on public.journey_order_amendments
  for each row execute function sourcing_private.lock_seller_capacity();
create trigger lock_seller_capacity after insert or update or delete on public.journey_order_handoffs
  for each row execute function sourcing_private.lock_seller_capacity();
create trigger lock_seller_capacity after insert or update or delete on public.seller_capacity_groups
  for each row execute function sourcing_private.lock_seller_capacity();
create trigger lock_seller_capacity after insert or update or delete on public.seller_weekly_capacities
  for each row execute function sourcing_private.lock_seller_capacity();
create trigger lock_seller_capacity after insert or update or delete on public.seller_product_capacity_groups
  for each row execute function sourcing_private.lock_seller_capacity();
create trigger lock_seller_capacity after insert or update or delete on public.seller_order_capacity_allocations
  for each row execute function sourcing_private.lock_seller_capacity();
create trigger lock_seller_capacity after insert or update or delete on public.seller_quote_capacity_groups
  for each row execute function sourcing_private.lock_seller_capacity();

-- This transition guard also covers calls made directly to the existing private action.
create function sourcing_private.require_quote_capacity_review() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  reviewed sourcing_private.quote_capacity_reviews;
  current_review jsonb;
  supplied uuid := nullif(current_setting('locaiz.capacity_review_token',true),'')::uuid;
  retry_key uuid := nullif(current_setting('locaiz.capacity_confirmation_key',true),'')::uuid;
begin
  if old.quote_state='confirmed' and old.confirmed_quote=new.confirmed_quote then return new; end if;
  if supplied is null or retry_key is null then raise exception 'A fresh capacity review is required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(new.business_id::text,905));
  select * into reviewed from sourcing_private.quote_capacity_reviews
    where actor=auth.uid() and quote_id=new.confirmed_quote and token=supplied and expires_at>clock_timestamp() for update;
  if not found then raise exception 'Capacity review changed or expired. Review the current figures.'; end if;
  current_review := sourcing_private.quote_capacity_snapshot(old.id,new.confirmed_quote);
  if reviewed.snapshot is distinct from current_review
    then raise exception 'Capacity review changed or expired. Review the current figures.'; end if;
  if (current_review->>'requiresAcknowledgement')::boolean
    and current_setting('locaiz.capacity_acknowledged',true) is distinct from 'true'
    then raise exception 'Acknowledge the capacity warning before confirming'; end if;
  update sourcing_private.quote_capacity_reviews set confirmation_key=retry_key
    where actor=auth.uid() and quote_id=new.confirmed_quote;
  return new;
end $$;
revoke all on function sourcing_private.require_quote_capacity_review() from public, anon, authenticated;
create trigger require_quote_capacity_review before update of quote_state,confirmed_quote on public.journey_threads
  for each row when (new.quote_state='confirmed') execute function sourcing_private.require_quote_capacity_review();

create function sourcing_private.retry_quote_capacity_confirmation(thread_key uuid, quote_key uuid, review_token uuid, request_key uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if sourcing_private.journey_side(thread_key) is distinct from 'seller' then return false; end if;
  perform id from public.journey_threads where id=thread_key for update;
  return exists(
    select 1 from public.journey_threads t join sourcing_private.quote_capacity_reviews c on c.quote_id=t.confirmed_quote
    where t.id=thread_key and t.quote_state='confirmed' and t.latest_quote=quote_key and t.confirmed_quote=quote_key
      and c.actor=auth.uid() and c.token=review_token and c.confirmation_key=request_key);
end
$$;
revoke all on function sourcing_private.retry_quote_capacity_confirmation(uuid,uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function sourcing_private.retry_quote_capacity_confirmation(uuid,uuid,uuid,uuid) to authenticated;

create or replace function public.journey_action(command text,payload jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare result uuid;
begin
  if command='confirm_terms' then
    if sourcing_private.retry_quote_capacity_confirmation((payload->>'id')::uuid,(payload->>'quote')::uuid,
      (payload->>'reviewToken')::uuid,(payload->>'confirmationKey')::uuid) then return (payload->>'id')::uuid; end if;
    perform set_config('locaiz.capacity_review_token',coalesce(payload->>'reviewToken',''),true);
    perform set_config('locaiz.capacity_confirmation_key',coalesce(payload->>'confirmationKey',''),true);
    perform set_config('locaiz.capacity_acknowledged',coalesce(payload->>'capacityAcknowledged','false'),true);
  end if;
  if command='submit_quote' then
    perform set_config('locaiz.quote_brief',coalesce(payload->>'briefRevision',''),true);
    perform set_config('locaiz.quote_capacity_group',coalesce(payload->>'capacityGroup',''),true);
    perform set_config('locaiz.quote_ready_date',coalesce(payload->>'proposedReadyDate',''),true);
  end if;
  if command='submit_rfq' then perform set_config('locaiz.managed_brief',coalesce(payload->>'sharedBrief','false'),true); end if;
  result := sourcing_private.journey_action(command,payload);
  if command='submit_quote' then
    perform set_config('locaiz.quote_brief','',true);
    perform set_config('locaiz.quote_capacity_group','',true);
    perform set_config('locaiz.quote_ready_date','',true);
  end if;
  if command='submit_rfq' then perform set_config('locaiz.managed_brief','false',true); end if;
  if command='confirm_terms' then
    perform set_config('locaiz.capacity_review_token','',true);
    perform set_config('locaiz.capacity_confirmation_key','',true);
    perform set_config('locaiz.capacity_acknowledged','false',true);
  end if;
  return result;
end $$;
