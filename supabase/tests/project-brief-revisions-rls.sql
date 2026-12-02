begin;
select set_config('brief_test.project','43000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claim.sub',(select id::text from auth.users where email='buyer-a@stock.example.com'),true);
set local role authenticated;
select set_config('brief_test.rfq',public.journey_action('submit_rfq',jsonb_build_object(
 'submission',current_setting('brief_test.project'),'title','Baskets','specifications','40 cm',
 'quantity',100,'unit','units','destination','Chennai','currency','INR','sharedBrief',true,
 'businesses',jsonb_build_array('30000000-0000-4000-8000-000000000010','30000000-0000-4000-8000-000000000020')))::text,true);
select set_config('brief_test.a',(select id::text from public.journey_threads where rfq_id=current_setting('brief_test.rfq')::uuid and business_id='30000000-0000-4000-8000-000000000010'),true);
select set_config('brief_test.b',(select id::text from public.journey_threads where rfq_id=current_setting('brief_test.rfq')::uuid and business_id='30000000-0000-4000-8000-000000000020'),true);
select set_config('brief_test.v1',(select id::text from public.journey_brief_revisions where rfq_id=current_setting('brief_test.rfq')::uuid),true);
select set_config('brief_test.publish',jsonb_build_object('project',current_setting('brief_test.project'),'version',1,
 'requestKey','43000000-0000-4000-8000-000000000002',
 'brief',(select brief || '{"specifications":"45 cm"}'::jsonb from public.journey_brief_revisions where id=current_setting('brief_test.v1')::uuid))::text,true);
select public.project_brief_action('save',current_setting('brief_test.publish')::jsonb);
reset role;

select set_config('request.jwt.claim.sub',(select id::text from auth.users where email='seller-b@stock.example.com'),true);
set local role authenticated;
do $$begin
  if exists(select 1 from public.journey_brief_drafts where rfq_id=current_setting('brief_test.rfq')::uuid)
  then raise exception 'Maker can read the buyer draft'; end if;
  if exists(select 1 from public.journey_events where thread_id=current_setting('brief_test.a')::uuid and kind='Buyer updated the project brief')
  then raise exception 'Saving notified the maker'; end if;
  begin
    perform public.project_brief_action('publish',current_setting('brief_test.publish')::jsonb);
    raise exception 'Maker published the buyer brief';
  exception when insufficient_privilege then null; end;
end $$;
select public.journey_action('invite_reply',jsonb_build_object('id',current_setting('brief_test.a'),'state','accepted'));
select public.journey_action('invite_reply',jsonb_build_object('id',current_setting('brief_test.b'),'state','accepted'));
select set_config('brief_test.terms',jsonb_build_object('currency','USD','unitMinor',3000,'moq',5,'production',3,
 'method','pickup','supported',true,'shipping',0,'tax',0,'duties',0,'other',0,'expires',now()+interval '5 days')::text,true);
do $$begin
  begin
    perform public.journey_action('submit_quote',current_setting('brief_test.terms')::jsonb || jsonb_build_object('id',current_setting('brief_test.a'),'briefRevision',current_setting('brief_test.v1')));
    raise exception 'Quotation accepted before acknowledgement';
  exception when raise_exception then if sqlerrm not like 'Acknowledge the current brief%' then raise; end if; end;
end $$;
select public.project_brief_action('acknowledge',jsonb_build_object('thread',current_setting('brief_test.a'),'revision',current_setting('brief_test.v1')));
select public.journey_action('submit_quote',current_setting('brief_test.terms')::jsonb || jsonb_build_object('id',current_setting('brief_test.a'),'briefRevision',current_setting('brief_test.v1')));
select set_config('brief_test.old_quote',(select latest_quote::text from public.journey_threads where id=current_setting('brief_test.a')::uuid),true);
reset role;

select set_config('request.jwt.claim.sub',(select id::text from auth.users where email='buyer-b@stock.example.com'),true);
set local role authenticated;
do $$begin
  if exists(select 1 from public.journey_brief_revisions where rfq_id=current_setting('brief_test.rfq')::uuid)
  then raise exception 'Another buyer can read the brief'; end if;
  begin
    perform public.project_brief_action('publish',current_setting('brief_test.publish')::jsonb);
    raise exception 'Another buyer published the brief';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

select set_config('request.jwt.claim.sub',(select id::text from auth.users where email='buyer-a@stock.example.com'),true);
set local role authenticated;
select public.project_quote_decision('save',jsonb_build_object('project',current_setting('brief_test.project'),'name','Test project',
 'thread',current_setting('brief_test.a'),'quote',current_setting('brief_test.old_quote'),'revision',1,'reason','Private note'));
