begin;
-- Private disposable fixture, using the already seeded journey maker.
insert into public.journey_rfqs(id,buyer_id,submission,title,specifications,quantity,unit,destination,currency)
 select '88000000-0000-4000-8000-000000000001',id,gen_random_uuid(),'Change request baskets','12 cm handles',100,'units','Chennai','INR'
 from auth.users where email='buyer-a@stock.example.com';
insert into public.journey_threads(id,rfq_id,business_id,invite_state)
 values('88000000-0000-4000-8000-000000000002','88000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000010','accepted');
insert into public.journey_quote_revisions(id,thread_id,revision,currency,unit_minor,moq,production_days,delivery_supported,method,custom_terms,expires_at,created_by)
 select '88000000-0000-4000-8000-000000000003','88000000-0000-4000-8000-000000000002',1,'INR',1000,1,5,true,'shipping','',now()+interval '10 days',id
 from auth.users where email='seller-b@stock.example.com';
insert into public.journey_orders(id,thread_id,quote_id,buyer_id,business_id,terms)
 select '88000000-0000-4000-8000-000000000004','88000000-0000-4000-8000-000000000002',
 '88000000-0000-4000-8000-000000000003',id,'30000000-0000-4000-8000-000000000010',
 '{"requirement":{"quantity":100,"unit":"units","specifications":"12 cm handles"},"quote":{"currency":"INR","method":"shipping","production_days":5},"totalMinor":100000}'
 from auth.users where email='buyer-a@stock.example.com';

select set_config('change.thread','88000000-0000-4000-8000-000000000002',true);
select set_config('change.order','88000000-0000-4000-8000-000000000004',true);
select set_config('request.jwt.claim.sub',(select id::text from auth.users where email='seller-b@stock.example.com'),true);
set local role authenticated;
select public.journey_record_production(jsonb_build_object('thread',current_setting('change.thread'),
 'requestKey',gen_random_uuid(),'expectedRevision',0,'stage','making','completed',60,'readyDate',current_date+5));
reset role;

select set_config('request.jwt.claim.sub',(select id::text from auth.users where email='buyer-a@stock.example.com'),true);
set local role authenticated;
select set_config('change.submit',jsonb_build_object('thread',current_setting('change.thread'),'requestKey',gen_random_uuid(),
 'type','specification','affected',40,'specification','15 cm handles','reason','Buyer needs longer handles')::text,true);
select set_config('change.request',public.journey_order_change('request',current_setting('change.submit')::jsonb)::text,true);
do $$begin
  if public.journey_order_change('request',current_setting('change.submit')::jsonb)::text <> current_setting('change.request')
  then raise exception 'Request retry changed identity'; end if;
  begin
    perform public.journey_order_change('request',current_setting('change.submit')::jsonb || jsonb_build_object('requestKey',gen_random_uuid()));
    raise exception 'Second open request accepted';
  exception when raise_exception then if sqlerrm <> 'This order already has an open change request' then raise; end if; end;
end $$;
reset role;

select set_config('request.jwt.claim.sub',(select id::text from auth.users where email='buyer-b@stock.example.com'),true);
set local role authenticated;
do $$begin
  if exists(select 1 from public.journey_order_change_requests where id=current_setting('change.request')::uuid)
  then raise exception 'Other buyer sees private request'; end if;
  begin
    perform public.journey_order_change('request',current_setting('change.submit')::jsonb);
    raise exception 'Other buyer reused request';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

select set_config('request.jwt.claim.sub',(select id::text from auth.users where email='seller-b@stock.example.com'),true);
set local role authenticated;
select set_config('change.propose',jsonb_build_object('thread',current_setting('change.thread'),'request',current_setting('change.request'),
 'requestKey',gen_random_uuid(),'affected',40,'specification','15 cm handles','readyDate',current_date+7,
 'delta',900,'charges','pending','notes','Extra handle work','expectedProduction',1,'expectedOrderVersion',0,'expectedOrderStatus','preparing')::text,true);
select set_config('change.quote',public.journey_order_change('propose',current_setting('change.propose')::jsonb)::text,true);
do $$begin
  begin
    perform public.journey_order_change('accept',jsonb_build_object('thread',current_setting('change.thread'),
      'request',current_setting('change.request'),'proposal',current_setting('change.quote'),'revision',1,'requestKey',gen_random_uuid()));
    raise exception 'Maker approved the buyer decision';
  exception when insufficient_privilege then null; end;
