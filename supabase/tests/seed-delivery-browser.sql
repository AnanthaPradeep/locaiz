insert into public.sourcing_places(id,name,kind,country_code)
values ('delivery-browser-place','Chennai CI','Locality','IN');
insert into public.sourcing_businesses(id,name,base_id,roles,trust_state,published)
values ('30000000-0000-4000-8000-000000000201','Delivery Browser Maker','delivery-browser-place',array['Retailer'],'verified',true);
insert into sourcing_private.members(business_id,user_id,member_role)
select '30000000-0000-4000-8000-000000000201',id,'owner' from auth.users where email='restock-seller@stock.example.com';
insert into public.sourcing_products(id,name,category_id,owner_business_id,publication_state)
values ('market-delivery-browser','CI Handmade Cups','market-handmade','30000000-0000-4000-8000-000000000201','published');
insert into public.sourcing_variants(product_id,id,name) values ('market-delivery-browser','STANDARD','Standard');
insert into public.sourcing_offers(id,product_id,variant_id,business_id,method,currency,unit_price_minor,minimum_quantity,pickup_id,shipping_countries,published)
values
 ('30000000-0000-4000-8000-000000000202','market-delivery-browser','STANDARD','30000000-0000-4000-8000-000000000201','Online retail','INR',24000,10,'delivery-browser-place',array['IN'],true),
 ('30000000-0000-4000-8000-000000000203','market-delivery-browser','STANDARD','30000000-0000-4000-8000-000000000201','Wholesale','INR',20800,10,null,array['IN'],true);
insert into public.sourcing_price_tiers(offer_id,quantity,unit_price_minor)
values ('30000000-0000-4000-8000-000000000202',25,22000);
