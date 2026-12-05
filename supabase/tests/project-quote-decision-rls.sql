begin;

-- Run after the disposable journey browser seed.
select set_config('project_test.project','40000000-0000-4000-8000-000000000056',true);
select set_config('request.jwt.claim.sub',(select id::text from auth.users where email='buyer-a@stock.example.com'),true);
set local role authenticated;
select set_config('project_test.rfq',public.journey_action('submit_rfq',jsonb_build_object(
 'submission',current_setting('project_test.project'),'title','Basket project decision tests',
 'specifications',E'40 cm with loop handles\nSample quantity: 2','quantity',100,'unit','units','destination','Chennai','currency','INR',
 'businesses',jsonb_build_array('30000000-0000-4000-8000-000000000010','30000000-0000-4000-8000-000000000020')))::text,true);
select set_config('project_test.thread',(select id::text from public.journey_threads where rfq_id=current_setting('project_test.rfq')::uuid and business_id='30000000-0000-4000-8000-000000000010'),true);
select set_config('project_test.other',(select id::text from public.journey_threads where rfq_id=current_setting('project_test.rfq')::uuid and business_id='30000000-0000-4000-8000-000000000020'),true);
reset role;
select set_config('request.jwt.claim.sub',(select id::text from auth.users where email='seller-b@stock.example.com'),true);
set local role authenticated;
select public.journey_action('invite_reply',jsonb_build_object('id',current_setting('project_test.thread'),'state','accepted'));
select public.journey_action('invite_reply',jsonb_build_object('id',current_setting('project_test.other'),'state','accepted'));
select set_config('project_test.terms',jsonb_build_object(
 'currency','USD','unitMinor',1500,'moq',5,'production',2,'transit',1,'shipping',100,'tax',0,'duties',0,'other',0,
 'supported',true,'method','shipping','expires',now()+interval '5 days')::text,true);
select public.journey_action('submit_quote',current_setting('project_test.terms')::jsonb || jsonb_build_object('id',current_setting('project_test.thread')));
select public.journey_action('submit_quote',current_setting('project_test.terms')::jsonb || jsonb_build_object('id',current_setting('project_test.other')));
select set_config('project_test.payload',jsonb_build_object('project',current_setting('project_test.project'),
 'thread',current_setting('project_test.thread'),'revision',1,'name','Baskets','reason','Private buyer reason',
 'quote',(select latest_quote from public.journey_threads where id=current_setting('project_test.thread')::uuid))::text,true);

reset role;
select set_config('request.jwt.claim.sub',(select id::text from auth.users where email='buyer-a@stock.example.com'),true);
set local role authenticated;
do $$
declare input jsonb := current_setting('project_test.payload')::jsonb;
begin
  begin
    perform public.project_quote_decision('save',input || jsonb_build_object('reason',repeat('x',1001)));
    raise exception 'Long reason accepted';
  exception when raise_exception then if sqlerrm not like 'Enter a project name%' then raise; end if; end;
  begin
    perform public.project_quote_decision('save',input || jsonb_build_object('thread',current_setting('project_test.other')));
    raise exception 'Wrong quote and thread accepted';
  exception when raise_exception then if sqlerrm not like 'Quotation does not belong%' then raise; end if; end;
  perform public.project_quote_decision('save',input);
  perform public.project_quote_decision('save',input);
  if (select count(*) from public.journey_project_decisions where rfq_id=current_setting('project_test.rfq')::uuid and private_reason='Private buyer reason' and confirmed_at is null) <> 1 then
    raise exception 'Expected one persisted private draft';
  end if;
end $$;
reset role;

update public.journey_quote_revisions set expires_at=now()-interval '1 minute'
  where id=(current_setting('project_test.payload')::jsonb->>'quote')::uuid;
set local role authenticated;
do $$begin
  begin
    perform public.project_quote_decision('confirm',current_setting('project_test.payload')::jsonb);
    raise exception 'Expired quote confirmed';
  exception when raise_exception then if sqlerrm <> 'Quotation expired' then raise; end if; end;
end $$;
reset role;
update public.journey_quote_revisions set expires_at=now()+interval '5 days'
  where id=(current_setting('project_test.payload')::jsonb->>'quote')::uuid;

