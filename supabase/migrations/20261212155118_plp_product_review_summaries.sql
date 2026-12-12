create function public.market_plp_review_summaries(subject_products text[])
returns table(product_id text, review_count bigint, average_rating numeric)
language sql stable security invoker set search_path = '' as $$
  with visible_ids as (
    select distinct id from unnest(subject_products) as requested(id)
    where cardinality(subject_products) between 1 and 24
  )
  select review.product_id, count(*), round(avg(review.rating), 1)
  from visible_ids
  join public.market_public_reviews review on review.product_id = visible_ids.id
  where review.target = 'product'
  group by review.product_id;
$$;

revoke all on function public.market_plp_review_summaries(text[]) from public, anon, authenticated;
grant execute on function public.market_plp_review_summaries(text[]) to anon, authenticated;