end $$;
select public.journey_record_production(jsonb_build_object('thread',current_setting('change.thread'),
 'requestKey',gen_random_uuid(),'expectedRevision',1,'stage','making','completed',70,'readyDate',current_date+5));
reset role;

select set_config('request.jwt.claim.sub',(select id::text from auth.users where email='buyer-a@stock.example.com'),true);
set local role authenticated;
do $$begin
  begin
    perform public.journey_order_change('propose',current_setting('change.propose')::jsonb);
    raise exception 'Buyer forged a maker proposal';
  exception when insufficient_privilege then null; end;
  begin
    perform public.journey_order_change('accept',jsonb_build_object('thread',current_setting('change.thread'),
      'request',current_setting('change.request'),'proposal',current_setting('change.quote'),'revision',1,'requestKey',gen_random_uuid()));
    raise exception 'Stale acceptance allowed';
  exception when raise_exception then if sqlerrm not like 'Production or order status changed%' then raise; end if; end;
  if exists(select 1 from public.journey_order_amendments where order_id=current_setting('change.order')::uuid)
  then raise exception 'Stale acceptance mutated order'; end if;
end $$;
reset role;

select set_config('request.jwt.claim.sub',(select id::text from auth.users where email='seller-b@stock.example.com'),true);
set local role authenticated;
select set_config('change.quote',public.journey_order_change('propose',current_setting('change.propose')::jsonb ||
 jsonb_build_object('requestKey',gen_random_uuid(),'affected',30,'expectedProduction',2))::text,true);
reset role;
select set_config('request.jwt.claim.sub',(select id::text from auth.users where email='buyer-a@stock.example.com'),true);
set local role authenticated;
select set_config('change.accept',jsonb_build_object('thread',current_setting('change.thread'),'request',current_setting('change.request'),
 'proposal',current_setting('change.quote'),'revision',2,'requestKey',gen_random_uuid())::text,true);
