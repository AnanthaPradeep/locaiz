-- Disposable browser fixtures. No sample reviews are shipped in the Pages build.
begin;
do $$
declare
  buyer uuid := (select id from auth.users where email='buyer-pdp-reviews@stock.example.com');
  seller uuid := (select id from auth.users where email='restock-seller@stock.example.com');
  owner uuid := '30000000-0000-4000-8000-000000000089';
  other_supplier uuid := 'cb000000-0000-4000-8000-000000000001';
  business uuid;
  rfq uuid;
  thread uuid;
  quote uuid;
  purchase uuid;
  fixture_product text;
  sku text;
begin
  insert into public.sourcing_businesses(id,name,base_id,roles,trust_state,published)
    values(other_supplier,'PDP Review Fixture Supplier','journey-browser-place',array['Retailer'],'verified',true);
  foreach fixture_product in array array['market-pdp-review-fixture','market-plp-review-fixture'] loop
  insert into public.sourcing_products(id,name,category_id,owner_business_id,publication_state)
    values(fixture_product,case when fixture_product='market-plp-review-fixture' then 'CI PLP Review Fixture' else 'CI PDP Review Fixture' end,
      'market-handmade',case when fixture_product='market-pdp-review-fixture' then owner end,'published');
  insert into public.sourcing_variants(product_id,id,name)
    values(fixture_product,'GIFT','Gift packaging'),(fixture_product,'STANDARD','Standard');
  insert into public.sourcing_offers(product_id,variant_id,business_id,method,currency,minimum_quantity,custom_order,published)
    values(fixture_product,'GIFT',owner,'Quote only','INR',1,true,true);
  if fixture_product='market-plp-review-fixture' then
    insert into public.sourcing_offers(product_id,variant_id,business_id,method,currency,minimum_quantity,custom_order,published)
      values(fixture_product,'STANDARD',other_supplier,'Quote only','INR',5,false,true);
  end if;

  for i in 1..18 loop
    business := case when i%2=0 then other_supplier else owner end;
    sku := case when i=16 then null else 'GIFT' end;
    insert into public.journey_rfqs(buyer_id,submission,title,specifications,product_id,variant_id,quantity,unit,destination,currency)
      values(buyer,gen_random_uuid(),'PDP review fixture','',fixture_product,sku,1,'units','Private fixture destination','INR') returning id into rfq;
    insert into public.journey_threads(rfq_id,business_id) values(rfq,business) returning id into thread;
    insert into public.journey_quote_revisions(thread_id,revision,currency,unit_minor,moq,production_days,delivery_supported,method,custom_terms,expires_at,created_by)
      values(thread,1,'INR',10000,1,1,true,'pickup','',now()+interval '1 day',seller) returning id into quote;
    insert into public.journey_orders(thread_id,quote_id,buyer_id,business_id,status,terms)
      values(thread,quote,buyer,business,'completed',
        jsonb_build_object('requirement',jsonb_build_object('product_id',fixture_product,'variant_id',sku,'destination','Private fixture destination')))
      returning id into purchase;
    insert into public.market_reviews(id,order_id,buyer_id,business_id,product_id,target,rating,body,state,created_at)
      values(md5(fixture_product||'-'||i)::uuid,purchase,buyer,business,fixture_product,'product',
        case when i<=12 then 4 when i<=16 then (array[5,3,2,1])[i-12] else 5 end,
        'PDP fixture product review '||i,
        case when i=17 then 'pending' when i=18 then 'hidden' else 'published' end,
        timestamptz '2026-12-01 12:00:00+00');
    if i=1 and fixture_product='market-pdp-review-fixture' then
      insert into public.market_reviews(order_id,buyer_id,business_id,target,rating,body,state)
        values(purchase,buyer,business,'supplier',5,'PDP fixture supplier review','published');
    end if;
  end loop;
  end loop;
end $$;

set local role anon;
do $$
declare
  overview record;
begin
  select * into overview from public.market_review_overview(null,'market-pdp-review-fixture');
  if overview.review_count<>16 or overview.average_rating<>3.7
    or overview.star_counts<>array[1,12,1,1,1]::bigint[] then
    raise exception 'Product review overview must include both suppliers and exclude pending and hidden reviews';
  end if;
  if (select review_count from public.market_review_overview('30000000-0000-4000-8000-000000000089',null))<>1 then
    raise exception 'Supplier overview must exclude all product reviews';
  end if;
  if (select count(*) from public.market_plp_review_summaries(array['market-pdp-review-fixture','market-pdp-review-fixture','missing'])) <> 1
    or not exists(select 1 from public.market_plp_review_summaries(array['market-pdp-review-fixture'])
      where review_count=16 and average_rating=3.7)
    or exists(select 1 from public.market_plp_review_summaries(array_fill('market-pdp-review-fixture'::text,array[25])))
  then raise exception 'PLP review batch must match public product totals and reject oversized lookups'; end if;
  if (select count(*) from public.sourcing_offers where product_id='market-plp-review-fixture') <> 2 then
    raise exception 'Public PLP fixture must expose both offers through policy';
  end if;
  if not exists(select 1 from public.market_review_page(null,'market-pdp-review-fixture',4::smallint,null,null)
    where purchased_variant='Gift packaging') or not exists(
      select 1 from public.market_review_page(null,'market-pdp-review-fixture',1::smallint,null,null) where purchased_variant is null
    ) then raise exception 'Review variant must come from the completed order snapshot'; end if;
  if exists(select 1 from public.market_review_page(null,'market-pdp-review-fixture',4::smallint,null,null) r
    where to_jsonb(r) ?| array['buyer_id','order_id','terms','destination']) then
    raise exception 'Private order or buyer data exposed by review page';
  end if;
end $$;
reset role;
commit;
