create table public.market_product_questions (
  id uuid primary key,
  buyer_id uuid not null references auth.users on delete cascade,
  product_id text not null,
  variant_id text not null,
  business_id uuid not null references public.sourcing_businesses,
  offer_id uuid,
  topic text not null,
  question text not null,
  reply text,
  answered_at timestamptz,
  state text not null default 'pending' check (state in ('pending','replied','review','published','closed')),
  draft jsonb,
  version integer not null default 0,
  publication_id uuid not null default gen_random_uuid() unique,
  public_visible boolean not null default false,
  created_at timestamptz not null default now()
);
create index product_questions_buyer on public.market_product_questions(buyer_id,product_id,created_at desc);
create index product_questions_studio on public.market_product_questions(business_id,state,created_at desc);
alter table public.market_product_questions enable row level security;
revoke all on public.market_product_questions from public,anon,authenticated;
-- Drafts and internal versions are returned only by the seller-specific read endpoint.
grant select (id,buyer_id,product_id,variant_id,business_id,offer_id,topic,question,reply,answered_at,state,created_at)
  on public.market_product_questions to authenticated;
create policy product_questions_private on public.market_product_questions for select to authenticated
  using (buyer_id=(select auth.uid()) or sourcing_private.can_catalogue(business_id) or (select sourcing_private.is_operator()));

create table public.market_product_qa_publications (
  id uuid primary key,
  product_id text not null,
  variant_id text,
  business_id uuid not null references public.sourcing_businesses,
  offer_id uuid,
  scope text not null check (scope in ('variant','all_variants','offer')),
  topic text not null,
  question text not null,
  answer text not null,
  source text not null,
  answered_at timestamptz not null,
  published_at timestamptz not null default now(),
  hidden boolean not null default false
);
create index product_qa_public_product on public.market_product_qa_publications(product_id,published_at desc,id) where not hidden;
alter table public.market_product_qa_publications enable row level security;
revoke all on public.market_product_qa_publications from public,anon,authenticated;
grant select on public.market_product_qa_publications to anon,authenticated;

-- All paths apply current publication and exact SKU/offer authority checks.
create function sourcing_private.product_qa_eligible(p_product text,p_variant text,p_business uuid,p_offer uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from public.sourcing_products p
    join public.sourcing_businesses b on b.id=p_business
    where p.id=p_product and p.publication_state='published' and b.published and b.trust_state='verified'
      and (p_variant is null or exists (select 1 from public.sourcing_variants v where v.product_id=p.id and v.id=p_variant))
      and ((p_offer is null and p.owner_business_id=b.id) or (p_offer is not null
        and (p.owner_business_id is null or p.owner_business_id=b.id) and exists (
        select 1 from public.sourcing_offers o where o.id=p_offer and o.product_id=p.id and o.variant_id=p_variant
        and o.business_id=b.id and o.published and (o.expires_at is null or o.expires_at>now())
      )))
  );
$$;
revoke all on function sourcing_private.product_qa_eligible(text,text,uuid,uuid) from public,anon,authenticated;
grant execute on function sourcing_private.product_qa_eligible(text,text,uuid,uuid) to anon,authenticated;
create policy product_qa_visible on public.market_product_qa_publications for select to anon,authenticated
  using (not hidden and sourcing_private.product_qa_eligible(product_id,variant_id,business_id,offer_id));

create table sourcing_private.product_qa_audit (
  id bigint generated always as identity primary key,
  question_id uuid not null references public.market_product_questions on delete cascade,
  actor uuid references auth.users on delete set null,
  event text not null,
  version integer not null,
  snapshot jsonb,
  created_at timestamptz not null default now()
);
alter table sourcing_private.product_qa_audit enable row level security;
revoke all on sourcing_private.product_qa_audit from public,anon,authenticated;

