do $$
declare
  buyer uuid := (select id from auth.users where email = 'buyer-attention@stock.example.com');
  seller uuid := (select id from auth.users where email = 'seller-b@stock.example.com');
  business uuid := '30000000-0000-4000-8000-000000000010';
  rfq uuid;
  thread uuid;
  quote uuid;
  order_key uuid;
  first_batch uuid;
  second_batch uuid;
  proposal uuid;
  approval uuid;
  batch_key uuid;
  number integer;
begin
  for number in 1..10 loop
    insert into public.journey_rfqs(buyer_id,submission,title,specifications,quantity,unit,destination,currency)
      values(buyer,gen_random_uuid(),'Attention fixture '||number,'Woven baskets',20,'units','Chennai','INR') returning id into rfq;
    insert into public.journey_threads(rfq_id,business_id,invite_state)
      values(rfq,business,'accepted') returning id into thread;
    insert into public.journey_quote_revisions(thread_id,revision,currency,unit_minor,moq,production_days,delivery_supported,method,custom_terms,expires_at,created_by)
      values(thread,1,'INR',1500,1,5,true,'shipping','',now()+interval '5 days',seller) returning id into quote;
    insert into public.journey_orders(thread_id,quote_id,buyer_id,business_id,terms,status)
      values(thread,quote,buyer,business,jsonb_build_object('requirement',jsonb_build_object('title','Attention fixture '||number,'quantity',20,'unit','units'),
        'quote',jsonb_build_object('currency','INR','method','shipping'),'totalMinor',30000),
        case when number in (1,2) then 'preparing' when number=10 then 'completed' else 'confirmed' end)
      returning id into order_key;
    if number in (1,2) then
      insert into public.journey_production_updates(order_id,revision,request_key,stage,completed_quantity,ready_date)
        values(order_key,1,gen_random_uuid(),'making',20,current_date+3);
      insert into public.journey_delivery_batches(order_id,batch_number,first_unit,last_unit,order_version,specification_version,schedule_version,specification,ready_date,note)
        values(order_key,1,1,10,0,0,0,'Woven baskets',current_date+3,'') returning id into first_batch;
      if number=1 then
        insert into public.journey_delivery_batches(order_id,batch_number,first_unit,last_unit,order_version,specification_version,schedule_version,specification,ready_date,note)
          values(order_key,2,11,20,0,0,0,'Woven baskets',current_date+3,'') returning id into second_batch;
      end if;
      foreach batch_key in array (case when number=1 then array[first_batch,second_batch] else array[first_batch] end) loop
        insert into public.journey_batch_events(batch_id,sequence,kind,actor,details)
          values(batch_key,1,'proposal',seller,jsonb_build_object('method','shipping','quantity',10,'destination','Chennai','date',current_date+3))
          returning id into proposal;
        if number=1 and batch_key=first_batch then
          insert into public.journey_batch_events(batch_id,sequence,kind,reference_id,actor,details)
            values(batch_key,2,'approve',proposal,buyer,'{}') returning id into approval;
          insert into public.journey_batch_events(batch_id,sequence,kind,reference_id,actor,details)
            values(batch_key,3,'handoff',approval,seller,jsonb_build_object('method','shipping','quantity',10,'destination','Chennai',
              'date',current_date+3,'carrier','CI carrier','tracking','CI-ATTENTION','estimatedDelivery',current_date+4));
        end if;
      end loop;
    end if;
  end loop;
end $$;
