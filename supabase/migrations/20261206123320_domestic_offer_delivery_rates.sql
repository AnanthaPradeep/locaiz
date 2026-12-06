create table public.sourcing_offer_delivery_rates (
  id uuid primary key default gen_random_uuid(),
  offer_id uuid not null references public.sourcing_offers on delete cascade,
  supplier_id uuid not null references public.sourcing_businesses,
  city text not null, state text not null, pin text not null,
  minimum_quantity integer not null check (minimum_quantity between 1 and 1000000),
  maximum_quantity integer not null check (maximum_quantity between minimum_quantity and 1000000),
  currency text not null default 'INR' check (currency='INR'),
  fee_minor integer not null check (fee_minor>=0),
  tax_treatment text not null check (tax_treatment in ('included','extra','unknown')),
  tax_minor integer check (tax_minor>=0),
  other_minor integer check (other_minor>=0),
  effective_at timestamptz not null,
  expires_at timestamptz check (expires_at>effective_at),
  withdrawn_at timestamptz,
  revisions_from uuid references public.sourcing_offer_delivery_rates(id) on delete set null,
  changed_by uuid references auth.users on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  check ((pin~'^[1-9][0-9]{5}$') or (pin='' and city<>'' and state<>'')),
  check ((tax_treatment='extra')=(tax_minor is not null))
);
create index sourcing_delivery_current on public.sourcing_offer_delivery_rates(offer_id,pin,city,state) where withdrawn_at is null;
create index sourcing_delivery_supplier on public.sourcing_offer_delivery_rates(supplier_id,offer_id);
alter table public.sourcing_offer_delivery_rates enable row level security;
revoke all on public.sourcing_offer_delivery_rates from public,anon,authenticated;
grant select on public.sourcing_offer_delivery_rates to authenticated;
create policy offer_delivery_catalogue_read on public.sourcing_offer_delivery_rates for select to authenticated
 using (sourcing_private.can_catalogue(supplier_id));

create function sourcing_private.domestic_destination(input jsonb) returns jsonb
language plpgsql immutable set search_path='' as $$
declare
  city_key text:=lower(regexp_replace(btrim(coalesce(input->>'city','')),'[[:space:]]+',' ','g'));
  state_key text:=lower(regexp_replace(btrim(coalesce(input->>'state','')),'[[:space:]]+',' ','g'));
  pin_key text:=btrim(coalesce(input->>'pin',''));
begin
  if input->>'country' is distinct from 'IN' or length(city_key)>100 or length(state_key)>100
    or (pin_key<>'' and pin_key !~ '^[1-9][0-9]{5}$') or (pin_key='' and (city_key='' or state_key=''))
    then raise exception 'Enter a valid Indian PIN or city and state'; end if;
  return jsonb_build_object('country','IN','city',city_key,'state',state_key,'pin',pin_key);
end;
$$;
revoke all on function sourcing_private.domestic_destination(jsonb) from public,anon,authenticated;

create function sourcing_private.is_indian_business(business uuid) returns boolean
language sql stable set search_path='' as $$
  with recursive ancestors(id,parent_id,country_code) as (
    select p.id,p.parent_id,p.country_code from public.sourcing_places p join public.sourcing_businesses b on b.base_id=p.id where b.id=business
    union
    select p.id,p.parent_id,p.country_code from public.sourcing_places p join ancestors a on a.parent_id=p.id
  )
  select exists(select 1 from ancestors where country_code='IN');
$$;
revoke all on function sourcing_private.is_indian_business(uuid) from public,anon,authenticated;

create function sourcing_private.manage_offer_delivery(p_offer uuid,p_input jsonb,p_previous uuid default null,p_withdraw boolean default false)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  selected public.sourcing_offers%rowtype;
  dest jsonb;
  start_at timestamptz:=greatest(clock_timestamp(),(p_input->>'effectiveAt')::timestamptz);
  end_at timestamptz:=(p_input->>'expiresAt')::timestamptz;
  low_qty integer:=(p_input->>'minimum')::integer;
  high_qty integer:=(p_input->>'maximum')::integer;
  new_id uuid;
