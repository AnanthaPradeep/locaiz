create table public.journey_project_decisions (
  rfq_id uuid primary key references public.journey_rfqs(id),
  buyer_id uuid not null references auth.users(id),
  project_name text not null check (char_length(project_name) between 1 and 80),
  thread_id uuid not null references public.journey_threads(id),
  quote_id uuid not null references public.journey_quote_revisions(id),
  quote_revision integer not null check (quote_revision > 0),
  private_reason text not null default '' check (char_length(private_reason) <= 1000),
  requirement jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  confirmed_at timestamptz
);
create index journey_project_decisions_buyer on public.journey_project_decisions(buyer_id, updated_at desc);

create table public.journey_project_decision_history (
  rfq_id uuid not null references public.journey_project_decisions(rfq_id),
  quote_id uuid not null references public.journey_quote_revisions(id),
  confirmed_at timestamptz not null,
  primary key (rfq_id, quote_id)
);

alter table public.journey_project_decisions enable row level security;
alter table public.journey_project_decision_history enable row level security;
revoke all on public.journey_project_decisions, public.journey_project_decision_history from public, anon, authenticated;
grant select on public.journey_project_decisions to authenticated;
create policy journey_project_decision_owner on public.journey_project_decisions
  for select to authenticated using (buyer_id = (select auth.uid()));

