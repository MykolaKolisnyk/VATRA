-- Staged operation for isolated tests only. Do not apply to production.
begin;
create function public.vatra_article_text_valid(blocks jsonb, require_content boolean default true)
returns boolean language plpgsql immutable security invoker set search_path='' as $$
declare b jsonb; total integer:=0; has_text boolean:=false; v text;
begin
 if blocks is null or jsonb_typeof(blocks) is distinct from 'array' then return false; end if;
 if jsonb_array_length(blocks)>1000 or octet_length(blocks::text)>1500000 then return false; end if;
 for b in select value from jsonb_array_elements(blocks) loop
  if jsonb_typeof(b) is distinct from 'object' then return false; end if;
  if not coalesce(b->>'type' in ('paragraph','heading','quote','list'),false) or jsonb_typeof(b->'text') is distinct from 'string' then return false; end if;
  if b-'type'-'text'<>'{}'::jsonb then return false; end if;
  v:=b->>'text'; total:=total+char_length(v);
  if total>200000 then return false; end if;
  has_text:=has_text or v ~ '[^[:space:]]';
 end loop;
 return not require_content or has_text;
end;
$$;
revoke all on function public.vatra_article_text_valid(jsonb,boolean) from public,anon;
grant execute on function public.vatra_article_text_valid(jsonb,boolean) to authenticated;

create table public.articles (
 post_id uuid primary key references public.feed_posts(id) on delete cascade,
 title text not null check (char_length(btrim(title)) between 1 and 200),
 blocks jsonb not null check(public.vatra_article_text_valid(blocks))
);
alter table public.articles enable row level security;
revoke all on public.articles from public,anon,authenticated;
grant select,insert on public.articles to authenticated;
create policy articles_read_parent on public.articles for select to authenticated using (
 exists(select 1 from public.feed_posts p where p.id=articles.post_id and p.archived_at is null and not p.is_clip and p.shared_post_id is null)
);
create policy articles_insert_own_parent on public.articles for insert to authenticated with check (
 exists(select 1 from public.feed_posts p where p.id=articles.post_id and p.author_id=(select auth.uid()) and p.archived_at is null and not p.is_clip and p.shared_post_id is null and p.poll is null)
);
create policy articles_active_account on public.articles as restrictive for all to authenticated
 using ((select vatra_security_private.allowed())) with check ((select vatra_security_private.allowed()));

create function public.vatra_publish_text_article(p_title text,p_blocks jsonb,p_visibility text,p_comments_enabled boolean)
returns uuid language plpgsql security invoker set search_path='' as $$
declare actor uuid:=auth.uid(); owner_number bigint; new_post uuid; excerpt text;
begin
 if actor is null or p_title is null or char_length(btrim(p_title)) not between 1 and 200
  or p_visibility is null or p_visibility not in ('public','friends','only_me') or p_comments_enabled is null
  or not public.vatra_article_text_valid(p_blocks) then raise exception 'Invalid article' using errcode='22023'; end if;
 select a.vatra_id into owner_number from public.accounts a where a.user_id=actor;
 if owner_number is null then raise exception 'Account unavailable' using errcode='42501'; end if;
 select btrim(regexp_replace(string_agg(b.value->>'text',' ' order by b.ordinality),'[[:space:]]+',' ','g')) into excerpt
 from jsonb_array_elements(p_blocks) with ordinality as b(value,ordinality);
 if char_length(excerpt)>280 then excerpt:=rtrim(left(excerpt,279))||'…'; end if;
 insert into public.feed_posts(author_id,author_vatra_id,body,visibility,comments_enabled)
 values(actor,owner_number,excerpt,p_visibility,p_comments_enabled) returning id into new_post;
 insert into public.articles(post_id,title,blocks) values(new_post,btrim(p_title),p_blocks);
 return new_post;
end;
$$;
revoke all on function public.vatra_publish_text_article(text,jsonb,text,boolean) from public,anon;
grant execute on function public.vatra_publish_text_article(text,jsonb,text,boolean) to authenticated;
create table public.article_drafts (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references public.accounts(user_id) on delete cascade,
 title text not null default '' check(char_length(title)<=200),
 blocks jsonb not null default '[]'::jsonb check(public.vatra_article_text_valid(blocks,false)),
 visibility text not null default 'only_me' check(visibility in ('public','friends','only_me')),
 comments_enabled boolean not null default true,
 revision bigint not null default 0 check(revision>=0),
 updated_at timestamptz not null default now()
);
create function public.vatra_article_draft_revision()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='INSERT' then new.revision:=0; else new.revision:=old.revision+1; end if;
 new.updated_at:=clock_timestamp();
 return new;
end;
$$;
revoke all on function public.vatra_article_draft_revision() from public,anon,authenticated;
create trigger article_drafts_revision before insert or update on public.article_drafts
 for each row execute function public.vatra_article_draft_revision();
create index article_drafts_owner_updated_idx on public.article_drafts(user_id,updated_at desc,id);
alter table public.article_drafts enable row level security;
revoke all on public.article_drafts from public,anon,authenticated;
grant select,insert,update,delete on public.article_drafts to authenticated;
create policy article_drafts_own on public.article_drafts for all to authenticated
 using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
create policy article_drafts_active on public.article_drafts as restrictive for all to authenticated
 using((select vatra_security_private.allowed())) with check((select vatra_security_private.allowed()));

create function public.vatra_publish_article_draft(p_id uuid,p_revision bigint default null)
returns uuid language plpgsql security invoker set search_path='' as $$
declare d public.article_drafts%rowtype; new_post uuid;
begin
 select * into d from public.article_drafts where id=p_id and user_id=(select auth.uid()) for update;
 if not found then raise exception 'Draft unavailable' using errcode='42501'; end if;
 if p_revision is not null and d.revision<>p_revision then raise exception 'Draft changed' using errcode='40001'; end if;
 new_post:=public.vatra_publish_text_article(d.title,d.blocks,d.visibility,d.comments_enabled);
 delete from public.article_drafts where id=d.id and user_id=(select auth.uid());
 if not found then raise exception 'Draft unavailable' using errcode='42501'; end if;
 return new_post;
end;
$$;
revoke all on function public.vatra_publish_article_draft(uuid,bigint) from public,anon;
grant execute on function public.vatra_publish_article_draft(uuid,bigint) to authenticated;
commit;