begin
  if actor is null then raise exception 'Sign in to manage delivery rates' using errcode='42501'; end if;
  select * into selected from public.sourcing_offers where id=p_offer for update;
  if not found or not sourcing_private.can_catalogue(selected.business_id)
    then raise exception 'Supplier catalogue permission required' using errcode='42501'; end if;
  if p_previous is not null then
    update public.sourcing_offer_delivery_rates set withdrawn_at=clock_timestamp()
      where id=p_previous and offer_id=p_offer and withdrawn_at is null;
    if not found then raise exception 'Delivery rate is no longer active'; end if;
  end if;
  if p_withdraw then
    if p_previous is null then raise exception 'Select a delivery rate to withdraw'; end if;
    return p_previous;
  end if;
  if not selected.published or (selected.expires_at is not null and selected.expires_at<=now())
    or selected.currency<>'INR' or not ('IN'=any(selected.shipping_countries))
    or not sourcing_private.is_indian_business(selected.business_id)
    or not exists(select 1 from public.sourcing_products p join public.sourcing_businesses b on b.id=p.owner_business_id
      where p.id=selected.product_id and p.publication_state='published' and b.id=selected.business_id and b.published and b.trust_state='verified')
    then raise exception 'Use a published INR offer with domestic Indian shipping from a verified supplier'; end if;
  dest:=sourcing_private.domestic_destination(p_input->'destination');
  if end_at is not null and end_at<=start_at then raise exception 'Expiry must follow the effective time'; end if;
  if low_qty is null or high_qty is null or low_qty<1 or high_qty<low_qty or high_qty>1000000
    then raise exception 'Enter a valid delivery quantity range'; end if;
  if exists(select 1 from public.sourcing_offer_delivery_rates r
    where r.offer_id=p_offer and r.withdrawn_at is null and r.pin=dest->>'pin'
      and (r.pin<>'' or (r.city=dest->>'city' and r.state=dest->>'state'))
      and r.minimum_quantity<=high_qty and r.maximum_quantity>=low_qty
      and tstzrange(r.effective_at,r.expires_at,'[)') && tstzrange(start_at,end_at,'[)'))
    then raise exception 'A delivery rate already covers this destination, quantity and time'; end if;
  insert into public.sourcing_offer_delivery_rates(offer_id,supplier_id,city,state,pin,minimum_quantity,maximum_quantity,
    fee_minor,tax_treatment,tax_minor,other_minor,effective_at,expires_at,revisions_from,changed_by)
    values(p_offer,selected.business_id,dest->>'city',dest->>'state',dest->>'pin',low_qty,high_qty,
      (p_input->>'feeMinor')::integer,p_input->>'taxTreatment',(p_input->>'taxMinor')::integer,
      (p_input->>'otherMinor')::integer,start_at,end_at,p_previous,actor)
    returning id into new_id;
  return new_id;
end;
$$;
revoke all on function sourcing_private.manage_offer_delivery(uuid,jsonb,uuid,boolean) from public,anon,authenticated;
grant execute on function sourcing_private.manage_offer_delivery(uuid,jsonb,uuid,boolean) to authenticated;
create function public.manage_offer_delivery(p_offer uuid,p_input jsonb,p_previous uuid default null,p_withdraw boolean default false)
returns uuid language sql security invoker set search_path='' as $$
 select sourcing_private.manage_offer_delivery(p_offer,p_input,p_previous,p_withdraw);
$$;
revoke all on function public.manage_offer_delivery(uuid,jsonb,uuid,boolean) from public,anon,authenticated;
grant execute on function public.manage_offer_delivery(uuid,jsonb,uuid,boolean) to authenticated;