create function sourcing_private.product_qa_inbox(p_business uuid,p_state text,p_page integer)
returns setof jsonb
language sql stable security definer set search_path='' as $$
  select to_jsonb(q) || jsonb_build_object('product_name',p.name,'variant_name',v.name,'offer_method',o.method)
  from public.market_product_questions q
  left join public.sourcing_products p on p.id=q.product_id
  left join public.sourcing_variants v on v.product_id=q.product_id and v.id=q.variant_id
  left join public.sourcing_offers o on o.id=q.offer_id
  where auth.uid() is not null and q.business_id=p_business and sourcing_private.can_catalogue(p_business)
    and (p_state is null or q.state=p_state)
  order by q.created_at desc,q.id limit 11 offset greatest(0,least(p_page,10000))*10;
$$;
revoke all on function sourcing_private.product_qa_inbox(uuid,text,integer) from public,anon,authenticated;
grant execute on function sourcing_private.product_qa_inbox(uuid,text,integer) to authenticated;
create function public.product_qa_inbox(p_business uuid,p_state text,p_page integer)
returns setof jsonb language sql stable security invoker set search_path='' as $$
  select * from sourcing_private.product_qa_inbox(p_business,p_state,p_page);
$$;
revoke all on function public.product_qa_inbox(uuid,text,integer) from public,anon,authenticated;
grant execute on function public.product_qa_inbox(uuid,text,integer) to authenticated;

