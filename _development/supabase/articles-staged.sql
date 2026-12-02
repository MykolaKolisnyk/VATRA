-- Staged operation for isolated tests only. Do not apply to production.
begin;
-- Article media is a private post gallery. No raw URLs or foreign member paths.
create function public."article_media-items"(blocks jsonb, cover jsonb, owner_number bigint default null)
returns jsonb language plpgsql immutable security invoker set search_path='' as $fn$
declare item jsonb; kind text; path text; preview text; gallery jsonb:='[]'; used text[]:='{}'; videos integer:=0;
begin
 if blocks is null or jsonb_typeof(blocks) is distinct from 'array' then return null; end if;
 if jsonb_array_length(blocks)>1000 or octet_length(blocks::text)>1500000 then return null; end if;
 if cover is not null and (jsonb_typeof(cover) is distinct from 'object' or cover->>'media_kind' is distinct from 'image') then return null; end if;
 for item in
  select value from (select 0::bigint as ord,cover as value where cover is not null
   union all select ordinality,value->'media' from jsonb_array_elements(blocks) with ordinality where value->>'type'='media') as entries order by ord
 loop
  if jsonb_typeof(item) is distinct from 'object' or item-'media_kind'-'media_path'-'preview_path'<>'{}'::jsonb
   or jsonb_typeof(item->'media_kind') is distinct from 'string' or jsonb_typeof(item->'media_path') is distinct from 'string' then return null; end if;
  kind:=item->>'media_kind';path:=item->>'media_path';preview:=item->>'preview_path';
  if kind not in ('image','video') or path !~ '^[1-9][0-9]{0,18}/posts/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|png|webp|mp4|webm)$'
   or (kind='image' and path !~ '[.](jpg|png|webp)$') or (kind='video' and path !~ '[.](mp4|webm)$')
   or (owner_number is not null and split_part(path,'/',1)<>owner_number::text) then return null; end if;
  if item ? 'preview_path' and (kind<>'image' or jsonb_typeof(item->'preview_path') is distinct from 'string'
   or preview !~ '^[1-9][0-9]{0,18}/posts/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.]webp$'
   or split_part(preview,'/',1)<>split_part(path,'/',1) or preview=path) then return null; end if;
  -- The same exact image may be both the cover and an inline block.
  if gallery @> jsonb_build_array(item) then
   if not exists(select 1 from jsonb_array_elements(gallery) g where g.value=item) then return null;end if;
   continue;
  end if;
  if path=any(used) or (preview is not null and preview=any(used)) then return null;end if;
  used:=array_append(used,path);if preview is not null then used:=array_append(used,preview);end if;
  gallery:=gallery||jsonb_build_array(item);
  if kind='video' then videos:=videos+1;end if;
  if jsonb_array_length(gallery)>12 or videos>4 then return null;end if;
 end loop;
 return gallery;
end;
$fn$;
revoke all on function public."article_media-items"(jsonb,jsonb,bigint) from public,anon;
grant execute on function public."article_media-items"(jsonb,jsonb,bigint) to authenticated;

create function public."article_media-ready"(gallery jsonb)
returns boolean language sql stable security invoker set search_path='' as $fn$
 select gallery is not null and not exists(
  select 1 from jsonb_array_elements(gallery) g where
   not exists(select 1 from storage.objects o where o.name=g.value->>'media_path' and o.bucket_id=case g.value->>'media_kind' when 'image' then 'post-images' else 'videos' end)
   or (g.value ? 'preview_path' and not exists(select 1 from storage.objects o where o.name=g.value->>'preview_path' and o.bucket_id='post-images'))
 )
$fn$;
revoke all on function public."article_media-ready"(jsonb) from public,anon;
grant execute on function public."article_media-ready"(jsonb) to authenticated;

