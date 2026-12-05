create table public.market_restock_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  product_id text not null,
  variant_id text not null,
  product_name text not null,
  variant_name text not null,
  status text not null default 'active' check (status in ('active','notified','cancelled')),
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  notified_at timestamptz,
  read_at timestamptz,
  foreign key (product_id,variant_id) references public.sourcing_variants on delete cascade
);
create unique index market_restock_active on public.market_restock_subscriptions(product_id,variant_id,user_id) where status='active';
create index market_restock_account on public.market_restock_subscriptions(user_id,created_at desc);
alter table public.market_restock_subscriptions enable row level security;
revoke all on public.market_restock_subscriptions from public, anon, authenticated;
grant select on public.market_restock_subscriptions to authenticated;
create policy market_restock_own on public.market_restock_subscriptions for select to authenticated
  using (user_id=(select auth.uid()));

create function sourcing_private.restock_eligible(p_product text,p_variant text)
returns boolean language sql stable set search_path='' as $$
  select exists (
    select 1 from public.sourcing_products p
    join public.sourcing_businesses b on b.id=p.owner_business_id
    join public.sourcing_offers o on o.product_id=p.id and o.business_id=b.id
    where p.id=p_product and o.variant_id=p_variant
      and p.publication_state='published' and b.published and b.trust_state<>'restricted'
      and o.published and (o.expires_at is null or o.expires_at>now())
      and o.method in ('Local retail','Online retail')
      and o.unit_price_minor is not null and not o.custom_order and o.minimum_quantity=1
  );
$$;
revoke all on function sourcing_private.restock_eligible(text,text) from public,anon,authenticated;

create function public.variant_availability(p_product text,p_variant text)
returns text language sql stable security definer set search_path='' as $$
  select coalesce((
    select case when i.quantity=0 then 'sold_out' else 'available' end
    from public.market_inventory i
    where i.product_id=p_product and i.variant_id=p_variant
      and sourcing_private.restock_eligible(p_product,p_variant)
  ),'unknown');
$$;

create function public.subscribe_variant_restock(p_product text,p_variant text)
returns text language plpgsql security definer set search_path='' as $$
declare
  buyer uuid := auth.uid();
  stock integer;
begin
  if buyer is null then raise exception 'Sign in to save an alert'; end if;
  select quantity into stock from public.market_inventory
    where product_id=p_product and variant_id=p_variant for update;
  if stock is null or not sourcing_private.restock_eligible(p_product,p_variant) then return 'unknown'; end if;
  if stock>0 then return 'available'; end if;
  insert into public.market_restock_subscriptions(user_id,product_id,variant_id,product_name,variant_name)
    select buyer,p.id,v.id,p.name,v.name from public.sourcing_products p
    join public.sourcing_variants v on v.product_id=p.id
    where p.id=p_product and v.id=p_variant
    on conflict (product_id,variant_id,user_id) where status='active' do nothing;
  return 'active';
end;
$$;

create function public.manage_variant_restock(p_id uuid,p_action text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null then raise exception 'Sign in to manage alerts'; end if;
  if p_action='cancel' then
    update public.market_restock_subscriptions set status='cancelled',cancelled_at=now()
      where id=p_id and user_id=auth.uid() and status='active';
  elsif p_action='read' then
    update public.market_restock_subscriptions set read_at=now()
      where id=p_id and user_id=auth.uid() and status='notified' and read_at is null;
  else
    raise exception 'Unsupported restock action';
  end if;
end;
$$;
revoke all on function public.variant_availability(text,text),public.subscribe_variant_restock(text,text),public.manage_variant_restock(uuid,text) from public,anon,authenticated;
grant execute on function public.variant_availability(text,text) to anon,authenticated;
grant execute on function public.subscribe_variant_restock(text,text),public.manage_variant_restock(uuid,text) to authenticated;

create function sourcing_private.deliver_variant_restock()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if sourcing_private.restock_eligible(new.product_id,new.variant_id) then
    update public.market_restock_subscriptions set status='notified',notified_at=now()
      where product_id=new.product_id and variant_id=new.variant_id and status='active';
  end if;
  return new;
end;
$$;
revoke all on function sourcing_private.deliver_variant_restock() from public,anon,authenticated;
create trigger market_inventory_restock after update of quantity on public.market_inventory
  for each row when (old.quantity=0 and new.quantity>0)
  execute function sourcing_private.deliver_variant_restock();
