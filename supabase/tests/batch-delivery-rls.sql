begin;
insert into public.journey_rfqs(id,buyer_id,submission,title,specifications,quantity,unit,destination,currency)
 select '89000000-0000-4000-8000-000000000001',id,gen_random_uuid(),'Batch baskets','12 cm handles',100,'units','Chennai','INR'
 from auth.users where email='buyer-a@stock.example.com';
insert into public.journey_threads(id,rfq_id,business_id,invite_state)
 values('89000000-0000-4000-8000-000000000002','89000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000010','accepted');
insert into public.journey_quote_revisions(id,thread_id,revision,currency,unit_minor,moq,production_days,delivery_supported,method,custom_terms,expires_at,created_by)
 select '89000000-0000-4000-8000-000000000003','89000000-0000-4000-8000-000000000002',1,'INR',1000,1,5,true,'shipping','',now()+interval '10 days',id
 from auth.users where email='seller-b@stock.example.com';
insert into public.journey_orders(id,thread_id,quote_id,buyer_id,business_id,terms)
 select '89000000-0000-4000-8000-000000000004','89000000-0000-4000-8000-000000000002',
 '89000000-0000-4000-8000-000000000003',id,'30000000-0000-4000-8000-000000000010',
 jsonb_build_object('requirement',jsonb_build_object('quantity',100,'unit','units','specifications','12 cm handles','deadline',current_date+9),
   'quote',jsonb_build_object('currency','INR','method','shipping','transit_days',2),'totalMinor',100000)
 from auth.users where email='buyer-a@stock.example.com';

select set_config('batch.thread','89000000-0000-4000-8000-000000000002',true);
select set_config('batch.order','89000000-0000-4000-8000-000000000004',true);
select set_config('batch.seller',(select id::text from auth.users where email='seller-b@stock.example.com'),true);
select set_config('batch.buyer',(select id::text from auth.users where email='buyer-a@stock.example.com'),true);
select set_config('batch.other',(select id::text from auth.users where email='buyer-b@stock.example.com'),true);
set local role authenticated;

do $$
declare
  thread uuid := current_setting('batch.thread')::uuid;
  order_key uuid := current_setting('batch.order')::uuid;
  base jsonb := jsonb_build_object('thread',thread);
  input jsonb;
  first_batch uuid;
  second_batch uuid;
  proposal uuid;
  refreshed uuid;
  accepted uuid;
  handoff uuid;
  receipt uuid;
  replacement uuid;
  schedule_request uuid;
  schedule_proposal uuid;
  snapshot jsonb;
  iteration integer;