create function public."article_content-valid"(blocks jsonb, cover jsonb, require_content boolean default true)
returns boolean language plpgsql immutable security invoker set search_path='' as $$
declare b jsonb; total integer:=0; has_text boolean:=false; v text;
begin
 if blocks is null or jsonb_typeof(blocks) is distinct from 'array' then return false; end if;
 if jsonb_array_length(blocks)>1000 or octet_length(blocks::text)>1500000 then return false; end if;
 for b in select value from jsonb_array_elements(blocks) loop
  if jsonb_typeof(b) is distinct from 'object' then return false; end if;
  if b->>'type'='media' then
   if b-'type'-'media'-'caption'<>'{}'::jsonb or jsonb_typeof(b->'caption') is distinct from 'string' or char_length(b->>'caption')>200 then return false;end if;
   v:=b->>'caption';has_text:=true;
  else
   if not coalesce(b->>'type' in ('paragraph','heading','quote','list'),false) or jsonb_typeof(b->'text') is distinct from 'string' then return false; end if;
   if b-'type'-'text'<>'{}'::jsonb then return false; end if;
   v:=b->>'text';has_text:=has_text or v ~ '[^[:space:]]';
  end if;
  total:=total+char_length(v);if total>200000 then return false;end if;
 end loop;
 return (not require_content or has_text) and public."article_media-items"(blocks,cover) is not null;
end;
$$;
revoke all on function public."article_content-valid"(jsonb,jsonb,boolean) from public,anon;
grant execute on function public."article_content-valid"(jsonb,jsonb,boolean) to authenticated;

create table public.articles (
 post_id uuid primary key references public.feed_posts(id) on delete cascade,
 title text not null check (char_length(btrim(title)) between 1 and 200),
 cover jsonb,
 blocks jsonb not null,
 draft_revision bigint check(draft_revision>=0),
 check(public."article_content-valid"(blocks,cover))
);
alter table public.articles enable row level security;
revoke all on public.articles from public,anon,authenticated;
grant select,insert on public.articles to authenticated;
create policy "articles_read-parent" on public.articles for select to authenticated using (
 exists(select 1 from public.feed_posts p where p.id=articles.post_id and p.archived_at is null and not p.is_clip and p."shared_post-id" is null)
);
create policy "articles_insert-own-parent" on public.articles for insert to authenticated with check (
 exists(select 1 from public.feed_posts p where p.id=articles.post_id and p.author_id=(select auth.uid()) and p.archived_at is null and not p.is_clip and p."shared_post-id" is null and p.poll is null
  and p.media_items=public."article_media-items"(articles.blocks,articles.cover,p."author_member-id")
  and public."article_media-ready"(p.media_items))
);
create policy "articles_active-account" on public.articles as restrictive for all to authenticated
 using ((select security_private.allowed())) with check ((select security_private.allowed()));

create function public."publish-article"(p_title text,p_blocks jsonb,p_visibility text,p_comments_enabled boolean,p_cover jsonb default null,p_draft_id uuid default null,p_draft_revision bigint default null)
returns uuid language plpgsql security invoker set search_path='' as $$
declare actor uuid:=auth.uid(); owner_number bigint; new_post uuid; excerpt text; gallery jsonb; source_draft record;
begin
 if actor is null or p_title is null or char_length(btrim(p_title)) not between 1 and 200
  or p_visibility is null or p_visibility not in ('public','friends','only_me') or p_comments_enabled is null
  or not public."article_content-valid"(p_blocks,p_cover) then raise exception 'Invalid article' using errcode='22023'; end if;
 if (p_draft_id is null)<>(p_draft_revision is null) or p_draft_revision<0 then raise exception 'Invalid draft publication' using errcode='22023'; end if;
 if p_draft_id is not null then
  select * into source_draft from public.article_drafts where id=p_draft_id and user_id=actor for update;
  if not found then raise exception 'Draft unavailable' using errcode='42501'; end if;
  if source_draft.revision<>p_draft_revision or source_draft.title is distinct from p_title
   or source_draft.blocks is distinct from p_blocks or source_draft.cover is distinct from p_cover
   or source_draft.visibility is distinct from p_visibility or source_draft.comments_enabled is distinct from p_comments_enabled
   then raise exception 'Draft changed' using errcode='40001'; end if;
 end if;
 select a.member_id into owner_number from public.accounts a where a.user_id=actor;
 if owner_number is null then raise exception 'Account unavailable' using errcode='42501'; end if;
 gallery:=public."article_media-items"(p_blocks,p_cover,owner_number);
 if gallery is null or not public."article_media-ready"(gallery) then raise exception 'Invalid article media' using errcode='22023'; end if;
 select coalesce(btrim(regexp_replace(string_agg(b.value->>'text',' ' order by b.ordinality),'[[:space:]]+',' ','g')),'') into excerpt
 from jsonb_array_elements(p_blocks) with ordinality as b(value,ordinality);
 if char_length(excerpt)>280 then excerpt:=rtrim(left(excerpt,279))||'…'; end if;
 insert into public.feed_posts(id,author_id,"author_member-id",body,visibility,comments_enabled,media_items)
 values(coalesce(p_draft_id,gen_random_uuid()),actor,owner_number,excerpt,p_visibility,p_comments_enabled,gallery) returning id into new_post;
 insert into public.articles(post_id,title,blocks,cover,draft_revision) values(new_post,btrim(p_title),p_blocks,p_cover,p_draft_revision);
 if p_draft_id is not null then
  delete from public.article_drafts where id=p_draft_id and user_id=actor and revision=p_draft_revision;
  if not found then raise exception 'Draft unavailable' using errcode='42501'; end if;
 end if;
 return new_post;
