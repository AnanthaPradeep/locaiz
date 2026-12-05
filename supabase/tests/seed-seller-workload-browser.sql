-- Dedicated connected-browser fixture. Data and memberships are disposable.
insert into public.sourcing_businesses(id,name,base_id,roles,trust_state,published)
values ('30000000-0000-4000-8000-000000000075','Workload Browser Maker','journey-browser-place',array['Artisan'],'verified',false);
insert into sourcing_private.members(business_id,user_id,member_role)
select '30000000-0000-4000-8000-000000000075', id,
  case when email = 'seller-b@stock.example.com' then 'owner' else 'catalogue' end
from auth.users where email in ('seller-b@stock.example.com','seller-a@stock.example.com');
insert into public.seller_capacity_groups(id,business_id,name,unit)
values ('30000000-0000-4000-8000-000000000076','30000000-0000-4000-8000-000000000075','CI Handmade Baskets','baskets'),
       ('30000000-0000-4000-8000-000000000077','30000000-0000-4000-8000-000000000075','CI Textiles','pieces');
insert into public.seller_weekly_capacities(business_id,group_id,week_start,capacity_units)
values ('30000000-0000-4000-8000-000000000075','30000000-0000-4000-8000-000000000076',date_trunc('week',current_date)::date,60),
       ('30000000-0000-4000-8000-000000000075','30000000-0000-4000-8000-000000000076',date_trunc('week',current_date)::date+7,60);

do $$
declare
  buyer uuid := (select id from auth.users where email='buyer-b@stock.example.com');
  seller uuid := (select id from auth.users where email='seller-b@stock.example.com');
  business constant uuid := '30000000-0000-4000-8000-000000000075';
  group_key constant uuid := '30000000-0000-4000-8000-000000000076';
  rfq uuid;
  thread uuid;
  quote_key uuid;
  order_key uuid;
begin
  insert into public.journey_rfqs(buyer_id,submission,title,specifications,quantity,unit,destination,currency)
    values (buyer,gen_random_uuid(),'CI Confirmed Basket Order','Natural weave',65,'units','Chennai','INR') returning id into rfq;
  insert into public.journey_threads(rfq_id,business_id,invite_state)
    values (rfq,business,'accepted') returning id into thread;
  insert into public.journey_quote_revisions(thread_id,revision,currency,unit_minor,moq,production_days,delivery_supported,method,custom_terms,expires_at,created_by)
    values (thread,1,'INR',1500,1,5,true,'shipping','',now()+interval '5 days',seller) returning id into quote_key;
  insert into public.journey_orders(thread_id,quote_id,buyer_id,business_id,terms,status)
    values (thread,quote_key,buyer,business,'{"requirement":{"title":"CI Confirmed Basket Order","quantity":65,"unit":"units"},"quote":{"currency":"INR","method":"shipping"},"appliedUnitMinor":1500,"totalMinor":97500}','preparing') returning id into order_key;
  insert into public.journey_production_updates(order_id,revision,request_key,stage,completed_quantity,ready_date)
    values (order_key,1,gen_random_uuid(),'making',20,current_date);
  insert into public.journey_delivery_batches(order_id,batch_number,first_unit,last_unit,order_version,specification_version,schedule_version,specification,ready_date,note)
    values (order_key,1,1,20,0,0,0,'Natural weave',current_date,'');
  insert into public.seller_order_capacity_allocations(business_id,group_id,order_id,first_unit,last_unit)
    values (business,group_key,order_key,1,65);

  insert into public.journey_rfqs(buyer_id,submission,title,specifications,quantity,unit,destination,currency)
    values (buyer,gen_random_uuid(),'CI Capacity Preview Enquiry','Natural weave',30,'units','Chennai','INR') returning id into rfq;
  insert into public.journey_threads(id,rfq_id,business_id,invite_state)
    values ('30000000-0000-4000-8000-000000000078',rfq,business,'accepted');
end $$;

begin;
select set_config('workload.owner',(select id::text from auth.users where email='seller-b@stock.example.com'),true);
select set_config('workload.catalogue',(select id::text from auth.users where email='seller-a@stock.example.com'),true);
select set_config('workload.buyer',(select id::text from auth.users where email='buyer-b@stock.example.com'),true);
set local role authenticated;
do $$
declare business constant uuid := '30000000-0000-4000-8000-000000000075';
begin
  perform set_config('request.jwt.claim.sub',current_setting('workload.buyer'),true);
  if exists (select 1 from public.seller_capacity_groups where business_id=business)
    or exists (select 1 from public.seller_weekly_capacities where business_id=business)
    or exists (select 1 from public.seller_order_capacity_allocations where business_id=business)
    then raise exception 'Buyer can read seller operations'; end if;
  perform set_config('request.jwt.claim.sub',current_setting('workload.catalogue'),true);
  if (select count(*) from public.seller_capacity_groups where business_id=business) <> 2 then
    raise exception 'Authorised catalogue member cannot read groups'; end if;
  update public.seller_weekly_capacities set capacity_units=1 where business_id=business;
  if found then raise exception 'Catalogue member can change weekly capacity'; end if;
  perform set_config('request.jwt.claim.sub',current_setting('workload.owner'),true);
  begin
    insert into public.seller_weekly_capacities(business_id,group_id,week_start,capacity_units)
      values (business,'30000000-0000-4000-8000-000000000076',date_trunc('week',current_date)::date+1,1);
    raise exception 'Non-Monday capacity accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.seller_product_capacity_groups(business_id,group_id,product_id)
      values (business,'30000000-0000-4000-8000-000000000076','market-regional-browser');
    raise exception 'Foreign product mapping accepted';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;
