create table public.buyer_saved_offers (
  id uuid primary key default gen_random_uuid(),
  buyer_id uuid not null references auth.users on delete cascade,
  offer_id uuid not null,
  supplier_id uuid not null,
  product_id text not null,
  variant_id text not null,
  requested_quantity integer not null check (requested_quantity between 1 and 1000000),
  terms jsonb not null,
  applied_unit_minor integer,
  items_subtotal_minor bigint,
  saved_at timestamptz not null default clock_timestamp(),
  replaced_at timestamptz
);
create unique index buyer_saved_offer_active on public.buyer_saved_offers(buyer_id,offer_id) where replaced_at is null;
create index buyer_saved_offer_recent on public.buyer_saved_offers(buyer_id,saved_at desc,id) where replaced_at is null;
alter table public.buyer_saved_offers enable row level security;
revoke all on public.buyer_saved_offers from public,anon,authenticated;
grant select,delete on public.buyer_saved_offers to authenticated;
create policy buyer_saved_offer_read on public.buyer_saved_offers for select to authenticated using (buyer_id=(select auth.uid()));
create policy buyer_saved_offer_remove on public.buyer_saved_offers for delete to authenticated using (buyer_id=(select auth.uid()));

-- Explicit publication checks also apply when called by the snapshot writer.
create function public.buying_offer_review(p_offer uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('terms',terms,'version',md5(terms::text))
  from (
    select jsonb_build_object(
      'id',o.id,'supplier',o.business_id,'name',b.name,'product',p.id,'productName',p.name,
      'variant',v.id,'variantName',v.name,'method',o.method,'currency',o.currency,
      'moq',o.minimum_quantity,'maximum',o.maximum_quantity,'baseMinor',o.unit_price_minor,
      'leadDays',o.lead_days,'location',origin.name,'pickupId',o.pickup_id,'pickup',pickup.name,
      'shipping',to_jsonb(array(select distinct code from unnest(o.shipping_countries) code order by code)),
      'custom',o.custom_order,'expiresAt',o.expires_at,'accepting',b.trust_state='verified',
      'tiers',coalesce((select jsonb_agg(jsonb_build_object('quantity',t.quantity,'minor',t.unit_price_minor) order by t.quantity)
        from public.sourcing_price_tiers t where t.offer_id=o.id),'[]'::jsonb)
    ) terms
    from public.sourcing_offers o
    join public.sourcing_products p on p.id=o.product_id
    join public.sourcing_variants v on v.product_id=o.product_id and v.id=o.variant_id
    join public.sourcing_businesses b on b.id=o.business_id
    left join public.sourcing_places origin on origin.id=b.base_id
    left join public.sourcing_places pickup on pickup.id=o.pickup_id
    where o.id=p_offer and o.published and (o.expires_at is null or o.expires_at>now())
      and p.publication_state='published' and p.owner_business_id=b.id and b.published and b.trust_state<>'restricted'
  ) current_offer;
$$;
revoke all on function public.buying_offer_review(uuid) from public,anon,authenticated;
grant execute on function public.buying_offer_review(uuid) to authenticated;

create function sourcing_private.save_buying_offer(p_offer uuid,p_quantity integer,p_version text,p_replace uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  buyer uuid:=auth.uid();
  existing public.buyer_saved_offers%rowtype;
  reviewed jsonb;
  terms jsonb;
  unit_minor integer;
  new_id uuid;
begin
  if buyer is null then raise exception 'Sign in to save offers' using errcode='42501'; end if;
  if p_quantity is null or p_quantity not between 1 and 1000000 then raise exception 'Invalid requested quantity'; end if;
  perform pg_advisory_xact_lock(hashtextextended(buyer::text||p_offer::text,25));
  select * into existing from public.buyer_saved_offers
    where buyer_id=buyer and offer_id=p_offer and replaced_at is null for update;
  if existing.id is not null and existing.requested_quantity=p_quantity then
    return jsonb_build_object('state','existing','id',existing.id,'quantity',existing.requested_quantity);
  end if;
  if p_replace is distinct from existing.id then
    return jsonb_build_object('state','conflict','id',existing.id,'quantity',existing.requested_quantity);
  end if;
  perform 1 from public.sourcing_offers where id=p_offer for share;
  reviewed:=public.buying_offer_review(p_offer);
  if reviewed is null then return jsonb_build_object('state','unavailable'); end if;
  if p_version is distinct from reviewed->>'version' then return jsonb_build_object('state','changed'); end if;
  terms:=reviewed->'terms';
  if p_quantity >= (terms->>'moq')::integer and p_quantity<=coalesce((terms->>'maximum')::integer,1000000)
    and terms->>'method'<>'Quote only' then
    select (tier->>'minor')::integer into unit_minor from jsonb_array_elements(terms->'tiers') tier
      where (tier->>'quantity')::integer between (terms->>'moq')::integer and p_quantity
      order by (tier->>'quantity')::integer desc limit 1;
    unit_minor:=coalesce(unit_minor,(terms->>'baseMinor')::integer);
  end if;
  if existing.id is not null then update public.buyer_saved_offers set replaced_at=clock_timestamp() where id=existing.id; end if;
  insert into public.buyer_saved_offers(buyer_id,offer_id,supplier_id,product_id,variant_id,requested_quantity,terms,applied_unit_minor,items_subtotal_minor)
    values(buyer,p_offer,(terms->>'supplier')::uuid,terms->>'product',terms->>'variant',p_quantity,terms,unit_minor,unit_minor::bigint*p_quantity)
    returning id into new_id;
  return jsonb_build_object('state','saved','id',new_id,'quantity',p_quantity);
end;
$$;
revoke all on function sourcing_private.save_buying_offer(uuid,integer,text,uuid) from public,anon,authenticated;
grant execute on function sourcing_private.save_buying_offer(uuid,integer,text,uuid) to authenticated;
create function public.save_buying_offer(p_offer uuid,p_quantity integer,p_version text,p_replace uuid default null)
returns jsonb language sql security invoker set search_path='' as $$
  select sourcing_private.save_buying_offer(p_offer,p_quantity,p_version,p_replace);
$$;
revoke all on function public.save_buying_offer(uuid,integer,text,uuid) from public,anon,authenticated;
grant execute on function public.save_buying_offer(uuid,integer,text,uuid) to authenticated;

create function sourcing_private.journey_submit_reviewed_offer(payload jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare
  current_review jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in to send an offer enquiry' using errcode='42501'; end if;
  if payload ? 'offerVersion' then
    -- Retries after a committed send still use the existing exactly-once checks.
    if not exists(select 1 from public.journey_rfqs where buyer_id=auth.uid() and submission=(payload->>'submission')::uuid) then
      perform 1 from public.sourcing_offers where id=(payload->>'offer')::uuid for share;
      current_review:=public.buying_offer_review((payload->>'offer')::uuid);
      if current_review is null or (current_review->>'version') is distinct from (payload->>'offerVersion') then
        raise exception 'Current offer terms changed. Recheck and review the offer before sending.';
      end if;
    end if;
  end if;
  return sourcing_private.journey_submit_offer(payload);
end;
$$;
revoke all on function sourcing_private.journey_submit_reviewed_offer(jsonb) from public,anon,authenticated;
grant execute on function sourcing_private.journey_submit_reviewed_offer(jsonb) to authenticated;
create or replace function public.journey_submit_offer(payload jsonb) returns uuid
language sql security invoker set search_path='' as $$
  select sourcing_private.journey_submit_reviewed_offer(payload);
$$;
create function public.buying_offer_reviews(p_offers uuid[]) returns jsonb
language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_object_agg(offer_id::text,public.buying_offer_review(offer_id)),'{}'::jsonb)
  from (select distinct offer_id from unnest(p_offers[1:10]) offer_id where offer_id is not null) requested;
$$;
revoke all on function public.buying_offer_reviews(uuid[]) from public,anon,authenticated;
grant execute on function public.buying_offer_reviews(uuid[]) to authenticated;
