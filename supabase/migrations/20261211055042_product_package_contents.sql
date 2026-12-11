create table sourcing_private.product_packages (
  product text not null,
  variant text not null,
  scope text not null,
  business uuid not null references public.sourcing_businesses,
  draft jsonb,
  published jsonb,
  version integer not null default 0,
  published_version integer,
  published_at timestamptz,
  primary key(product,variant,scope,business)
);
create table sourcing_private.product_package_audit (
  product text not null,
  variant text not null,
  scope text not null,
  business uuid not null,
  version integer not null,
  action text not null,
  actor uuid references auth.users on delete set null,
  snapshot jsonb,
  changed_at timestamptz not null default now(),
  primary key(product,variant,scope,business,version)
);
alter table sourcing_private.product_packages enable row level security;
alter table sourcing_private.product_package_audit enable row level security;
revoke all on sourcing_private.product_packages,sourcing_private.product_package_audit from public,anon,authenticated;

create function sourcing_private.package_accessory_live(p_product text,p_variant text) returns boolean
language sql stable set search_path='' as $$
  select exists(select 1 from public.sourcing_products p
    join public.sourcing_variants v on v.product_id=p.id
    join public.sourcing_businesses b on b.id=p.owner_business_id
    where p.id=p_product and v.id=p_variant and p.publication_state='published' and b.published and b.trust_state<>'restricted');
$$;
revoke all on function sourcing_private.package_accessory_live(text,text) from public,anon,authenticated;

create function sourcing_private.validate_package(p_product text,p_data jsonb) returns void
language plpgsql set search_path='' as $$
declare
  grp text;
  state text;
  rows jsonb;
  item jsonb;
  link jsonb;
  item_name text;
  qty numeric;
  claimed_names text[]:='{}';
  claimed_links text[]:='{}';
  linked_key text;
  claimed_ids text[]:='{}';
begin
  if jsonb_typeof(p_data) is distinct from 'object' then raise exception 'Provide all three package groups'; end if;
  if (select count(*) from jsonb_object_keys(p_data))<>3 then raise exception 'Provide all three package groups'; end if;
  foreach grp in array array['included','required','optional'] loop
    state:=p_data->grp->>'status';
    rows:=p_data->grp->'items';
    if state is null or state not in ('unknown','none','items') or jsonb_typeof(rows) is distinct from 'array' then
      raise exception 'Invalid package group';
    end if;
    if jsonb_array_length(rows)>20 or (state='items')<>(jsonb_array_length(rows)>0) then raise exception 'Group status and item count do not match'; end if;
    for item in select value from jsonb_array_elements(rows) loop
      item_name:=lower(regexp_replace(btrim(item->>'name'),'[[:space:]]+',' ','g'));
      if jsonb_typeof(item) is distinct from 'object' then raise exception 'Invalid package item'; end if;
      if (item - array['id','name','quantity','unit','note','accessory']) <> '{}'::jsonb
        or length(item_name) not between 1 and 100 or item_name is null or item_name=any(claimed_names)
        or jsonb_typeof(item->'name') is distinct from 'string'
        or coalesce(item->>'id','') !~ '^[A-Za-z0-9_-]{1,80}$' or item->>'id'=any(claimed_ids)
        or jsonb_typeof(item->'unit') is distinct from 'string' or length(item->>'unit')>24
        or jsonb_typeof(item->'note') is distinct from 'string' or length(item->>'note')>600
      then raise exception 'Invalid or duplicate name, ID, unit or note'; end if;
      claimed_names:=array_append(claimed_names,item_name);
      claimed_ids:=array_append(claimed_ids,item->>'id');
      if item->'quantity' is distinct from 'null'::jsonb then
        if jsonb_typeof(item->'quantity') is distinct from 'number' then raise exception 'Enter a whole quantity'; end if;
        qty:=(item->>'quantity')::numeric;
        if qty<>trunc(qty) or qty not between 1 and 1000000 or btrim(item->>'unit')='' then raise exception 'Enter a positive whole quantity and unit'; end if;
      end if;
      if item ? 'accessory' then
        link:=item->'accessory';
        linked_key:=jsonb_build_array(link->>'product',link->>'variant')::text;
        if grp='included' or jsonb_typeof(link) is distinct from 'object'
          or (link-array['product','variant','evidence']) <> '{}'::jsonb or link->>'product'=p_product
          or jsonb_typeof(link->'evidence') is distinct from 'string' or length(btrim(link->>'evidence')) not between 3 and 400
          or linked_key=any(claimed_links) or not sourcing_private.package_accessory_live(link->>'product',link->>'variant')
        then raise exception 'Choose an eligible accessory SKU and provide compatibility evidence'; end if;
        claimed_links:=array_append(claimed_links,linked_key);
      end if;
    end loop;
  end loop;
end;
$$;
revoke all on function sourcing_private.validate_package(text,jsonb) from public,anon,authenticated;

