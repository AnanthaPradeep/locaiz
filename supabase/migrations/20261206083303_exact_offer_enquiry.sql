alter table public.journey_rfqs add column source_offer_id uuid references public.sourcing_offers on delete set null;
create index journey_rfqs_source_offer on public.journey_rfqs(source_offer_id) where source_offer_id is not null;

create function sourcing_private.journey_submit_offer(payload jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  selected public.sourcing_offers%rowtype;
  prior public.journey_rfqs%rowtype;
  requested integer;
  result uuid;
begin
  if actor is null then raise exception 'Sign in to send an offer enquiry' using errcode='42501'; end if;
  if coalesce(payload->>'quantity','') !~ '^[0-9]{1,7}$' then raise exception 'Enter a valid enquiry quantity'; end if;
  requested := (payload->>'quantity')::integer;
  if requested not between 1 and 1000000 or payload->>'unit' is distinct from 'units'
    then raise exception 'Enter a valid enquiry quantity in units'; end if;
  if nullif(payload->>'submission','') is not null then
    perform pg_advisory_xact_lock(hashtextextended(actor::text||((payload->>'submission')::uuid)::text,0));
    select * into prior from public.journey_rfqs where buyer_id=actor and submission=(payload->>'submission')::uuid;
    if found then
      if prior.source_offer_id=(payload->>'offer')::uuid and prior.product_id=payload->>'product'
        and prior.variant_id=payload->>'variant' and prior.quantity=requested
        and exists(select 1 from public.journey_threads where rfq_id=prior.id and business_id=(payload->>'offerSupplier')::uuid)
        then return prior.id; end if;
      raise exception 'This enquiry could not be matched to the selected offer';
    end if;
  end if;
  select o.* into selected from public.sourcing_offers o
    join public.sourcing_products p on p.id=o.product_id
    join public.sourcing_businesses b on b.id=o.business_id
    where o.id=(payload->>'offer')::uuid and o.product_id=payload->>'product'
      and o.variant_id=payload->>'variant' and o.business_id=(payload->>'offerSupplier')::uuid
      and p.owner_business_id=b.id and p.publication_state='published'
      and o.published and (o.expires_at is null or o.expires_at>now())
      and b.published and b.trust_state='verified' for share of o;
  if not found then raise exception 'This offer has changed or is unavailable. Return to the product and choose a current offer.'; end if;
  result := public.journey_action('submit_rfq',(payload-'stockAssignment') ||
    jsonb_build_object('businesses',jsonb_build_array(selected.business_id)));
  update public.journey_rfqs set source_offer_id=selected.id
    where id=result and buyer_id=actor and product_id=selected.product_id and variant_id=selected.variant_id
      and (source_offer_id is null or source_offer_id=selected.id)
      and exists(select 1 from public.journey_threads where rfq_id=result and business_id=selected.business_id)
      and (select count(*) from public.journey_threads where rfq_id=result)=1;
  if not found then raise exception 'This enquiry could not be matched to the selected offer'; end if;
  return result;
end;
$$;
revoke all on function sourcing_private.journey_submit_offer(jsonb) from public,anon,authenticated;
grant execute on function sourcing_private.journey_submit_offer(jsonb) to authenticated;

create function public.journey_submit_offer(payload jsonb) returns uuid
language sql security invoker set search_path='' as $$
  select sourcing_private.journey_submit_offer(payload);
$$;
revoke all on function public.journey_submit_offer(jsonb) from public,anon,authenticated;
grant execute on function public.journey_submit_offer(jsonb) to authenticated;
