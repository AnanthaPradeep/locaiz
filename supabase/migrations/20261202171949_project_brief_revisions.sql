alter table public.journey_rfqs add column brief_managed boolean not null default false;

create table public.journey_brief_revisions (
  id uuid primary key default gen_random_uuid(),
  rfq_id uuid not null references public.journey_rfqs(id),
  version integer not null check (version > 0),
  brief jsonb not null,
  publication_key uuid,
  base_version integer,
  created_by uuid not null references auth.users(id),
  published_at timestamptz not null default now(),
  unique (rfq_id, version),
  unique (rfq_id, publication_key),
  unique (rfq_id, id)
);
create table public.journey_brief_drafts (
  rfq_id uuid primary key references public.journey_rfqs(id),
  buyer_id uuid not null references auth.users(id),
  base_version integer not null check (base_version > 0),
  brief jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.journey_threads add unique (rfq_id, id);
create table public.journey_brief_updates (
  rfq_id uuid not null,
  revision_id uuid not null,
  thread_id uuid not null,
  sent_at timestamptz not null default now(),
  acknowledged_at timestamptz,
  acknowledged_by uuid references auth.users(id),
  primary key (revision_id, thread_id),
  foreign key (rfq_id, revision_id) references public.journey_brief_revisions(rfq_id, id),
  foreign key (rfq_id, thread_id) references public.journey_threads(rfq_id, id)
);
create index journey_brief_updates_thread on public.journey_brief_updates(thread_id, revision_id);
alter table public.journey_quote_revisions add column brief_revision_id uuid references public.journey_brief_revisions(id);

alter table public.journey_brief_revisions enable row level security;
alter table public.journey_brief_drafts enable row level security;
alter table public.journey_brief_updates enable row level security;
revoke all on public.journey_brief_revisions, public.journey_brief_drafts, public.journey_brief_updates from public, anon, authenticated;
grant select on public.journey_brief_revisions, public.journey_brief_drafts, public.journey_brief_updates to authenticated;
create policy journey_brief_participant on public.journey_brief_revisions for select to authenticated
  using (sourcing_private.journey_rfq_access(rfq_id));
create policy journey_brief_draft_owner on public.journey_brief_drafts for select to authenticated
  using (buyer_id = (select auth.uid()));
create policy journey_brief_update_participant on public.journey_brief_updates for select to authenticated
  using (sourcing_private.journey_side(thread_id) is not null);

create function sourcing_private.rfq_brief(r public.journey_rfqs) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('title',r.title,'specifications',r.specifications,'quantity',r.quantity,
    'unit',r.unit,'destination',r.destination,'deadline',r.deadline,'currency',r.currency,'custom',r.custom);
$$;
revoke all on function sourcing_private.rfq_brief(public.journey_rfqs) from public, anon, authenticated;

-- Before this migration, supported actions did not change these RFQ commercial fields.
insert into public.journey_brief_revisions(rfq_id,version,brief,created_by,published_at)
select r.id,1,sourcing_private.rfq_brief(r),r.buyer_id,r.created_at from public.journey_rfqs r;
update public.journey_quote_revisions q set brief_revision_id = b.id
from public.journey_threads t join public.journey_brief_revisions b on b.rfq_id=t.rfq_id and b.version=1
where q.thread_id=t.id;
alter table public.journey_quote_revisions alter column brief_revision_id set not null;
update public.journey_project_decisions
set requirement = requirement || '{"brief_managed":false}'::jsonb
where not requirement ? 'brief_managed';

create function sourcing_private.initial_rfq_brief() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.journey_brief_revisions(rfq_id,version,brief,created_by,published_at)
  values(new.id,1,sourcing_private.rfq_brief(new),new.buyer_id,new.created_at);
  return new;
end $$;
revoke all on function sourcing_private.initial_rfq_brief() from public, anon, authenticated;
create trigger initial_rfq_brief after insert on public.journey_rfqs for each row execute function sourcing_private.initial_rfq_brief();

create function sourcing_private.initial_brief_delivery() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.journey_brief_updates(rfq_id,revision_id,thread_id,sent_at)
  select b.rfq_id,b.id,new.id,b.published_at from public.journey_brief_revisions b
    join public.journey_rfqs r on r.id=b.rfq_id where r.id=new.rfq_id and r.brief_managed and b.version=1;
  return new;
end $$;
revoke all on function sourcing_private.initial_brief_delivery() from public, anon, authenticated;
create trigger initial_brief_delivery after insert on public.journey_threads for each row execute function sourcing_private.initial_brief_delivery();

create function sourcing_private.project_brief_action(command text, payload jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  r public.journey_rfqs;
  t public.journey_threads;
  current_brief public.journey_brief_revisions;
  replay public.journey_brief_revisions;
  proposed jsonb;
  version_expected integer := (payload->>'version')::integer;
  retry_key uuid := (payload->>'requestKey')::uuid;
  result uuid;
  brief_title_value text;
  specs text;
  qty integer;
  unit_name text;
  destination_name text;
  due date;
  currency_code text;
  custom_required boolean;
  sample_lines text[];
begin
  if actor is null or command is null then raise exception 'Sign in required' using errcode='42501'; end if;
  if command = 'acknowledge' then
    select * into t from public.journey_threads where id=(payload->>'thread')::uuid for update;
    if t.id is null or sourcing_private.journey_side(t.id) is distinct from 'seller' or t.invite_state='declined'
    then raise exception 'Supplier permission required' using errcode='42501'; end if;
    select * into current_brief from public.journey_brief_revisions where rfq_id=t.rfq_id order by version desc limit 1;
    if current_brief.id is distinct from (payload->>'revision')::uuid then raise exception 'Review the current brief before acknowledging'; end if;
    insert into public.journey_brief_updates(rfq_id,revision_id,thread_id,sent_at,acknowledged_at,acknowledged_by)
      values(t.rfq_id,current_brief.id,t.id,current_brief.published_at,now(),actor)
      on conflict(revision_id,thread_id) do update set acknowledged_at=now(),acknowledged_by=actor
      where public.journey_brief_updates.acknowledged_at is null;
    return current_brief.id;
  end if;
  if command not in ('save','discard','publish') then raise exception 'Unknown brief action'; end if;
  select * into r from public.journey_rfqs where submission=(payload->>'project')::uuid and buyer_id=actor for update;
  if not found then raise exception 'Project unavailable' using errcode='42501'; end if;
  select * into current_brief from public.journey_brief_revisions where rfq_id=r.id order by version desc limit 1;
  if command='discard' then
    delete from public.journey_brief_drafts where rfq_id=r.id;
    return current_brief.id;
  end if;

  brief_title_value := btrim(payload->'brief'->>'title');
  specs := coalesce(payload->'brief'->>'specifications','');
  qty := (payload->'brief'->>'quantity')::integer;
  unit_name := payload->'brief'->>'unit';
  destination_name := btrim(payload->'brief'->>'destination');
  due := nullif(payload->'brief'->>'deadline','')::date;
  currency_code := upper(payload->'brief'->>'currency');
  custom_required := coalesce((payload->'brief'->>'custom')::boolean,false);
  if brief_title_value is null or char_length(brief_title_value) not between 3 and 120 or char_length(specs)>3000
    or qty is null or qty not between 1 and 1000000 or unit_name is null or unit_name not in ('units','sets','pairs')
    or destination_name is null or char_length(destination_name) not between 2 and 120
    or currency_code is null or currency_code !~ '^[A-Z]{3}$' or version_expected is null
  then raise exception 'Enter a complete brief with valid quantity, delivery and currency'; end if;
  sample_lines := array(select line from regexp_split_to_table(specs,'\r?\n') as lines(line) where line like 'Sample quantity:%');
  if cardinality(sample_lines)>1 or (cardinality(sample_lines)=1 and sample_lines[1] !~ '^Sample quantity: ([1-9][0-9]{0,5}|1000000)$')
  then raise exception 'Enter one sample quantity from 1 to 1,000,000'; end if;
  proposed := jsonb_build_object('title',brief_title_value,'specifications',specs,'quantity',qty,'unit',unit_name,
    'destination',destination_name,'deadline',due,'currency',currency_code,'custom',custom_required);

  if command='publish' then
    if retry_key is null then raise exception 'Publication request key required'; end if;
    select * into replay from public.journey_brief_revisions where rfq_id=r.id and publication_key=retry_key;
    if found then
      if replay.brief is distinct from proposed or replay.base_version is distinct from version_expected then
        raise exception 'Publication request key already used for different changes';
      end if;
      return replay.id;
    end if;
  end if;

  -- Match the lock order used by project decisions. Quote, sample and order actions lock their thread first.
  perform id from public.journey_threads where rfq_id=r.id order by id for update;
  if exists (select 1 from public.journey_threads j where j.rfq_id=r.id and (j.selected_quote is not null or j.confirmed_quote is not null))
    or exists (select 1 from public.journey_project_decisions d where d.rfq_id=r.id and d.confirmed_at is not null)
    or exists (select 1 from public.journey_samples s join public.journey_threads j on j.id=s.thread_id where j.rfq_id=r.id)
    or exists (select 1 from public.journey_orders o join public.journey_threads j on j.id=o.thread_id where j.rfq_id=r.id)
  then raise exception 'This project already has agreed sample or order terms. Continue changes through the existing supplier conversation and quotation revision process.'; end if;

  if command='save' then
    insert into public.journey_brief_drafts(rfq_id,buyer_id,base_version,brief)
      values(r.id,actor,version_expected,proposed)
      on conflict(rfq_id) do update set base_version=excluded.base_version,brief=excluded.brief,updated_at=now();
    return current_brief.id;
  end if;
  if current_brief.version <> version_expected then raise exception 'A new brief was published. Review it alongside your proposed changes.'; end if;
  if proposed - 'specifications' = current_brief.brief - 'specifications'
    and btrim(regexp_replace(specs,'(^|\n)Sample quantity: [1-9][0-9]*(\n|$)',E'\n','g'), E' \r\n\t')
      = btrim(regexp_replace(current_brief.brief->>'specifications','(^|\n)Sample quantity: [1-9][0-9]*(\n|$)',E'\n','g'), E' \r\n\t')
    and substring(specs from '(?:^|\n)Sample quantity: ([1-9][0-9]*)(?:\n|$)')
      is not distinct from substring(current_brief.brief->>'specifications' from '(?:^|\n)Sample quantity: ([1-9][0-9]*)(?:\n|$)')
  then raise exception 'Make a change before publishing a revision'; end if;
  if due < current_date then raise exception 'Choose a future required date'; end if;
  insert into public.journey_brief_revisions(rfq_id,version,brief,publication_key,base_version,created_by)
    values(r.id,current_brief.version+1,proposed,retry_key,version_expected,actor) returning id into result;
  update public.journey_rfqs set title=brief_title_value,specifications=specs,quantity=qty,unit=unit_name,
    destination=destination_name,deadline=due,currency=currency_code,custom=custom_required,brief_managed=true where id=r.id;
  delete from public.journey_brief_drafts where rfq_id=r.id and base_version=version_expected and brief=proposed;
  for t in select * from public.journey_threads where rfq_id=r.id and invite_state <> 'declined' loop
    insert into public.journey_brief_updates(rfq_id,revision_id,thread_id) values(r.id,result,t.id);
    perform sourcing_private.journey_emit(t.id,actor,'seller','brief:'||result,'Buyer updated the project brief');
  end loop;
  return result;
end $$;

create function public.project_brief_action(command text,payload jsonb) returns uuid
language sql security invoker set search_path = '' as $$
  select sourcing_private.project_brief_action(command,payload);
$$;
revoke all on function public.project_brief_action(text,jsonb), sourcing_private.project_brief_action(text,jsonb) from public, anon, authenticated;
grant execute on function public.project_brief_action(text,jsonb), sourcing_private.project_brief_action(text,jsonb) to authenticated;

-- Forward the exact form version to the existing quote insert inside the same transaction.
create or replace function public.journey_action(command text,payload jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare result uuid;
begin
  if command='submit_quote' then
    perform set_config('locaiz.quote_brief',coalesce(payload->>'briefRevision',''),true);
  end if;
  if command='submit_rfq' then
    perform set_config('locaiz.managed_brief',coalesce(payload->>'sharedBrief','false'),true);
  end if;
  result := sourcing_private.journey_action(command,payload);
  if command='submit_quote' then perform set_config('locaiz.quote_brief','',true); end if;
  if command='submit_rfq' then perform set_config('locaiz.managed_brief','false',true); end if;
  return result;
end $$;

create function sourcing_private.mark_managed_brief() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.brief_managed := new.brief_managed or coalesce(current_setting('locaiz.managed_brief',true)='true',false);
  return new;
end $$;
revoke all on function sourcing_private.mark_managed_brief() from public, anon, authenticated;
create trigger mark_managed_brief before insert on public.journey_rfqs for each row execute function sourcing_private.mark_managed_brief();

create function sourcing_private.bind_quote_brief() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  current_brief public.journey_brief_revisions;
  managed boolean;
  reviewed uuid := nullif(current_setting('locaiz.quote_brief',true),'')::uuid;
begin
  select b.* into current_brief from public.journey_brief_revisions b
    join public.journey_threads t on t.rfq_id=b.rfq_id where t.id=new.thread_id order by b.version desc limit 1;
  select brief_managed into managed from public.journey_rfqs where id=current_brief.rfq_id;
  if (reviewed is not null or (managed and auth.uid() is not null)) and reviewed is distinct from current_brief.id
    then raise exception 'Brief changed. Review and acknowledge the current brief before quoting.'; end if;
  if managed and auth.uid() is not null and not exists (
    select 1 from public.journey_brief_updates where revision_id=current_brief.id and thread_id=new.thread_id and acknowledged_at is not null
  ) then raise exception 'Acknowledge the current brief before submitting a quote'; end if;
  new.brief_revision_id := current_brief.id;
  return new;
end $$;
revoke all on function sourcing_private.bind_quote_brief() from public, anon, authenticated;
create trigger bind_quote_brief before insert on public.journey_quote_revisions for each row execute function sourcing_private.bind_quote_brief();

create function sourcing_private.guard_quote_brief() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  checked_quote uuid;
  current_revision uuid;
begin
  if tg_table_name='journey_threads' then
    if new.confirmed_quote is distinct from old.confirmed_quote and new.confirmed_quote is not null then checked_quote:=new.confirmed_quote;
    elsif new.selected_quote is distinct from old.selected_quote then checked_quote:=new.selected_quote; end if;
  else checked_quote:=new.quote_id;
  end if;
  if checked_quote is null then return new; end if;
  select b.id into current_revision from public.journey_brief_revisions b
    join public.journey_threads t on t.rfq_id=b.rfq_id
    join public.journey_quote_revisions q on q.thread_id=t.id where q.id=checked_quote order by b.version desc limit 1;
  if not exists (select 1 from public.journey_quote_revisions q where q.id=checked_quote and q.brief_revision_id=current_revision)
    then raise exception 'Updated quote required for the current brief'; end if;
  return new;
end $$;
revoke all on function sourcing_private.guard_quote_brief() from public, anon, authenticated;
create trigger guard_thread_quote_brief before update of selected_quote,confirmed_quote on public.journey_threads for each row execute function sourcing_private.guard_quote_brief();
create trigger guard_sample_quote_brief before insert on public.journey_samples for each row execute function sourcing_private.guard_quote_brief();
create trigger guard_order_quote_brief before insert on public.journey_orders for each row execute function sourcing_private.guard_quote_brief();
create trigger guard_decision_quote_brief before insert or update on public.journey_project_decisions for each row execute function sourcing_private.guard_quote_brief();
