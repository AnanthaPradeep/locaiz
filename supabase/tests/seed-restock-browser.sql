insert into public.sourcing_businesses(id,name,base_id,roles,trust_state,published)
values ('30000000-0000-4000-8000-000000000089','Restock Browser Retailer','journey-browser-place',array['Retailer'],'verified',true);
insert into sourcing_private.members(business_id,user_id,member_role)
select '30000000-0000-4000-8000-000000000089',id,'owner' from auth.users where email='restock-seller@stock.example.com';
insert into public.sourcing_products(id,name,category_id,owner_business_id,publication_state)
values ('market-restock-browser','CI Restock Lamp','market-handmade','30000000-0000-4000-8000-000000000089','published');
insert into public.sourcing_variants(product_id,id,name) values
  ('market-restock-browser','STANDARD','Standard'),
  ('market-restock-browser','GIFT','Gift packaging'),
  ('market-restock-browser','UNKNOWN','Unconfirmed variant'),
  ('market-restock-browser','QUOTE','Custom quote');
insert into public.sourcing_offers(product_id,variant_id,business_id,method,currency,unit_price_minor,minimum_quantity,published)
select product_id,id,'30000000-0000-4000-8000-000000000089',
  case when id='QUOTE' then 'Quote only' else 'Online retail' end,
  'INR',case when id<>'QUOTE' then 125000 end,1,true
from public.sourcing_variants where product_id='market-restock-browser';
insert into public.market_inventory(product_id,variant_id,quantity) values
  ('market-restock-browser','STANDARD',0),('market-restock-browser','GIFT',0),('market-restock-browser','QUOTE',0);
update public.sourcing_products set description=repeat('This disposable test lamp includes a description supplied by the fixture retailer. ',8)
  || 'End of supplier description.' where id='market-restock-browser';
update public.sourcing_variants set specifications='{"Finish":"Natural","Size":"Compact"}'
  where product_id='market-restock-browser' and id='GIFT';
insert into public.sourcing_offers(product_id,variant_id,business_id,method,currency,minimum_quantity,custom_order,published)
values ('market-restock-browser','QUOTE','30000000-0000-4000-8000-000000000089','Custom manufacturing','INR',100,true,true);
insert into public.sourcing_variants(product_id,id,name)
values ('market-restock-browser','BULK','Bulk selection');
insert into public.sourcing_offers(id,product_id,variant_id,business_id,method,currency,unit_price_minor,minimum_quantity,published)
values
 ('30000000-0000-4000-8000-000000000091','market-restock-browser','BULK','30000000-0000-4000-8000-000000000089','Online retail','INR',22000,10,true),
 ('30000000-0000-4000-8000-000000000092','market-restock-browser','BULK','30000000-0000-4000-8000-000000000089','Wholesale','CNY',18000,50,true),
 ('30000000-0000-4000-8000-000000000093','market-restock-browser','BULK','30000000-0000-4000-8000-000000000089','Quote only','INR',null,1,true),
 ('30000000-0000-4000-8000-000000000094','market-restock-browser','BULK','30000000-0000-4000-8000-000000000089','Sample order','INR',25000,1,true);
insert into public.sourcing_price_tiers(offer_id,quantity,unit_price_minor) values
 ('30000000-0000-4000-8000-000000000091',25,20500),
 ('30000000-0000-4000-8000-000000000091',50,19000);
insert into public.sourcing_products(id,name,category_id,owner_business_id,publication_state)
values ('market-saved-offer-browser','CI Saved Offer Cups','market-handmade','30000000-0000-4000-8000-000000000089','published');
insert into public.sourcing_variants(product_id,id,name)
values ('market-saved-offer-browser','STANDARD','Standard');
insert into public.sourcing_offers(id,product_id,variant_id,business_id,method,currency,unit_price_minor,minimum_quantity,lead_days,pickup_id,published)
values
 ('30000000-0000-4000-8000-000000000095','market-saved-offer-browser','STANDARD','30000000-0000-4000-8000-000000000089','Online retail','INR',22000,10,7,'journey-browser-place',true),
 ('30000000-0000-4000-8000-000000000096','market-saved-offer-browser','STANDARD','30000000-0000-4000-8000-000000000089','Wholesale','INR',18000,50,10,null,true),
 ('30000000-0000-4000-8000-000000000097','market-saved-offer-browser','STANDARD','30000000-0000-4000-8000-000000000089','Sample order','INR',25000,1,3,null,true);