end;
$$;
revoke all on function public."publish-article"(text,jsonb,text,boolean,jsonb,uuid,bigint) from public,anon;
grant execute on function public."publish-article"(text,jsonb,text,boolean,jsonb,uuid,bigint) to authenticated;
create table public.article_drafts (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references public.accounts(user_id) on delete cascade,
 title text not null default '' check(char_length(title)<=200),
 blocks jsonb not null default '[]'::jsonb,
 cover jsonb,
 check(public."article_content-valid"(blocks,cover,false)),
 visibility text not null default 'only_me' check(visibility in ('public','friends','only_me')),
 comments_enabled boolean not null default true,
 revision bigint not null default 0 check(revision>=0),
 updated_at timestamptz not null default now()
);
create function public."article_draft-revision"()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='INSERT' then new.revision:=0; else new.revision:=old.revision+1; end if;
 new.updated_at:=clock_timestamp();
 return new;
end;
$$;
revoke all on function public."article_draft-revision"() from public,anon,authenticated;
create trigger "article_drafts-revision" before insert or update on public.article_drafts
 for each row execute function public."article_draft-revision"();
create index "article_drafts-owner-updated-idx" on public.article_drafts(user_id,updated_at desc,id);
alter table public.article_drafts enable row level security;
revoke all on public.article_drafts from public,anon,authenticated;
grant select,insert,delete on public.article_drafts to authenticated;
grant update(title,blocks,cover,visibility,comments_enabled) on public.article_drafts to authenticated;
create policy "article_drafts-own" on public.article_drafts for all to authenticated
 using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()) and exists(
  select 1 from public.accounts a where a.user_id=article_drafts.user_id and public."article_media-items"(article_drafts.blocks,article_drafts.cover,a.member_id) is not null
 ));
create policy "article_drafts-active" on public.article_drafts as restrictive for all to authenticated
 using((select security_private.allowed())) with check((select security_private.allowed()));

create policy "articles_draft-receipt" on public.articles as restrictive for insert to authenticated with check (
 draft_revision is null or exists(
  select 1 from public.article_drafts d join public.feed_posts p on p.id=d.id
  where d.id=articles.post_id and d.user_id=(select auth.uid()) and d.revision=articles.draft_revision
   and btrim(d.title)=articles.title and d.blocks=articles.blocks and d.cover is not distinct from articles.cover
   and p.author_id=d.user_id and p.visibility=d.visibility and p.comments_enabled=d.comments_enabled
 )
);

create function public."publish_article-draft"(p_id uuid,p_revision bigint default null)
returns uuid language plpgsql security invoker set search_path='' as $$
declare d public.article_drafts%rowtype; new_post uuid;
begin
 select * into d from public.article_drafts where id=p_id and user_id=(select auth.uid()) for update;
 if not found then
  select a.post_id into new_post from public.articles a join public.feed_posts p on p.id=a.post_id
   where a.post_id=p_id and a.draft_revision=p_revision and p.author_id=(select auth.uid());
  if found then return new_post; end if;
  raise exception 'Draft unavailable' using errcode='42501';
 end if;
 if p_revision is null or p_revision<0 or d.revision<>p_revision then raise exception 'Draft changed' using errcode='40001'; end if;
 return public."publish-article"(d.title,d.blocks,d.visibility,d.comments_enabled,d.cover,d.id,d.revision);