begin
  perform set_config('request.jwt.claim.sub',current_setting('batch.seller'),true);
  perform public.journey_record_production(base || jsonb_build_object(
    'requestKey',gen_random_uuid(),'expectedRevision',0,'stage','making','completed',60,'readyDate',current_date+5));
  input := base || jsonb_build_object('requestKey',gen_random_uuid(),'first',1,'quantity',60,
    'version',0,'completed',60,'readyDate',current_date+3);
  first_batch := public.journey_batch_delivery('pack',input);
  if public.journey_batch_delivery('pack',input) <> first_batch then raise exception 'Packing replay changed identity'; end if;
  begin
    perform public.journey_batch_delivery('pack',input || '{"quantity":59}');
    raise exception 'Changed replay succeeded';
  exception when raise_exception then if sqlerrm <> 'This request key was used with different details' then raise; end if; end;
  begin
    perform public.journey_batch_delivery('pack',input || jsonb_build_object('requestKey',gen_random_uuid(),'first',60,'quantity',1));
    raise exception 'Overlapping allocation succeeded';
  exception when raise_exception then if sqlerrm <> 'Every unit must be completed and available to pack' then raise; end if; end;
  begin
    perform public.journey_batch_delivery('pack',input || jsonb_build_object('requestKey',gen_random_uuid(),'first',61,'quantity',1));
    raise exception 'Unfinished allocation succeeded';
  exception when raise_exception then if sqlerrm <> 'Every unit must be completed and available to pack' then raise; end if; end;

  -- Roll back just this schedule scenario to keep the delivery regression intact.
  begin
    snapshot:=base||jsonb_build_object('requestKey',gen_random_uuid(),'first',61,'last',100,'readyDate',current_date+12,
      'reason','Weaving material delayed','expectedProduction',1,'expectedOrderVersion',0,'expectedOrderStatus','preparing');
    schedule_request:=public.journey_order_change('propose_schedule',snapshot);
    if public.journey_order_change('propose_schedule',snapshot)<>schedule_request then raise exception 'Schedule replay changed request'; end if;
    if exists (select 1 from public.journey_order_amendments where order_id=order_key) then raise exception 'Pending proposal changed agreed terms'; end if;
    if not exists(select 1 from jsonb_array_elements(public.seller_workload_allocations('30000000-0000-4000-8000-000000000010')) j
      where j->>'orderId'=order_key::text and (j->>'pending')::integer=40 and (j->>'readyDate')::date=current_date+5)
      then raise exception 'Pending workload moved before approval'; end if;
    begin
      perform public.journey_order_change('propose_schedule',snapshot||jsonb_build_object('requestKey',gen_random_uuid()));
      raise exception 'Overlapping request succeeded';
    exception when raise_exception then if sqlerrm<>'This order already has an open change request' then raise; end if; end;
    perform public.journey_record_production(base||jsonb_build_object('requestKey',gen_random_uuid(),
      'expectedRevision',1,'stage','making','completed',80,'readyDate',current_date+5));
    perform public.journey_batch_delivery('pack',base||jsonb_build_object('requestKey',gen_random_uuid(),
      'first',61,'quantity',20,'version',0,'completed',80,'readyDate',current_date+5));
    select id into schedule_proposal from public.journey_order_change_proposals where request_id=schedule_request and revision=1;
    input:=base||jsonb_build_object('requestKey',gen_random_uuid(),'request',schedule_request,'proposal',schedule_proposal,'revision',1);
    perform set_config('request.jwt.claim.sub',current_setting('batch.other'),true);
    if public.buyer_delivery_plans(null,order_key)<>'[]'::jsonb then raise exception 'Other buyer could read delivery plan'; end if;
    begin
      perform public.journey_order_change('accept',input);
      raise exception 'Other buyer accepted a private schedule';
    exception when insufficient_privilege then null; end;
    perform set_config('request.jwt.claim.sub',current_setting('batch.buyer'),true);
    begin
      perform public.journey_order_change('accept',input);
      raise exception 'Stale schedule accepted';
    exception when raise_exception then if sqlerrm<>'Production or order status changed. Ask the maker for a revised schedule.' then raise; end if; end;
    perform public.journey_order_change('clarify',input||jsonb_build_object('requestKey',gen_random_uuid(),'reason','What about packed units?'));
    perform set_config('request.jwt.claim.sub',current_setting('batch.seller'),true);
    schedule_proposal:=public.journey_order_change('revise_schedule',snapshot||jsonb_build_object('requestKey',gen_random_uuid(),
      'request',schedule_request,'first',81,'expectedProduction',2));
    perform set_config('request.jwt.claim.sub',current_setting('batch.buyer'),true);
    input:=input||jsonb_build_object('requestKey',gen_random_uuid(),'proposal',schedule_proposal,'revision',2);
    accepted:=public.journey_order_change('accept',input);
    if public.journey_order_change('accept',input)<>accepted then raise exception 'Acceptance replay created a new amendment'; end if;
    if (select count(*) from public.journey_events where thread_id=thread and kind='Delivery deadline risk'
      and (delivery_risk->>'quantity')::int=20)<>1 then raise exception 'Expected a single alert for the delayed 20 units'; end if;
    if not exists(select 1 from jsonb_array_elements(public.buyer_delivery_plans(null,order_key)->0->'rows') row_data
      where row_data->>'risk'='risk' and (row_data->>'first_unit')::int=81 and (row_data->>'eta')::date=current_date+14)
      then raise exception 'Expected accepted schedule to change the 20-unit arrival estimate'; end if;
    if not exists(select 1 from public.journey_order_amendments where id=accepted and first_unit=81 and last_unit=100
      and effective_quantity=100 and schedule_only and cost_delta_minor=0 and specification='' and ready_date=current_date+12)
      then raise exception 'Accepted schedule did not preserve the agreed terms'; end if;
    if not exists(select 1 from public.journey_delivery_batches where id=first_batch and first_unit=1 and last_unit=60
      and ready_date=current_date+3 and schedule_version=0) then raise exception 'Packed batch snapshot changed'; end if;
    perform set_config('request.jwt.claim.sub',current_setting('batch.seller'),true);
    if not exists(select 1 from jsonb_array_elements(public.seller_workload_allocations('30000000-0000-4000-8000-000000000010')) j
      where j->>'orderId'=order_key::text and (j->>'pending')::integer=20 and (j->>'readyDate')::date=current_date+12)
      then raise exception 'Accepted schedule did not move remaining workload'; end if;
    raise exception 'Schedule scenario complete';
  exception when raise_exception then if sqlerrm<>'Schedule scenario complete' then raise; end if; end;

  for iteration in 1..2 loop
    perform set_config('request.jwt.claim.sub',current_setting('batch.seller'),true);
    if iteration = 2 then
      perform public.journey_record_production(jsonb_build_object('thread',thread,'requestKey',gen_random_uuid(),
        'expectedRevision',1,'stage','making','completed',100,'readyDate',current_date+5));
      second_batch := public.journey_batch_delivery('pack',jsonb_build_object('thread',thread,'requestKey',gen_random_uuid(),
        'first',61,'quantity',40,'version',0,'completed',100,'readyDate',current_date+5));
    end if;
    base := jsonb_build_object('thread',thread,'batch',case when iteration = 1 then first_batch else second_batch end);
    input := base || jsonb_build_object('requestKey',gen_random_uuid(),'date',current_date+3,'destination','Chennai');
    proposal := public.journey_batch_delivery('proposal',input);
    begin
      perform public.journey_batch_delivery('handoff',base || jsonb_build_object('requestKey',gen_random_uuid(),'reference',proposal));
      raise exception 'Unapproved handoff succeeded';
    exception when raise_exception then if sqlerrm <> 'Buyer approval required before handoff' then raise; end if; end;
    refreshed := public.journey_batch_delivery('proposal',input || jsonb_build_object('requestKey',gen_random_uuid(),'reference',proposal,'date',current_date+4));
    perform set_config('request.jwt.claim.sub',current_setting('batch.other'),true);
    if exists (select 1 from public.journey_delivery_batches where id=first_batch) or
      exists (select 1 from public.journey_batch_events where id=refreshed) then raise exception 'Other buyer saw private batches'; end if;
    begin
      perform public.journey_batch_delivery('approve',base || jsonb_build_object('requestKey',gen_random_uuid(),'reference',refreshed));
      raise exception 'Other buyer approved delivery';
    exception when insufficient_privilege then null; end;
    perform set_config('request.jwt.claim.sub',current_setting('batch.buyer'),true);
    begin
      perform public.journey_batch_delivery('approve',base || jsonb_build_object('requestKey',gen_random_uuid(),'reference',proposal));
      raise exception 'Superseded approval succeeded';
    exception when raise_exception then if sqlerrm <> 'Batch changed. Review the latest details.' then raise; end if; end;
    accepted := public.journey_batch_delivery('approve',base || jsonb_build_object('requestKey',gen_random_uuid(),'reference',refreshed));
    perform set_config('request.jwt.claim.sub',current_setting('batch.seller'),true);
    handoff := public.journey_batch_delivery('handoff',base || jsonb_build_object('requestKey',gen_random_uuid(),
      'reference',accepted,'carrier','CI test carrier','tracking','test-batch-'||iteration,'estimatedDelivery',current_date+5));
    perform set_config('request.jwt.claim.sub',current_setting('batch.buyer'),true);
    input := base || jsonb_build_object('requestKey',gen_random_uuid(),'reference',handoff,'quantity',case when iteration=1 then 58 else 40 end);
    receipt := public.journey_batch_delivery('receipt',input);
    if public.journey_batch_delivery('receipt',input) <> receipt then raise exception 'Receipt replay changed identity'; end if;
    if iteration=1 then
      if (select status from public.journey_orders where id=order_key) <> 'preparing' then raise exception 'Order closed after first receipt'; end if;
      perform set_config('request.jwt.claim.sub',current_setting('batch.seller'),true);
      replacement := public.journey_batch_delivery('replacement',base || jsonb_build_object(
        'requestKey',gen_random_uuid(),'reference',receipt,'quantity',2,'date',current_date+7));
      perform set_config('request.jwt.claim.sub',current_setting('batch.buyer'),true);
      accepted := public.journey_batch_delivery('accept_replacement',base || jsonb_build_object('requestKey',gen_random_uuid(),'reference',replacement));
      perform public.journey_batch_delivery('replacement_receipt',base || jsonb_build_object('requestKey',gen_random_uuid(),'reference',accepted,'quantity',2));
      if (select status from public.journey_orders where id=order_key) <> 'preparing' then raise exception 'Replacement closed unfinished order'; end if;
    end if;
  end loop;
  if (select status from public.journey_orders where id=order_key) <> 'completed' then raise exception 'Fully received order stayed open'; end if;
end $$;
rollback;
