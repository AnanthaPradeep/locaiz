create table public.seller_capacity_groups (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.sourcing_businesses,
  name text not null check (char_length(btrim(name)) between 1 and 100),
  unit text not null check (char_length(btrim(unit)) between 1 and 40),
  active boolean not null default true,
  updated_by uuid default auth.uid() references auth.users,
  updated_at timestamptz not null default now(),
  unique (business_id, id)
);
create unique index seller_capacity_group_name on public.seller_capacity_groups (business_id, lower(btrim(name)));

create table public.seller_weekly_capacities (
  business_id uuid not null,
  group_id uuid not null,
  week_start date not null check (isfinite(week_start) and extract(isodow from week_start) = 1),
  capacity_units integer not null check (capacity_units between 0 and 1000000),
  note text not null default '' check (char_length(note) <= 500),
  updated_by uuid default auth.uid() references auth.users,
  updated_at timestamptz not null default now(),
  primary key (business_id, group_id, week_start),
  foreign key (business_id, group_id) references public.seller_capacity_groups(business_id, id)
);

create table public.seller_product_capacity_groups (
  business_id uuid not null,
  group_id uuid not null,
  product_id text not null references public.sourcing_products,
  updated_by uuid default auth.uid() references auth.users,
  updated_at timestamptz not null default now(),
  primary key (business_id, product_id),
  foreign key (business_id, group_id) references public.seller_capacity_groups(business_id, id)
);

create table public.seller_order_capacity_allocations (
  business_id uuid not null,
  group_id uuid not null,
  order_id uuid not null references public.journey_orders,
  first_unit integer not null check (first_unit between 1 and 1000000),
  last_unit integer not null check (last_unit between first_unit and 1000000),
  updated_by uuid default auth.uid() references auth.users,
  updated_at timestamptz not null default now(),
  primary key (business_id, order_id, first_unit, last_unit),
  foreign key (business_id, group_id) references public.seller_capacity_groups(business_id, id)
);

create table public.seller_quote_capacity_groups (
  business_id uuid not null,
  group_id uuid not null,
  quote_id uuid not null references public.journey_quote_revisions,
  updated_by uuid default auth.uid() references auth.users,
  updated_at timestamptz not null default now(),
  primary key (business_id, quote_id),
  foreign key (business_id, group_id) references public.seller_capacity_groups(business_id, id)
);

create function sourcing_private.stamp_capacity_setting() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_by := auth.uid();
  new.updated_at := clock_timestamp();
  return new;
end $$;
revoke all on function sourcing_private.stamp_capacity_setting() from public, anon, authenticated;

alter table public.seller_capacity_groups enable row level security;
revoke all on public.seller_capacity_groups from public, anon, authenticated;
grant select on public.seller_capacity_groups to authenticated;
create policy capacity_read on public.seller_capacity_groups for select to authenticated
  using (sourcing_private.can_catalogue(business_id));
grant insert, update on public.seller_capacity_groups to authenticated;
create policy capacity_insert on public.seller_capacity_groups for insert to authenticated
  with check (sourcing_private.can_manage(business_id) and true);
create policy capacity_update on public.seller_capacity_groups for update to authenticated
  using (sourcing_private.can_manage(business_id))
  with check (sourcing_private.can_manage(business_id) and true);
create trigger stamp_capacity_setting before insert or update on public.seller_capacity_groups
  for each row execute function sourcing_private.stamp_capacity_setting();

alter table public.seller_weekly_capacities enable row level security;
revoke all on public.seller_weekly_capacities from public, anon, authenticated;
grant select on public.seller_weekly_capacities to authenticated;
create policy capacity_read on public.seller_weekly_capacities for select to authenticated
  using (sourcing_private.can_catalogue(business_id));
grant insert, update on public.seller_weekly_capacities to authenticated;
create policy capacity_insert on public.seller_weekly_capacities for insert to authenticated
  with check (sourcing_private.can_manage(business_id) and true);
create policy capacity_update on public.seller_weekly_capacities for update to authenticated
  using (sourcing_private.can_manage(business_id))
  with check (sourcing_private.can_manage(business_id) and true);
create trigger stamp_capacity_setting before insert or update on public.seller_weekly_capacities
  for each row execute function sourcing_private.stamp_capacity_setting();

alter table public.seller_product_capacity_groups enable row level security;
revoke all on public.seller_product_capacity_groups from public, anon, authenticated;
grant select on public.seller_product_capacity_groups to authenticated;
create policy capacity_read on public.seller_product_capacity_groups for select to authenticated
  using (sourcing_private.can_catalogue(business_id));
grant insert, update on public.seller_product_capacity_groups to authenticated;
create policy capacity_insert on public.seller_product_capacity_groups for insert to authenticated
  with check (sourcing_private.can_manage(business_id) and exists (select 1 from public.sourcing_products p where p.id = product_id and p.owner_business_id = seller_product_capacity_groups.business_id));
