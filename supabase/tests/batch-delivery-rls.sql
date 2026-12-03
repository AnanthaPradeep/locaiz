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
 '{"requirement":{"quantity":100,"unit":"units","specifications":"12 cm handles"},"quote":{"currency":"INR","method":"shipping"},"totalMinor":100000}'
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