create function sourcing_private.project_quote_decision(command text, payload jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  buyer uuid := auth.uid();
  rfq public.journey_rfqs;
  thread public.journey_threads;
  quote public.journey_quote_revisions;
  decision public.journey_project_decisions;
  revision_id uuid := (payload->>'quote')::uuid;
  project_title text := btrim(payload->>'name');
  reason text := btrim(coalesce(payload->>'reason', ''));
  requirement_snapshot jsonb;
begin
  if buyer is null or command is null or command not in ('save', 'confirm') then
    raise exception 'Buyer permission required' using errcode = '42501';
  end if;
  select * into rfq from public.journey_rfqs
    where submission = (payload->>'project')::uuid and buyer_id = buyer for update;
  if not found then raise exception 'Project unavailable' using errcode = '42501'; end if;

  -- Existing quote, sample and order actions serialize on the supplier thread.
  -- Lock every sibling before inspection so legacy selection cannot race the award.
  perform id from public.journey_threads where rfq_id = rfq.id order by id for update;
  select * into decision from public.journey_project_decisions where rfq_id = rfq.id;
  select * into thread from public.journey_threads where id = (payload->>'thread')::uuid and rfq_id = rfq.id;
  select * into quote from public.journey_quote_revisions where id = revision_id and thread_id = thread.id;
  if quote.id is null or quote.revision is distinct from (payload->>'revision')::integer then
    raise exception 'Quotation does not belong to this project or revision';
  end if;
  if command = 'confirm' and decision.confirmed_at is not null and decision.quote_id = quote.id then return rfq.id; end if;
  if exists (select 1 from public.journey_orders o join public.journey_threads t on t.id = o.thread_id where t.rfq_id = rfq.id) then
    raise exception 'An order already exists for this requirement';
  end if;
  if decision.confirmed_at is not null and exists (
    select 1 from public.journey_threads t where t.id = decision.thread_id and t.selected_quote = decision.quote_id
  ) then raise exception 'A preferred quotation is already selected'; end if;
  if thread.latest_quote is distinct from quote.id then raise exception 'Quotation was revised. Review the latest quote.'; end if;
  if quote.expires_at <= clock_timestamp() then raise exception 'Quotation expired'; end if;
  if thread.invite_state <> 'accepted' or thread.quote_state not in ('submitted', 'revised', 'under_discussion', 'selected', 'confirmed')
    or not exists (select 1 from public.sourcing_businesses b where b.id = thread.business_id and b.published and b.trust_state = 'verified')
  then raise exception 'Quotation is no longer available'; end if;
  requirement_snapshot := to_jsonb(rfq);

  if command = 'save' then
    if project_title is null or char_length(project_title) not between 1 and 80 or char_length(reason) > 1000 then
      raise exception 'Enter a project name and a reason of up to 1,000 characters';
    end if;
    insert into public.journey_project_decisions
      (rfq_id,buyer_id,project_name,thread_id,quote_id,quote_revision,private_reason,requirement)
      values (rfq.id,buyer,project_title,thread.id,quote.id,quote.revision,reason,requirement_snapshot)
      on conflict (rfq_id) do update set project_name = excluded.project_name, thread_id = excluded.thread_id,
        quote_id = excluded.quote_id, quote_revision = excluded.quote_revision, private_reason = excluded.private_reason,
        requirement = excluded.requirement, updated_at = now(), confirmed_at = null;
    return rfq.id;
  end if;

  if decision.quote_id is distinct from quote.id or decision.thread_id is distinct from thread.id
    then raise exception 'Save and review the exact decision draft first'; end if;
  if decision.requirement is distinct from requirement_snapshot then raise exception 'Requirement changed. Save a fresh decision.'; end if;
  if exists (select 1 from public.journey_threads t where t.rfq_id = rfq.id and t.id <> thread.id and t.selected_quote is not null)
    then raise exception 'Another supplier quotation is already selected'; end if;

  if thread.selected_quote is distinct from quote.id then
    perform sourcing_private.journey_action('select_quote', jsonb_build_object('id',thread.id,'quote',quote.id));
  end if;
  update public.journey_project_decisions set confirmed_at = now(), updated_at = now() where rfq_id = rfq.id;
  insert into public.journey_project_decision_history(rfq_id,quote_id,confirmed_at) values (rfq.id,quote.id,now());
  return rfq.id;
end;
$$;

create function public.project_quote_decision(command text, payload jsonb) returns uuid
language sql security invoker set search_path = '' as $$
  select sourcing_private.project_quote_decision(command, payload);
$$;
revoke all on function public.project_quote_decision(text,jsonb), sourcing_private.project_quote_decision(text,jsonb) from public, anon, authenticated;
grant execute on function public.project_quote_decision(text,jsonb), sourcing_private.project_quote_decision(text,jsonb) to authenticated;

create function sourcing_private.enforce_project_selection() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.selected_quote is not null and exists (
    select 1 from public.journey_project_decisions d where d.rfq_id = new.rfq_id and d.confirmed_at is not null
      and (d.thread_id <> new.id or d.quote_id <> new.selected_quote)
      and exists (select 1 from public.journey_threads t where t.id = d.thread_id and t.selected_quote = d.quote_id)
  ) then raise exception 'A preferred quotation is already selected for this project'; end if;
  return new;
end;
$$;
revoke all on function sourcing_private.enforce_project_selection() from public, anon, authenticated;
create trigger enforce_project_selection before update of selected_quote on public.journey_threads
  for each row when (new.selected_quote is distinct from old.selected_quote) execute function sourcing_private.enforce_project_selection();

create function sourcing_private.enforce_project_order() returns trigger
language plpgsql security definer set search_path = '' as $$
declare decision public.journey_project_decisions;
begin
  select d.* into decision from public.journey_project_decisions d
    join public.journey_threads t on t.rfq_id = d.rfq_id where t.id = new.thread_id and d.confirmed_at is not null;
  if found then
    if (decision.thread_id, decision.quote_id) is distinct from (new.thread_id, new.quote_id) then
      raise exception 'Confirm this exact project quote before creating the order';
    end if;
    if decision.requirement->>'specifications' ~ '(^|\n)Sample quantity: [1-9][0-9]*(\n|$)'
      and not exists (select 1 from public.journey_samples s where s.quote_id = new.quote_id and s.status = 'approved')
    then raise exception 'Approve the current sample before creating the bulk order'; end if;
  end if;
  return new;
end;
$$;
revoke all on function sourcing_private.enforce_project_order() from public, anon, authenticated;
create trigger enforce_project_order before insert on public.journey_orders
  for each row execute function sourcing_private.enforce_project_order();