select set_config('brief_test.v2',public.project_brief_action('publish',current_setting('brief_test.publish')::jsonb)::text,true);
do $$
declare input jsonb := current_setting('brief_test.publish')::jsonb;
begin
  if public.project_brief_action('publish',input) <> current_setting('brief_test.v2')::uuid
  then raise exception 'Retry returned a different revision'; end if;
  if (select count(*) from public.journey_brief_revisions where rfq_id=current_setting('brief_test.rfq')::uuid) <> 2
  then raise exception 'Duplicate or missing versions'; end if;
  begin
    perform public.project_brief_action('publish',jsonb_set(input,'{brief,quantity}','200'));
    raise exception 'Reused key accepted with changed payload';
  exception when raise_exception then if sqlerrm not like 'Publication request key already used%' then raise; end if; end;
  begin
    perform public.project_brief_action('publish',input || jsonb_build_object('requestKey',gen_random_uuid()));
    raise exception 'Stale publication accepted';
  exception when raise_exception then if sqlerrm not like 'A new brief was published%' then raise; end if; end;
  if not exists(select 1 from public.journey_project_decisions where rfq_id=current_setting('brief_test.rfq')::uuid
    and private_reason='Private note' and quote_id=current_setting('brief_test.old_quote')::uuid and confirmed_at is null)
  then raise exception 'Old private decision changed'; end if;
  begin
    perform public.journey_action('select_quote',jsonb_build_object('id',current_setting('brief_test.a'),'quote',current_setting('brief_test.old_quote')));
    raise exception 'Legacy action selected an old brief quote';
  exception when raise_exception then if sqlerrm <> 'Updated quote required for the current brief' then raise; end if; end;
  begin
    perform public.project_quote_decision('confirm',jsonb_build_object('project',current_setting('brief_test.project'),'thread',current_setting('brief_test.a'),
      'quote',current_setting('brief_test.old_quote'),'revision',1));
    raise exception 'Project decision confirmed an old brief quote';
  exception when raise_exception then if sqlerrm not like 'Requirement changed%' then raise; end if; end;
end $$;
reset role;

select set_config('request.jwt.claim.sub',(select id::text from auth.users where email='seller-a@stock.example.com'),true);
set local role authenticated;
do $$begin
  begin
    perform public.project_brief_action('acknowledge',jsonb_build_object('thread',current_setting('brief_test.b'),'revision',current_setting('brief_test.v2')));
    raise exception 'Unrelated maker acknowledged the brief';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

select set_config('request.jwt.claim.sub',(select id::text from auth.users where email='seller-b@stock.example.com'),true);
set local role authenticated;
do $$begin
  if (select count(*) from public.journey_events where thread_id in (current_setting('brief_test.a')::uuid,current_setting('brief_test.b')::uuid)
    and kind='Buyer updated the project brief') <> 2 then raise exception 'Duplicate or missing maker notifications'; end if;
  begin
    perform public.journey_action('submit_quote',current_setting('brief_test.terms')::jsonb || jsonb_build_object('id',current_setting('brief_test.a'),'briefRevision',current_setting('brief_test.v1')));
    raise exception 'Stale seller form published a quote';
  exception when raise_exception then if sqlerrm not like 'Brief changed%' then raise; end if; end;
end $$;
select public.project_brief_action('acknowledge',jsonb_build_object('thread',current_setting('brief_test.b'),'revision',current_setting('brief_test.v2')));
select public.project_brief_action('acknowledge',jsonb_build_object('thread',current_setting('brief_test.b'),'revision',current_setting('brief_test.v2')));
do $$begin
  if exists(select 1 from public.journey_quote_revisions where thread_id=current_setting('brief_test.b')::uuid)
  then raise exception 'Acknowledgement created a quotation'; end if;
end $$;
select public.journey_action('submit_quote',current_setting('brief_test.terms')::jsonb || jsonb_build_object('id',current_setting('brief_test.b'),'briefRevision',current_setting('brief_test.v2')));
reset role;

select set_config('request.jwt.claim.sub',(select id::text from auth.users where email='buyer-a@stock.example.com'),true);
set local role authenticated;
do $$
declare q uuid := (select latest_quote from public.journey_threads where id=current_setting('brief_test.b')::uuid);
begin
  if (select count(*) from public.journey_brief_updates where revision_id=current_setting('brief_test.v2')::uuid and acknowledged_at is not null) <> 1
  then raise exception 'Incorrect per-maker acknowledgement count'; end if;
  if (select brief_revision_id from public.journey_quote_revisions where id=q) <> current_setting('brief_test.v2')::uuid
  then raise exception 'Current quote linked to incorrect brief'; end if;
  perform public.journey_action('select_quote',jsonb_build_object('id',current_setting('brief_test.b'),'quote',q));
  begin
    perform public.project_brief_action('publish',current_setting('brief_test.publish')::jsonb
      || jsonb_build_object('version',2,'requestKey',gen_random_uuid()));
    raise exception 'Published after a competing contractual commitment';
  exception when raise_exception then if sqlerrm not like 'This project already has agreed%' then raise; end if; end;
end $$;
rollback;
