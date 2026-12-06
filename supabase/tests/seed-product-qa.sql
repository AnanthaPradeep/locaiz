insert into public.sourcing_products(id,name,category_id,owner_business_id,publication_state)
values ('market-qa-browser','CI Chettinad Basket','market-handmade','30000000-0000-4000-8000-000000000201','published');
insert into public.sourcing_variants(product_id,id,name) values
 ('market-qa-browser','STANDARD','Standard'),('market-qa-browser','GIFT','Gift');
insert into public.sourcing_offers(id,product_id,variant_id,business_id,method,currency,unit_price_minor,minimum_quantity,published)
values ('30000000-0000-4000-8000-000000000211','market-qa-browser','STANDARD','30000000-0000-4000-8000-000000000201','Online retail','INR',10000,1,true),
 ('30000000-0000-4000-8000-000000000212','market-qa-browser','STANDARD','30000000-0000-4000-8000-000000000201','Wholesale','INR',9000,25,true);