create function sourcing_private.product_package_action(p_action text,p_product text,p_variant text,p_offer uuid,p_business uuid,
  p_version integer,p_contents jsonb,p_ack boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  target_scope text:=coalesce(p_offer::text,'sku');
  current_row sourcing_private.product_packages%rowtype;
begin
  if actor is null or not sourcing_private.can_catalogue(p_business) then raise exception 'Package access denied' using errcode='42501'; end if;
  if not exists(select 1 from public.sourcing_variants v join public.sourcing_products p on p.id=v.product_id
    where v.product_id=p_product and v.id=p_variant and (
      (p_offer is null and p.owner_business_id=p_business) or
      (p_offer is not null and exists(select 1 from public.sourcing_offers o where o.id=p_offer and o.product_id=p_product
      and o.variant_id=p_variant and o.business_id=p_business))
    )) then raise exception 'Package access denied' using errcode='42501'; end if;
  if p_action='read' then
    select * into current_row from sourcing_private.product_packages
      where product=p_product and variant=p_variant and scope=target_scope and business=p_business;
    return jsonb_build_object('draft',current_row.draft,'published',current_row.published,'version',coalesce(current_row.version,0));
  end if;
  perform 1 from sourcing_private.members where business_id=p_business and user_id=actor for share;
  if not found or not sourcing_private.can_catalogue(p_business) then raise exception 'Package access denied' using errcode='42501'; end if;
  if (p_offer is not null or p_action='withdraw') and not sourcing_private.can_manage(p_business) then
    raise exception 'A business owner or manager must update this package' using errcode='42501';
  end if;
  if p_action='publish' then
    perform 1 from public.sourcing_products where id=p_product for share;
    perform 1 from public.sourcing_variants where product_id=p_product and id=p_variant for share;
    perform 1 from public.sourcing_offers where id=p_offer for share;
    perform 1 from public.sourcing_businesses where id=p_business for share;
    if not sourcing_private.product_qa_eligible(p_product,p_variant,p_business,p_offer) then
      raise exception 'The product or offer is no longer eligible for publishing';
    end if;
  end if;
  insert into sourcing_private.product_packages(product,variant,scope,business)
    values(p_product,p_variant,target_scope,p_business) on conflict do nothing;
  select * into current_row from sourcing_private.product_packages
    where product=p_product and variant=p_variant and scope=target_scope and business=p_business for update;
  if current_row.version is distinct from p_version then raise exception 'Package changed. Reload the latest version before continuing'; end if;
  if p_action='save' then
    perform sourcing_private.validate_package(p_product,p_contents);
    current_row.draft:=p_contents;
  elsif p_action='publish' and current_row.draft is not null then
    perform sourcing_private.validate_package(p_product,current_row.draft);
    if p_ack is distinct from true and exists(
      select 1 from jsonb_each(current_row.draft) as grp where grp.value->>'status'='unknown'
    ) then raise exception 'Acknowledge that some package details are unconfirmed'; end if;
    current_row.published:=current_row.draft;
    current_row.published_version:=p_version+1;
    current_row.published_at:=now();
  elsif p_action='withdraw' and current_row.published is not null then
    current_row.published:=null;
  else
    raise exception 'This package action is unavailable';
  end if;
  update sourcing_private.product_packages set draft=current_row.draft,published=current_row.published,version=p_version+1,
    published_version=current_row.published_version,published_at=current_row.published_at
    where product=p_product and variant=p_variant and scope=target_scope and business=p_business;
  insert into sourcing_private.product_package_audit(product,variant,scope,business,version,action,actor,snapshot)
    values(p_product,p_variant,target_scope,p_business,p_version+1,p_action,actor,
      case when p_action='publish' then current_row.published when p_action='save' then current_row.draft end);
  return jsonb_build_object('draft',current_row.draft,'published',current_row.published,'version',p_version+1);
end;
$$;
revoke all on function sourcing_private.product_package_action(text,text,text,uuid,uuid,integer,jsonb,boolean) from public,anon,authenticated;
grant execute on function sourcing_private.product_package_action(text,text,text,uuid,uuid,integer,jsonb,boolean) to authenticated;
create function public.product_package_action(p_action text,p_product text,p_variant text,p_offer uuid,p_business uuid,
  p_version integer default 0,p_contents jsonb default null,p_ack boolean default false) returns jsonb
language sql security invoker set search_path='' as $$
  select sourcing_private.product_package_action(p_action,p_product,p_variant,p_offer,p_business,p_version,p_contents,p_ack);
$$;
revoke all on function public.product_package_action(text,text,text,uuid,uuid,integer,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.product_package_action(text,text,text,uuid,uuid,integer,jsonb,boolean) to authenticated;

create function sourcing_private.read_product_package(p_product text,p_variant text,p_offer uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('source',b.name,'offer',nullif(pkg.scope,'sku'),'version',pkg.published_version,
    'publishedAt',pkg.published_at,'contents',(
      select jsonb_object_agg(grp.key,jsonb_build_object('status',grp.value->>'status','items',(
        select coalesce(jsonb_agg(case when item.value ? 'accessory' and not sourcing_private.package_accessory_live(
          item.value->'accessory'->>'product',item.value->'accessory'->>'variant') then item.value-'accessory' else item.value end order by item.pos),'[]'::jsonb)
        from jsonb_array_elements(grp.value->'items') with ordinality as item(value,pos)
      ))) from jsonb_each(pkg.published) grp
    ))
  from sourcing_private.product_packages pkg
  join public.sourcing_businesses b on b.id=pkg.business
  where pkg.product=p_product and pkg.variant=p_variant and pkg.published is not null
    and pkg.scope in ('sku',p_offer::text)
    and sourcing_private.product_qa_eligible(p_product,p_variant,pkg.business,case when pkg.scope<>'sku' then p_offer end)
  order by (pkg.scope<>'sku') desc limit 1;
$$;
revoke all on function sourcing_private.read_product_package(text,text,uuid) from public,anon,authenticated;
grant execute on function sourcing_private.read_product_package(text,text,uuid) to anon,authenticated;
create function public.read_product_package(p_product text,p_variant text,p_offer uuid default null) returns jsonb
language sql stable security invoker set search_path='' as $$
  select sourcing_private.read_product_package(p_product,p_variant,p_offer);
$$;
revoke all on function public.read_product_package(text,text,uuid) from public,anon,authenticated;
grant execute on function public.read_product_package(text,text,uuid) to anon,authenticated;