create function sourcing_private.offer_delivery(p_offer uuid,p_destination jsonb,p_quantity integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  dest jsonb:=sourcing_private.domestic_destination(p_destination);
  selected public.sourcing_offers%rowtype;
  rate jsonb;
  serviceable boolean;
begin
  if p_quantity is null or p_quantity not between 1 and 1000000 then raise exception 'Invalid delivery quantity'; end if;
  select o.* into selected from public.sourcing_offers o
    join public.sourcing_products p on p.id=o.product_id
    join public.sourcing_businesses b on b.id=o.business_id
    where o.id=p_offer and p.owner_business_id=b.id and p.publication_state='published'
      and o.published and (o.expires_at is null or o.expires_at>now()) and b.published and b.trust_state='verified';
  serviceable:=found and selected.currency='INR' and ('IN'=any(selected.shipping_countries))
    and sourcing_private.is_indian_business(selected.business_id);
  if serviceable then
    select jsonb_build_object('id',r.id,'currency',r.currency,'feeMinor',r.fee_minor,'taxTreatment',r.tax_treatment,
      'taxMinor',r.tax_minor,'otherMinor',r.other_minor,'expiresAt',r.expires_at) into rate
    from public.sourcing_offer_delivery_rates r where r.offer_id=p_offer and r.supplier_id=selected.business_id
      and r.currency=selected.currency and r.withdrawn_at is null and r.effective_at<=now()
      and (r.expires_at is null or r.expires_at>now()) and p_quantity between r.minimum_quantity and r.maximum_quantity
      and ((r.pin<>'' and r.pin=dest->>'pin')
        or (r.pin='' and r.city=dest->>'city' and r.state=dest->>'state'))
    order by (r.pin<>'') desc,r.id limit 1;
  end if;
  return jsonb_build_object('serviceable',coalesce(serviceable,false),'rate',rate);
end;
$$;
revoke all on function sourcing_private.offer_delivery(uuid,jsonb,integer) from public,anon,authenticated;
grant execute on function sourcing_private.offer_delivery(uuid,jsonb,integer) to anon,authenticated;
create function public.offer_delivery_details(p_offers uuid[],p_destination jsonb,p_quantity integer)
returns jsonb language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_object_agg(id::text,sourcing_private.offer_delivery(id,p_destination,p_quantity)),'{}'::jsonb)
  from (select distinct id from unnest(p_offers[1:3]) id where id is not null) requested;
$$;
revoke all on function public.offer_delivery_details(uuid[],jsonb,integer) from public,anon,authenticated;
grant execute on function public.offer_delivery_details(uuid[],jsonb,integer) to anon,authenticated;

create function public.buying_offer_delivery_review(p_offer uuid,p_destination jsonb,p_quantity integer)
returns jsonb language sql stable security invoker set search_path='' as $$
  select case when base is null then null else base || jsonb_build_object('delivery',delivery,
    'deliveryVersion',md5(jsonb_build_array(base->>'version',p_destination,p_quantity,delivery)::text)) end
  from (select public.buying_offer_review(p_offer) base,sourcing_private.offer_delivery(p_offer,p_destination,p_quantity) delivery) checked;
$$;
revoke all on function public.buying_offer_delivery_review(uuid,jsonb,integer) from public,anon,authenticated;
grant execute on function public.buying_offer_delivery_review(uuid,jsonb,integer) to authenticated;

