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

create function public."publish-article"(p_title text,p_blocks jsonb,p_visibility text,p_comments_enabled boolean,p_cover jsonb default null)
returns uuid language plpgsql security invoker set search_path='' as $$
declare actor uuid:=auth.uid(); owner_number bigint; new_post uuid; excerpt text; gallery jsonb;
begin
 if actor is null or p_title is null or char_length(btrim(p_title)) not between 1 and 200
  or p_visibility is null or p_visibility not in ('public','friends','only_me') or p_comments_enabled is null
  or not public."article_content-valid"(p_blocks,p_cover) then raise exception 'Invalid article' using errcode='22023'; end if;
 select a.member_id into owner_number from public.accounts a where a.user_id=actor;
 if owner_number is null then raise exception 'Account unavailable' using errcode='42501'; end if;
 gallery:=public."article_media-items"(p_blocks,p_cover,owner_number);
 if gallery is null or not public."article_media-ready"(gallery) then raise exception 'Invalid article media' using errcode='22023'; end if;
 select coalesce(btrim(regexp_replace(string_agg(b.value->>'text',' ' order by b.ordinality),'[[:space:]]+',' ','g')),'') into excerpt
 from jsonb_array_elements(p_blocks) with ordinality as b(value,ordinality);
 if char_length(excerpt)>280 then excerpt:=rtrim(left(excerpt,279))||'…'; end if;
 insert into public.feed_posts(author_id,"author_member-id",body,visibility,comments_enabled,media_items)
 values(actor,owner_number,excerpt,p_visibility,p_comments_enabled,gallery) returning id into new_post;
 insert into public.articles(post_id,title,blocks,cover) values(new_post,btrim(p_title),p_blocks,p_cover);
 return new_post;
end;
$$;
revoke all on function public."publish-article"(text,jsonb,text,boolean,jsonb) from public,anon;
grant execute on function public."publish-article"(text,jsonb,text,boolean,jsonb) to authenticated;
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
grant select,insert,update,delete on public.article_drafts to authenticated;
create policy "article_drafts-own" on public.article_drafts for all to authenticated
 using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()) and exists(
  select 1 from public.accounts a where a.user_id=article_drafts.user_id and public."article_media-items"(article_drafts.blocks,article_drafts.cover,a.member_id) is not null
 ));
create policy "article_drafts-active" on public.article_drafts as restrictive for all to authenticated
 using((select security_private.allowed())) with check((select security_private.allowed()));

create function public."publish_article-draft"(p_id uuid,p_revision bigint default null)
returns uuid language plpgsql security invoker set search_path='' as $$
declare d public.article_drafts%rowtype; new_post uuid;
begin
 select * into d from public.article_drafts where id=p_id and user_id=(select auth.uid()) for update;
 if not found then raise exception 'Draft unavailable' using errcode='42501'; end if;
 if p_revision is null or p_revision<0 or d.revision<>p_revision then raise exception 'Draft changed' using errcode='40001'; end if;
 new_post:=public."publish-article"(d.title,d.blocks,d.visibility,d.comments_enabled,d.cover);
 delete from public.article_drafts where id=d.id and user_id=(select auth.uid());
 if not found then raise exception 'Draft unavailable' using errcode='42501'; end if;
 return new_post;
end;
$$;
revoke all on function public."publish_article-draft"(uuid,bigint) from public,anon;
grant execute on function public."publish_article-draft"(uuid,bigint) to authenticated;
commit;