end;
$$;
revoke all on function public."publish_article-draft"(uuid,bigint) from public,anon;
grant execute on function public."publish_article-draft"(uuid,bigint) to authenticated;
-- Reuse the production cleanup queue. Serialize reference creation against a cleanup lease.
create function private."guard_article-media"()
returns trigger language plpgsql security definer set search_path='' as $guard$
declare owner_number bigint; gallery jsonb; attachment record; actor uuid:=auth.uid();
begin
 if tg_op not in ('INSERT','UPDATE') or actor is null then raise exception 'Invalid article media context' using errcode='42501';end if;
 if tg_relid='public.article_drafts'::regclass then
  if new.user_id is distinct from actor then raise exception 'Draft unavailable' using errcode='42501';end if;
  select a.member_id into owner_number from public.accounts a where a.user_id=actor;
 elsif tg_relid='public.articles'::regclass and tg_op='INSERT' then
  select p."author_member-id" into owner_number from public.feed_posts p where p.id=new.post_id and p.author_id=actor;
 else raise exception 'Invalid article media context' using errcode='42501';end if;
 if owner_number is null then raise exception 'Account unavailable' using errcode='42501';end if;
 gallery:=public."article_media-items"(new.blocks,new.cover,owner_number);
 if gallery is null then raise exception 'Invalid article media' using errcode='42501';end if;
 for attachment in
  select distinct bucket,object_path from (
   select case g.value->>'media_kind' when 'image' then 'post-images' else 'videos' end as bucket,g.value->>'media_path' as object_path from jsonb_array_elements(gallery) g
   union all select 'post-images',g.value->>'preview_path' from jsonb_array_elements(gallery) g where g.value ? 'preview_path'
  ) paths order by bucket,object_path
 loop
  perform pg_advisory_xact_lock(hashtextextended(attachment.bucket||':'||attachment.object_path,61202));
  if exists(select 1 from private."post_media-cleanup-queue" q where q.bucket=attachment.bucket and q.object_path=attachment.object_path and q.lease_id is not null) then
   raise exception 'Article media cleanup in progress' using errcode='40001';
  end if;
  if not exists(select 1 from storage.objects o where o.bucket_id=attachment.bucket and o.name=attachment.object_path) then
   raise exception 'Article media unavailable' using errcode='22023';
  end if;
 end loop;
 return new;
end;
$guard$;
revoke all on function private."guard_article-media"() from public,anon,authenticated,service_role;
create trigger "article_drafts-media-guard" before insert or update of blocks,cover on public.article_drafts
 for each row execute function private."guard_article-media"();
create trigger "articles_media-guard" before insert on public.articles
 for each row execute function private."guard_article-media"();

-- Only previously persisted references enter the existing cleanup queue.
create function private."queue_article-media"()
returns trigger language plpgsql security definer set search_path='' as $queue$
declare before_items jsonb; after_items jsonb:='[]'; attachment record;
begin
 if tg_relid<>'public.article_drafts'::regclass or tg_op not in ('UPDATE','DELETE') then raise exception 'Invalid article cleanup trigger';end if;
 before_items:=public."article_media-items"(old.blocks,old.cover);
 if tg_op='UPDATE' then after_items:=public."article_media-items"(new.blocks,new.cover);end if;
 if before_items is null or after_items is null then raise exception 'Invalid article media references';end if;
 for attachment in
  with old_paths as (
   select g.value->>'media_kind' as kind,g.value->>'media_path' as object_path from jsonb_array_elements(before_items) g
   union select 'image',g.value->>'preview_path' from jsonb_array_elements(before_items) g where g.value ? 'preview_path'
  ), new_paths as (
   select g.value->>'media_path' as object_path from jsonb_array_elements(after_items) g
   union select g.value->>'preview_path' from jsonb_array_elements(after_items) g where g.value ? 'preview_path'
  )
  select distinct o.kind,o.object_path from old_paths o
  where not exists(select 1 from new_paths n where n.object_path=o.object_path)
  and not exists(select 1 from public.feed_posts p where p.media_path=o.object_path or p.media_items @> jsonb_build_array(jsonb_build_object('media_path',o.object_path)) or p.media_items @> jsonb_build_array(jsonb_build_object('preview_path',o.object_path)))
 loop
  perform private."queue_post-media"(split_part(attachment.object_path,'/',1)::bigint,'posts',attachment.kind,attachment.object_path);
 end loop;
 return old;
end;
$queue$;
revoke all on function private."queue_article-media"() from public,anon,authenticated,service_role;
create trigger "article_drafts-media-cleanup" after update of blocks,cover or delete on public.article_drafts
 for each row execute function private."queue_article-media"();

