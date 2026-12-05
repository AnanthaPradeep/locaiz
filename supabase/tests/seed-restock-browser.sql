insert into public.sourcing_products(id,name,category_id,owner_business_id,publication_state)
values ('market-restock-browser','CI Restock Lamp','market-handmade','30000000-0000-4000-8000-000000000010','published');
insert into public.sourcing_variants(product_id,id,name) values
  ('market-restock-browser','STANDARD','Standard'),
  ('market-restock-browser','GIFT','Gift packaging'),
  ('market-restock-browser','UNKNOWN','Unconfirmed variant'),
  ('market-restock-browser','QUOTE','Custom quote');
insert into public.sourcing_offers(product_id,variant_id,business_id,method,currency,unit_price_minor,minimum_quantity,published)
select product_id,id,'30000000-0000-4000-8000-000000000010',
  case when id='QUOTE' then 'Quote only' else 'Online retail' end,
  'INR',case when id<>'QUOTE' then 125000 end,1,true
from public.sourcing_variants where product_id='market-restock-browser';
insert into public.market_inventory(product_id,variant_id,quantity) values
  ('market-restock-browser','STANDARD',0),('market-restock-browser','GIFT',0),('market-restock-browser','QUOTE',0);
