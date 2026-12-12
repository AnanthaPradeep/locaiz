alter table public.market_reviews add column purchased_variant text;
grant select(purchased_variant) on public.market_reviews to anon, authenticated;

create function sourcing_private.set_review_purchased_variant() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  new.purchased_variant := null;
  if new.target='product' and new.state='published' then
    select v.name into new.purchased_variant
    from public.journey_orders o
    join public.sourcing_variants v
      on v.product_id=new.product_id and v.id=o.terms#>>'{requirement,variant_id}'
    where o.id=new.order_id and o.status='completed'
      and o.business_id=new.business_id and o.buyer_id=new.buyer_id
      and o.terms#>>'{requirement,product_id}'=new.product_id;
  end if;
  return new;
end;
$$;
revoke all on function sourcing_private.set_review_purchased_variant() from public, anon, authenticated;

create trigger market_reviews_purchased_variant
before insert or update of state on public.market_reviews
for each row execute function sourcing_private.set_review_purchased_variant();

update public.market_reviews set state='published' where target='product' and state='published';

create index market_reviews_published_product_recent
  on public.market_reviews(product_id,created_at desc,id desc)
  where target='product' and state='published';

create view public.market_public_reviews with (security_invoker=true) as
select r.id,r.business_id,r.product_id,r.target,r.rating,r.body,r.created_at,r.purchased_variant
from public.market_reviews r
where r.state='published'
  and exists (select 1 from public.sourcing_businesses b
    where b.id=r.business_id and b.published and b.trust_state='verified')
  and (r.target='supplier' or exists (select 1 from public.sourcing_products p
    where p.id=r.product_id and p.publication_state='published'));

revoke all on public.market_public_reviews from public, anon, authenticated;
grant select on public.market_public_reviews to anon, authenticated;

create function public.market_review_overview(subject_business uuid,subject_product text)
returns table(review_count bigint,average_rating numeric,star_counts bigint[])
language sql stable security invoker set search_path='' as $$
  select count(*),round(avg(r.rating),1),
    array[count(*) filter (where r.rating=5), count(*) filter (where r.rating=4),
          count(*) filter (where r.rating=3), count(*) filter (where r.rating=2),
          count(*) filter (where r.rating=1)]
  from public.market_public_reviews r
  where (subject_product is not null and r.target='product' and r.product_id=subject_product)
    or (subject_product is null and r.target='supplier' and r.business_id=subject_business);
$$;

create function public.market_review_page(subject_business uuid,subject_product text,star smallint,
  cursor_at timestamptz,cursor_id uuid)
returns table(id uuid,rating smallint,body text,created_at timestamptz,purchased_variant text)
language sql stable security invoker set search_path='' as $$
  select r.id,r.rating,r.body,r.created_at,r.purchased_variant
  from public.market_public_reviews r
  where ((subject_product is not null and r.target='product' and r.product_id=subject_product)
    or (subject_product is null and r.target='supplier' and r.business_id=subject_business))
    and (star is null or r.rating=star)
    and (cursor_at is null or (r.created_at,r.id)<(cursor_at,cursor_id))
  order by r.created_at desc,r.id desc
  limit 11;
$$;

revoke all on function public.market_review_overview(uuid,text),
  public.market_review_page(uuid,text,smallint,timestamptz,uuid) from public, anon, authenticated;
grant execute on function public.market_review_overview(uuid,text),
  public.market_review_page(uuid,text,smallint,timestamptz,uuid) to anon, authenticated;