-- Containment checks use indexes instead of expanding every draft for each queued object.
create index "article_drafts-block-media-idx" on public.article_drafts using gin(blocks jsonb_path_ops);
create index "article_drafts-cover-media-idx" on public.article_drafts using gin(cover jsonb_path_ops);

create function private."article_media-referenced"(p_path text)
returns boolean language sql stable security definer set search_path='' as $refs$
 select exists(select 1 from public.article_drafts d where
  d.cover @> jsonb_build_object('media_path',p_path) or d.cover @> jsonb_build_object('preview_path',p_path)
  or d.blocks @> jsonb_build_array(jsonb_build_object('media',jsonb_build_object('media_path',p_path)))
  or d.blocks @> jsonb_build_array(jsonb_build_object('media',jsonb_build_object('preview_path',p_path))))
$refs$;
revoke all on function private."article_media-referenced"(text) from public,anon,authenticated,service_role;

-- The existing service-only RPC retains its name, signature, token and grants.
do $preflight$
begin
 if to_regclass('private."post_media-cleanup-queue"') is null
 or to_regprocedure('private."queue_post-media"(bigint,text,text,text)') is null
 or to_regprocedure('public."claim_post-media-cleanup"(text)') is null
 or has_function_privilege('authenticated','public."claim_post-media-cleanup"(text)','execute')
 or has_function_privilege('anon','public."claim_post-media-cleanup"(text)','execute')
 or not has_function_privilege('service_role','public."claim_post-media-cleanup"(text)','execute')
 then raise exception 'Unexpected cleanup worker contract';end if;
end;
$preflight$;
create or replace function public."claim_post-media-cleanup"(p_token text)
returns table(bucket text, object_path text, lease_id uuid)
language plpgsql security definer set search_path='' as $claim$
declare candidate record;
begin
 if p_token is null or not exists(select 1 from vault.decrypted_secrets s where s.name='vatra_post_media_cleanup_token' and s.decrypted_secret=p_token) then raise exception 'Unauthorized' using errcode='42501';end if;
 for candidate in
  select q.bucket,q.object_path from private."post_media-cleanup-queue" q
  where q.run_after<=now()
  and not exists(select 1 from public.feed_posts p where p.media_path=q.object_path or p.media_items @> jsonb_build_array(jsonb_build_object('media_path',q.object_path)) or p.media_items @> jsonb_build_array(jsonb_build_object('preview_path',q.object_path)))
  and not exists(select 1 from public.community_posts p where p.media_path=q.object_path or p.media_items @> jsonb_build_array(jsonb_build_object('media_path',q.object_path)) or p.media_items @> jsonb_build_array(jsonb_build_object('preview_path',q.object_path)))
  and not exists(select 1 from public.post_comments c where c.media_path=q.object_path)
  and not private."article_media-referenced"(q.object_path)
  order by q.run_after limit 50 for update of q skip locked
 loop
  if not pg_try_advisory_xact_lock(hashtextextended(candidate.bucket||':'||candidate.object_path,61202)) then continue;end if;
  if private."article_media-referenced"(candidate.object_path)
   or exists(select 1 from public.feed_posts p where p.media_path=candidate.object_path or p.media_items @> jsonb_build_array(jsonb_build_object('media_path',candidate.object_path)) or p.media_items @> jsonb_build_array(jsonb_build_object('preview_path',candidate.object_path)))
   or exists(select 1 from public.community_posts p where p.media_path=candidate.object_path or p.media_items @> jsonb_build_array(jsonb_build_object('media_path',candidate.object_path)) or p.media_items @> jsonb_build_array(jsonb_build_object('preview_path',candidate.object_path)))
   or exists(select 1 from public.post_comments c where c.media_path=candidate.object_path) then continue;end if;
  return query update private."post_media-cleanup-queue" q set lease_id=gen_random_uuid(),attempts=q.attempts+1,run_after=now()+interval '15 minutes'
   where q.bucket=candidate.bucket and q.object_path=candidate.object_path returning q.bucket,q.object_path,q.lease_id;
 end loop;
end;
$claim$;
revoke all on function public."claim_post-media-cleanup"(text) from public,anon,authenticated;
grant execute on function public."claim_post-media-cleanup"(text) to service_role;
commit;