alter table public.buyer_saved_offers add column delivery_destination jsonb, add column delivery_terms jsonb;
create function sourcing_private.save_buying_offer_delivery(p_offer uuid,p_quantity integer,p_version text,p_destination jsonb,p_replace uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  buyer uuid:=auth.uid();
  existing public.buyer_saved_offers%rowtype;
  dest jsonb;
  current_review jsonb;
  result jsonb;
begin
  if buyer is null then raise exception 'Sign in to save offers' using errcode='42501'; end if;
  dest:=sourcing_private.domestic_destination(p_destination);
  perform pg_advisory_xact_lock(hashtextextended(buyer::text||p_offer::text,25));
  select * into existing from public.buyer_saved_offers where buyer_id=buyer and offer_id=p_offer and replaced_at is null for update;
  if existing.id is not null and existing.requested_quantity=p_quantity and existing.delivery_destination=dest then
    return jsonb_build_object('state','existing','id',existing.id,'quantity',existing.requested_quantity);
  end if;
  if p_replace is distinct from existing.id then return jsonb_build_object('state','conflict','id',existing.id); end if;
  perform 1 from public.sourcing_offers where id=p_offer for share;
  current_review:=public.buying_offer_delivery_review(p_offer,p_destination,p_quantity);
  if current_review is null then return jsonb_build_object('state','unavailable'); end if;
  if p_version is distinct from current_review->>'deliveryVersion' then return jsonb_build_object('state','changed'); end if;
  if existing.id is not null then update public.buyer_saved_offers set replaced_at=clock_timestamp() where id=existing.id; end if;
  result:=sourcing_private.save_buying_offer(p_offer,p_quantity,current_review->>'version',null);
  if result->>'state'<>'saved' then raise exception 'Delivery snapshot could not be saved. Review the current offer again.'; end if;
  update public.buyer_saved_offers set delivery_destination=dest,delivery_terms=current_review->'delivery'
    where id=(result->>'id')::uuid and buyer_id=buyer;
  return result;
end;
$$;
revoke all on function sourcing_private.save_buying_offer_delivery(uuid,integer,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function sourcing_private.save_buying_offer_delivery(uuid,integer,text,jsonb,uuid) to authenticated;
create function public.save_buying_offer_delivery(p_offer uuid,p_quantity integer,p_version text,p_destination jsonb,p_replace uuid default null)
returns jsonb language sql security invoker set search_path='' as $$
  select sourcing_private.save_buying_offer_delivery(p_offer,p_quantity,p_version,p_destination,p_replace);
$$;
revoke all on function public.save_buying_offer_delivery(uuid,integer,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.save_buying_offer_delivery(uuid,integer,text,jsonb,uuid) to authenticated;

alter table public.journey_rfqs add column delivery_destination jsonb, add column delivery_preference text check (delivery_preference in ('delivery','pickup'));
create function sourcing_private.journey_submit_delivery_offer(payload jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  dest jsonb;
  current_review jsonb;
  mode text:=payload->>'deliveryMode';
  result uuid;
  prior public.journey_rfqs%rowtype;
begin
  if actor is null then raise exception 'Sign in to send an offer enquiry' using errcode='42501'; end if;
  if not (payload ? 'deliveryDestination') and mode is distinct from 'pickup' then
    return sourcing_private.journey_submit_reviewed_offer(payload);
  end if;
  if payload ? 'deliveryDestination' then dest:=sourcing_private.domestic_destination(payload->'deliveryDestination'); end if;
  if mode is null or mode not in ('delivery','pickup') then raise exception 'Invalid delivery preference'; end if;
  -- Serialize with retries in the existing exact-offer submit function.
  perform pg_advisory_xact_lock(hashtextextended(actor::text||((payload->>'submission')::uuid)::text,0));
  select * into prior from public.journey_rfqs where buyer_id=actor and submission=(payload->>'submission')::uuid;
  if found then
    if prior.delivery_destination is distinct from dest or prior.delivery_preference is distinct from mode
      then raise exception 'This enquiry was already submitted with another delivery selection'; end if;
    return sourcing_private.journey_submit_reviewed_offer(payload);
  end if;
  perform 1 from public.sourcing_offers where id=(payload->>'offer')::uuid for share;
  if dest is null then
    current_review:=public.buying_offer_review((payload->>'offer')::uuid);
  else
    current_review:=public.buying_offer_delivery_review((payload->>'offer')::uuid,payload->'deliveryDestination',(payload->>'quantity')::integer);
  end if;
  if current_review is null or (dest is not null and current_review->>'deliveryVersion' is distinct from payload->>'deliveryVersion')
    then raise exception 'Current offer terms changed. Recheck and review delivery terms before sending.'; end if;
  if mode='pickup' and current_review->'terms'->>'pickupId' is null then raise exception 'Pickup is no longer offered'; end if;
  result:=sourcing_private.journey_submit_reviewed_offer(payload);
  update public.journey_rfqs set delivery_destination=dest,delivery_preference=mode where id=result and buyer_id=actor;
  return result;
end;
$$;
revoke all on function sourcing_private.journey_submit_delivery_offer(jsonb) from public,anon,authenticated;
grant execute on function sourcing_private.journey_submit_delivery_offer(jsonb) to authenticated;
create or replace function public.journey_submit_offer(payload jsonb) returns uuid
language sql security invoker set search_path='' as $$
  select sourcing_private.journey_submit_delivery_offer(payload);
$$;