create policy capacity_update on public.seller_product_capacity_groups for update to authenticated
  using (sourcing_private.can_manage(business_id))
  with check (sourcing_private.can_manage(business_id) and exists (select 1 from public.sourcing_products p where p.id = product_id and p.owner_business_id = seller_product_capacity_groups.business_id));
create trigger stamp_capacity_setting before insert or update on public.seller_product_capacity_groups
  for each row execute function sourcing_private.stamp_capacity_setting();

alter table public.seller_order_capacity_allocations enable row level security;
revoke all on public.seller_order_capacity_allocations from public, anon, authenticated;
grant select on public.seller_order_capacity_allocations to authenticated;
create policy capacity_read on public.seller_order_capacity_allocations for select to authenticated
  using (sourcing_private.can_catalogue(business_id));
grant insert, update on public.seller_order_capacity_allocations to authenticated;
create policy capacity_insert on public.seller_order_capacity_allocations for insert to authenticated
  with check (sourcing_private.can_manage(business_id) and exists (select 1 from public.journey_orders o where o.id = order_id and o.business_id = seller_order_capacity_allocations.business_id and sourcing_private.journey_side(o.thread_id) = 'seller'));
create policy capacity_update on public.seller_order_capacity_allocations for update to authenticated
  using (sourcing_private.can_manage(business_id))
  with check (sourcing_private.can_manage(business_id) and exists (select 1 from public.journey_orders o where o.id = order_id and o.business_id = seller_order_capacity_allocations.business_id and sourcing_private.journey_side(o.thread_id) = 'seller'));
create trigger stamp_capacity_setting before insert or update on public.seller_order_capacity_allocations
  for each row execute function sourcing_private.stamp_capacity_setting();

alter table public.seller_quote_capacity_groups enable row level security;
revoke all on public.seller_quote_capacity_groups from public, anon, authenticated;
grant select on public.seller_quote_capacity_groups to authenticated;
create policy capacity_read on public.seller_quote_capacity_groups for select to authenticated
  using (sourcing_private.can_catalogue(business_id));

alter table public.journey_quote_revisions add column proposed_ready_date date
  check (proposed_ready_date between date '1900-01-01' and date '9999-12-31');

-- Preserve the existing quote action and brief protections in the same transaction.
create or replace function public.journey_action(command text, payload jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare result uuid;
begin
  if command = 'submit_quote' then
    perform set_config('locaiz.quote_brief', coalesce(payload->>'briefRevision', ''), true);
    perform set_config('locaiz.quote_capacity_group', coalesce(payload->>'capacityGroup', ''), true);
    perform set_config('locaiz.quote_ready_date', coalesce(payload->>'proposedReadyDate', ''), true);
  end if;
  if command = 'submit_rfq' then
    perform set_config('locaiz.managed_brief', coalesce(payload->>'sharedBrief', 'false'), true);
  end if;
  result := sourcing_private.journey_action(command, payload);
  if command = 'submit_quote' then
    perform set_config('locaiz.quote_brief', '', true);
    perform set_config('locaiz.quote_capacity_group', '', true);
    perform set_config('locaiz.quote_ready_date', '', true);
  end if;
  if command = 'submit_rfq' then perform set_config('locaiz.managed_brief', 'false', true); end if;
  return result;
end $$;

create function sourcing_private.bind_quote_ready_date() returns trigger
language plpgsql set search_path = '' as $$
declare raw_date text := nullif(current_setting('locaiz.quote_ready_date', true), '');
begin
  if raw_date is not null then
    if raw_date !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Choose a valid proposed ready date'; end if;
    new.proposed_ready_date := raw_date::date;
  end if;
  return new;
end $$;
revoke all on function sourcing_private.bind_quote_ready_date() from public, anon, authenticated;
create trigger bind_quote_ready_date before insert on public.journey_quote_revisions
  for each row execute function sourcing_private.bind_quote_ready_date();

create function sourcing_private.bind_quote_capacity_group() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  chosen uuid := nullif(current_setting('locaiz.quote_capacity_group', true), '')::uuid;
  business uuid;
begin
  if chosen is null then return new; end if;
  select business_id into business from public.journey_threads where id = new.thread_id;
  if sourcing_private.journey_side(new.thread_id) is distinct from 'seller'
    or not exists (select 1 from public.seller_capacity_groups g where g.business_id = business and g.id = chosen and g.active)
    then raise exception 'Choose an active production group from this business' using errcode = '42501'; end if;
  insert into public.seller_quote_capacity_groups(business_id, group_id, quote_id)
    values (business, chosen, new.id);
  return new;
end $$;
revoke all on function sourcing_private.bind_quote_capacity_group() from public, anon, authenticated;
create trigger bind_quote_capacity_group after insert on public.journey_quote_revisions
  for each row execute function sourcing_private.bind_quote_capacity_group();