do $$
declare change_id uuid;
begin
  change_id:=public.journey_order_change('accept',current_setting('change.accept')::jsonb);
  if public.journey_order_change('accept',current_setting('change.accept')::jsonb)<>change_id
    or (select count(*) from public.journey_order_amendments where order_id=current_setting('change.order')::uuid)<>1
  then raise exception 'Acceptance retry duplicated amendment'; end if;
  if not exists(select 1 from public.journey_order_amendments where id=change_id and first_unit=71 and last_unit=100
    and effective_quantity=100 and completed_at_acceptance=70 and cost_delta_minor=900 and currency='INR')
  then raise exception 'Amendment did not isolate the unfinished range'; end if;
  if (select terms #>> '{requirement,specifications}' from public.journey_orders where id=current_setting('change.order')::uuid)<>'12 cm handles'
  then raise exception 'Amendment rewrote the order snapshot'; end if;
  begin
    update public.journey_order_amendments set cost_delta_minor=0 where id=change_id;
    raise exception 'Buyer rewrote an accepted amendment';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- Increase the total with an explicit specification for the full unfinished allocation.
select set_config('request.jwt.claim.sub',(select id::text from auth.users where email='buyer-a@stock.example.com'),true);
set local role authenticated;
select set_config('change.request2',public.journey_order_change('request',jsonb_build_object('thread',current_setting('change.thread'),
 'requestKey',gen_random_uuid(),'type','quantity','affected',30,'target',120,'specification','15 cm handles','reason','Expand this order'))::text,true);
reset role;
select set_config('request.jwt.claim.sub',(select id::text from auth.users where email='seller-b@stock.example.com'),true);
set local role authenticated;
select set_config('change.quote2',public.journey_order_change('propose',current_setting('change.propose')::jsonb || jsonb_build_object(
 'request',current_setting('change.request2'),'requestKey',gen_random_uuid(),'affected',30,'target',120,'expectedProduction',2,'expectedOrderVersion',1))::text,true);
reset role;
select set_config('request.jwt.claim.sub',(select id::text from auth.users where email='buyer-a@stock.example.com'),true);
set local role authenticated;
select public.journey_order_change('accept',jsonb_build_object('thread',current_setting('change.thread'),
 'request',current_setting('change.request2'),'proposal',current_setting('change.quote2'),'revision',1,'requestKey',gen_random_uuid()));
reset role;

-- Exercise a valid reduction and restore the increased fixture before handoff.
savepoint decrease_fixture;
set local role authenticated;
do $$begin
  begin
    perform public.journey_order_change('request',jsonb_build_object('thread',current_setting('change.thread'),
      'requestKey',gen_random_uuid(),'type','quantity','affected',50,'target',69,'specification','15 cm handles','reason','Reduce this order'));
    raise exception 'Reduction below completed quantity accepted';
  exception when raise_exception then if sqlerrm not like 'A total quantity change must%' then raise; end if; end;
end $$;
select set_config('change.request3',public.journey_order_change('request',jsonb_build_object('thread',current_setting('change.thread'),
 'requestKey',gen_random_uuid(),'type','quantity','affected',50,'target',90,'specification','15 cm handles','reason','Reduce this order'))::text,true);
reset role;
select set_config('request.jwt.claim.sub',(select id::text from auth.users where email='seller-b@stock.example.com'),true);
set local role authenticated;
select set_config('change.quote3',public.journey_order_change('propose',current_setting('change.propose')::jsonb || jsonb_build_object(
 'request',current_setting('change.request3'),'requestKey',gen_random_uuid(),'affected',50,'target',90,'delta',-1000,
 'expectedProduction',2,'expectedOrderVersion',2))::text,true);
reset role;
select set_config('request.jwt.claim.sub',(select id::text from auth.users where email='buyer-a@stock.example.com'),true);
set local role authenticated;
select public.journey_order_change('accept',jsonb_build_object('thread',current_setting('change.thread'),
 'request',current_setting('change.request3'),'proposal',current_setting('change.quote3'),'revision',1,'requestKey',gen_random_uuid()));
do $$begin
  if not exists(select 1 from public.journey_order_amendments where request_id=current_setting('change.request3')::uuid
    and effective_quantity=90 and first_unit=71 and last_unit=90 and completed_at_acceptance=70 and cost_delta_minor=-1000)
  then raise exception 'Reduction did not preserve completed production'; end if;
end $$;
reset role;
rollback to decrease_fixture;

select set_config('request.jwt.claim.sub',(select id::text from auth.users where email='seller-b@stock.example.com'),true);
set local role authenticated;
do $$begin
  begin
    perform public.journey_record_production(jsonb_build_object('thread',current_setting('change.thread'),
      'requestKey',gen_random_uuid(),'expectedRevision',2,'expectedOrderVersion',2,'stage','quality_check','completed',100,'readyDate',current_date+5));
    raise exception 'Original quantity allowed premature quality check';
  exception when raise_exception then if sqlerrm not like 'Complete the full order quantity%' then raise; end if; end;
end $$;
select public.journey_record_production(jsonb_build_object('thread',current_setting('change.thread'),
 'requestKey',gen_random_uuid(),'expectedRevision',2,'expectedOrderVersion',2,'stage','quality_check','completed',120,'readyDate',current_date+5));
select public.journey_record_production(jsonb_build_object('thread',current_setting('change.thread'),
 'requestKey',gen_random_uuid(),'expectedRevision',3,'expectedOrderVersion',2,'stage','packed','completed',120,'readyDate',current_date+5));
select public.journey_order_delivery('handoff',jsonb_build_object('thread',current_setting('change.thread'),'requestKey',gen_random_uuid(),
 'carrier','Test carrier','tracking','TEST-CHANGE-120','estimatedDelivery',current_date+9));
do $$begin
  if (select ordered_quantity from public.journey_order_handoffs where order_id=current_setting('change.order')::uuid)<>120
  then raise exception 'Handoff failed to use amended total'; end if;
end $$;
reset role;
select set_config('request.jwt.claim.sub',(select id::text from auth.users where email='buyer-a@stock.example.com'),true);
set local role authenticated;
do $$begin
  begin
    perform public.journey_order_change('request',current_setting('change.submit')::jsonb || jsonb_build_object('requestKey',gen_random_uuid()));
    raise exception 'Dispatched order accepted production change';
  exception when raise_exception then if sqlerrm not like 'This order is closed to changes%' then raise; end if; end;
end $$;
reset role;
rollback;