do $$
declare actor_email text;
begin
  foreach actor_email in array array['buyer-b@stock.example.com','seller-a@stock.example.com','seller-b@stock.example.com'] loop
    perform set_config('request.jwt.claim.sub',(select id::text from auth.users u where u.email=actor_email),true);
    set local role authenticated;
    if exists (select 1 from public.journey_project_decisions where rfq_id=current_setting('project_test.rfq')::uuid)
      or exists (select 1 from public.journey_events where thread_id=current_setting('project_test.thread')::uuid and kind='Quote selected')
    then raise exception 'Draft visible or supplier notified'; end if;
    begin
      perform public.project_quote_decision('save',current_setting('project_test.payload')::jsonb);
      raise exception 'Someone else updated the draft';
    exception when insufficient_privilege then null; end;
    reset role;
  end loop;
end $$;

set local role anon;
do $$begin
  begin
    perform private_reason from public.journey_project_decisions;
    raise exception 'Anonymous decision access';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

select set_config('request.jwt.claim.sub',(select id::text from auth.users where email='seller-b@stock.example.com'),true);
set local role authenticated;
select public.journey_action('submit_quote',current_setting('project_test.terms')::jsonb || jsonb_build_object('id',current_setting('project_test.thread'),'unitMinor',1700));
reset role;
select set_config('request.jwt.claim.sub',(select id::text from auth.users where email='buyer-a@stock.example.com'),true);
set local role authenticated;
do $$
declare input jsonb := current_setting('project_test.payload')::jsonb;
  revision_two uuid := (select latest_quote from public.journey_threads where id=current_setting('project_test.thread')::uuid);
begin
  begin
    perform public.project_quote_decision('confirm',input);
    raise exception 'Stale quote confirmed';
  exception when raise_exception then if sqlerrm not like 'Quotation was revised%' then raise; end if; end;
  if not exists (select 1 from public.journey_project_decisions where rfq_id=current_setting('project_test.rfq')::uuid and quote_revision=1 and confirmed_at is null)
    then raise exception 'Stale draft was lost'; end if;
  input := input || jsonb_build_object('quote',revision_two,'revision',2);
  perform public.project_quote_decision('save',input);
  perform public.project_quote_decision('confirm',input);
  perform public.project_quote_decision('confirm',input);
  begin
    perform public.journey_action('select_quote',jsonb_build_object('id',current_setting('project_test.other'),
      'quote',(select latest_quote from public.journey_threads where id=current_setting('project_test.other')::uuid)));
    raise exception 'Competing selection accepted';
  exception when raise_exception then if sqlerrm not like 'A preferred quotation is already selected%' then raise; end if; end;
end $$;
reset role;
select set_config('request.jwt.claim.sub',(select id::text from auth.users where email='seller-b@stock.example.com'),true);
set local role authenticated;
select public.journey_action('confirm_terms',jsonb_build_object('id',id,'quote',latest_quote,
  'reviewToken',public.review_quote_capacity(id,latest_quote)->>'token','confirmationKey',gen_random_uuid()))
from public.journey_threads where id=current_setting('project_test.thread')::uuid;
reset role;
select set_config('request.jwt.claim.sub',(select id::text from auth.users where email='buyer-a@stock.example.com'),true);
set local role authenticated;
do $$begin
  begin
    perform public.journey_action('create_order',jsonb_build_object('id',current_setting('project_test.thread'),
      'quote',(select latest_quote from public.journey_threads where id=current_setting('project_test.thread')::uuid)));
    raise exception 'Order bypassed sample approval';
  exception when raise_exception then if sqlerrm not like 'Approve the current sample%' then raise; end if; end;
end $$;
reset role;
do $$begin
  if (select count(*) from public.journey_events where thread_id=current_setting('project_test.thread')::uuid and kind='Quote selected') <> 1
    or (select count(*) from public.journey_project_decision_history where rfq_id=current_setting('project_test.rfq')::uuid) <> 1
  then raise exception 'Confirmation did not produce one event and one audit entry'; end if;
end $$;

rollback;