create function sourcing_private.product_qa_action(p_action text,p_id uuid,p_payload jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  q public.market_product_questions%rowtype;
  product text:=p_payload->>'product';
  variant text:=p_payload->>'variant';
  business uuid;
  offer uuid;
  topic_key text:=p_payload->>'topic';
  question_text text:=btrim(p_payload->>'question');
  answer_text text:=btrim(p_payload->>'answer');
  scope text:=p_payload->>'scope';
  source_name text;
begin
  if actor is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then
    raise exception 'Sign in to continue' using errcode='42501';
  end if;
  if p_action='ask' then
    business:=(p_payload->>'business')::uuid;
    offer:=(p_payload->>'offer')::uuid;
    if variant is null or not sourcing_private.product_qa_eligible(product,variant,business,offer) then
      raise exception 'This product, variant or recipient is no longer available';
    end if;
    if question_text is null or length(question_text) not between 20 and 1000
      or topic_key is null or topic_key not in ('measurements','materials','finish','care','customisation','packaging','compatibility','box','connectivity','warranty','setup','accessories','mounting','documentation','operating','other')
    then raise exception 'Choose a topic and enter a question of 20 to 1,000 characters'; end if;
    insert into public.market_product_questions(id,buyer_id,product_id,variant_id,business_id,offer_id,topic,question)
      values(p_id,actor,product,variant,business,offer,topic_key,question_text) on conflict(id) do nothing;
    if not exists(select 1 from public.market_product_questions where id=p_id and buyer_id=actor
      and product_id=product and variant_id=variant and business_id=business and offer_id is not distinct from offer
      and market_product_questions.question=question_text and market_product_questions.topic=topic_key) then
      raise exception 'This submission was already used for another question';
    end if;
    return p_id;
  end if;

  select * into q from public.market_product_questions where id=p_id for update;
  perform 1 from sourcing_private.members where business_id=q.business_id and user_id=actor for share;
  if not found or not sourcing_private.can_catalogue(q.business_id) then
    raise exception 'Question access denied' using errcode='42501';
  end if;
  if q.version is distinct from (p_payload->>'version')::integer then raise exception 'Question changed. Reload and review the latest version.'; end if;
  if p_action in ('draft','publish','hide') and not sourcing_private.can_manage(q.business_id) then
    raise exception 'An owner or manager must review public Q&A' using errcode='42501';
  end if;
  if p_action in ('reply','draft','publish') then
    perform 1 from public.sourcing_products where id=q.product_id for share;
    perform 1 from public.sourcing_variants where product_id=q.product_id and id=q.variant_id for share;
    perform 1 from public.sourcing_offers where id=q.offer_id for share;
    perform 1 from public.sourcing_businesses where id=q.business_id for share;
    if not sourcing_private.product_qa_eligible(q.product_id,q.variant_id,q.business_id,q.offer_id) then
      raise exception 'This product, variant or recipient is no longer available';
    end if;
  end if;
  if p_action='reply' and q.state<>'closed' then
    if answer_text is null or length(answer_text) not between 3 and 2000 then raise exception 'Enter a reply of 3 to 2,000 characters'; end if;
    update public.market_product_questions set reply=answer_text,answered_at=now(),state='replied',draft=null where id=p_id;
  elsif p_action='draft' and q.state<>'closed' and q.answered_at is not null then
    if scope is null or (q.offer_id is null and scope not in ('variant','all_variants')) or (q.offer_id is not null and scope<>'offer')
      then raise exception 'Choose an authorised publication scope'; end if;
    if question_text is null or length(question_text) not between 20 and 1000
      or answer_text is null or length(answer_text) not between 3 and 2000
      then raise exception 'Enter a public question and answer within the length limits'; end if;
    if question_text=q.question or (question_text || ' ' || answer_text) ~* '([[:alnum:]._%+-]+@[[:alnum:].-]+[.][[:alpha:]]{2,}|[+]?[0-9][0-9 ()-]{8,}[0-9])'
      then raise exception 'Rewrite the general question and remove contact details'; end if;
    update public.market_product_questions set state='review',draft=jsonb_build_object('scope',scope,'question',question_text,'answer',answer_text) where id=p_id;
  elsif p_action='publish' and q.state='review' and p_payload->'confirmed'='true'::jsonb then
    select name into source_name from public.sourcing_businesses where id=q.business_id;
    insert into public.market_product_qa_publications(id,product_id,variant_id,business_id,offer_id,scope,topic,question,answer,source,answered_at)
      values(q.publication_id,q.product_id,case when q.draft->>'scope'<>'all_variants' then q.variant_id end,
        q.business_id,q.offer_id,q.draft->>'scope',q.topic,q.draft->>'question',q.draft->>'answer',source_name,q.answered_at)
    on conflict(id) do update set variant_id=excluded.variant_id,scope=excluded.scope,question=excluded.question,
      answer=excluded.answer,source=excluded.source,answered_at=excluded.answered_at,published_at=now(),hidden=false;
    update public.market_product_questions set state='published',public_visible=true where id=p_id;
  elsif p_action='hide' and q.public_visible then
    update public.market_product_qa_publications set hidden=true where id=q.publication_id;
    update public.market_product_questions set state='replied',public_visible=false where id=p_id;
  elsif p_action='close' and q.state in ('pending','replied','review') and not q.public_visible then
    update public.market_product_questions set state='closed',draft=null where id=p_id;
  else
    raise exception 'This action is unavailable in the current question state';
  end if;
  update public.market_product_questions set version=version+1 where id=p_id;
  insert into sourcing_private.product_qa_audit(question_id,actor,event,version,snapshot)
    select p_id,actor,p_action,version,draft from public.market_product_questions where id=p_id;
  return p_id;
end;
$$;
revoke all on function sourcing_private.product_qa_action(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function sourcing_private.product_qa_action(text,uuid,jsonb) to authenticated;
create function public.product_qa_action(p_action text,p_id uuid,p_payload jsonb)
returns uuid language sql security invoker set search_path='' as $$
  select sourcing_private.product_qa_action(p_action,p_id,p_payload);
$$;
revoke all on function public.product_qa_action(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.product_qa_action(text,uuid,jsonb) to authenticated;

create function public.read_product_qa(p_product text,p_variant text,p_topic text,p_search text,p_page integer)
returns setof public.market_product_qa_publications language sql stable security invoker set search_path='' as $$
  select qa.* from public.market_product_qa_publications qa
  where qa.product_id=p_product and (qa.variant_id=p_variant or qa.scope='all_variants')
    and exists(select 1 from public.sourcing_variants v where v.product_id=p_product and v.id=p_variant)
    and (p_topic='' or qa.topic=p_topic)
    and strpos(lower(qa.question || ' ' || qa.answer),lower(left(btrim(p_search),80)))>0
  order by qa.published_at desc,qa.id limit 11 offset greatest(0,least(p_page,10000))*10;
$$;
revoke all on function public.read_product_qa(text,text,text,text,integer) from public,anon,authenticated;
grant execute on function public.read_product_qa(text,text,text,text,integer) to anon,authenticated;
