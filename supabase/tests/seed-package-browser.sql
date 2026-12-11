insert into public.sourcing_products(id,name,category_id,owner_business_id,publication_state)
values ('market-package-browser','CI USB-C Hub','market-handmade','30000000-0000-4000-8000-000000000201','published'),
 ('market-package-charger','CI Compatible Charger','market-handmade','30000000-0000-4000-8000-000000000201','published');
insert into public.sourcing_variants(product_id,id,name) values
 ('market-package-browser','STANDARD','Standard'),('market-package-browser','DESK','Desk Kit'),('market-package-browser','BARE','Bare'),
 ('market-package-charger','STD','Standard');
insert into public.sourcing_offers(id,product_id,variant_id,business_id,method,currency,unit_price_minor,minimum_quantity,published)
values ('30000000-0000-4000-8000-000000000221','market-package-browser','STANDARD','30000000-0000-4000-8000-000000000201','Online retail','INR',189900,1,true),
 ('30000000-0000-4000-8000-000000000222','market-package-browser','STANDARD','30000000-0000-4000-8000-000000000201','Wholesale','INR',169900,20,true);
