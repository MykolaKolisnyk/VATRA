-- Disposable CI fixture only. Never run against the live project.
-- Minimal synthetic accounts, comments, visibility and notifications.
-- The four routine definitions below are snapshots of the reviewed live bodies;
-- the parent visibility and account-active predicates are fixture substitutes.
do $roles$ begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
 if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role nologin; end if;
end $roles$;
create schema auth;
create schema private;
create schema security_private;
create function auth.uid() returns uuid language sql stable as $fn$
 select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$fn$;
create function security_private.allowed() returns boolean language sql stable as $fn$
 select coalesce(current_setting('test.account_active',true),'')='yes'
$fn$;
grant usage on schema public,auth,security_private to authenticated;
grant usage on schema public to anon,service_role;
grant execute on function auth.uid(),security_private.allowed() to authenticated;
create table auth.users(id uuid primary key);
create table public.accounts(user_id uuid primary key references auth.users(id),vatra_id bigint unique not null);
create table public.friendships(id uuid primary key,requester_id bigint,recipient_id bigint,status text);
create table public.avatar_comments(id uuid primary key,author_vatra_id bigint not null,owner_vatra_id bigint not null,avatar_path text not null,body text not null,created_at timestamptz not null default now(),moderation_status text not null default 'visible',fixture_private boolean not null default false);
create table public.post_comments(id uuid primary key,author_vatra_id bigint not null,post_kind text not null,post_id uuid not null,parent_comment_id uuid,media_kind text,media_path text,body text not null,created_at timestamptz not null default now(),moderation_status text not null default 'visible',fixture_private boolean not null default false);
create table public.feed_posts(id uuid primary key,author_vatra_id bigint);
create table public.community_posts(id uuid primary key,author_vatra_id bigint);
create table public.member_notifications(recipient_vatra_id bigint not null,actor_vatra_id bigint not null,kind text,target_kind text,target_id uuid,context_id uuid,avatar_owner_vatra_id bigint,event_key text not null,unique(recipient_vatra_id,event_key));
grant select on public.accounts,public.friendships,public.avatar_comments,public.post_comments to authenticated;
alter table public.avatar_comments enable row level security;
alter table public.post_comments enable row level security;
create policy fixture_visible_avatar on public.avatar_comments for select to authenticated using(not fixture_private or exists(select 1 from public.accounts a where a.user_id=auth.uid() and a.vatra_id=author_vatra_id));
create policy fixture_visible_post on public.post_comments for select to authenticated using(not fixture_private or exists(select 1 from public.accounts a where a.user_id=auth.uid() and a.vatra_id=author_vatra_id));
create table public.avatar_comment_likes(comment_id uuid not null references public.avatar_comments(id) on delete cascade,liker_id uuid not null default auth.uid() references auth.users(id) on delete cascade,created_at timestamptz not null default now(),primary key(comment_id,liker_id));
alter table public.avatar_comment_likes enable row level security;
revoke all on public.avatar_comment_likes from public,anon,authenticated;
grant select,insert,delete on public.avatar_comment_likes to authenticated;
grant all on public.avatar_comment_likes to service_role;
grant maintain on public.avatar_comment_likes to anon,authenticated;
create policy fixture_read on public.avatar_comment_likes for select to authenticated using(exists(select 1 from public.avatar_comments c where c.id=avatar_comment_likes.comment_id));
create policy fixture_insert on public.avatar_comment_likes for insert to authenticated with check(liker_id=(select auth.uid()) and exists(select 1 from public.avatar_comments c where c.id=avatar_comment_likes.comment_id));
create policy fixture_delete on public.avatar_comment_likes for delete to authenticated using(liker_id=(select auth.uid()));
create policy fixture_active on public.avatar_comment_likes as restrictive for all to authenticated using((select security_private.allowed())) with check((select security_private.allowed()));
create table public.post_comment_likes(comment_id uuid not null references public.post_comments(id) on delete cascade,liker_id uuid not null default auth.uid() references auth.users(id) on delete cascade,created_at timestamptz not null default now(),primary key(comment_id,liker_id));
alter table public.post_comment_likes enable row level security;
revoke all on public.post_comment_likes from public,anon,authenticated;
grant select,insert,delete on public.post_comment_likes to authenticated;
grant all on public.post_comment_likes to service_role;
grant maintain on public.post_comment_likes to anon,authenticated;
create policy fixture_read on public.post_comment_likes for select to authenticated using(exists(select 1 from public.post_comments c where c.id=post_comment_likes.comment_id));
create policy fixture_insert on public.post_comment_likes for insert to authenticated with check(liker_id=(select auth.uid()) and exists(select 1 from public.post_comments c where c.id=post_comment_likes.comment_id));
create policy fixture_delete on public.post_comment_likes for delete to authenticated using(liker_id=(select auth.uid()));
create policy fixture_active on public.post_comment_likes as restrictive for all to authenticated using((select security_private.allowed())) with check((select security_private.allowed()));
CREATE OR REPLACE FUNCTION public."avatar_comment-page"(p_owner bigint, p_avatar_path text, p_sort text DEFAULT 'relevant'::text, p_offset integer DEFAULT 0, p_limit integer DEFAULT 12)
 RETURNS TABLE(id uuid, author_vatra_id bigint, body text, created_at timestamp with time zone, moderation_status text, likes bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
 SELECT c.id,c.author_vatra_id,c.body,c.created_at,c.moderation_status,
  (SELECT count(*) FROM public.avatar_comment_likes cl WHERE cl.comment_id=c.id) AS likes
 FROM public.avatar_comments c
 WHERE c.owner_vatra_id=p_owner AND c.avatar_path=p_avatar_path
  AND (p_sort='all' OR c.moderation_status='visible')
 ORDER BY
  CASE WHEN p_sort='relevant' AND EXISTS(
   SELECT 1 FROM public.friendships f
   JOIN public.accounts a ON a.user_id=(SELECT auth.uid())
   WHERE f.status='accepted'
    AND ((f.requester_id=a.vatra_id AND f.recipient_id=c.author_vatra_id)
     OR (f.recipient_id=a.vatra_id AND f.requester_id=c.author_vatra_id))
  ) THEN 1 ELSE 0 END DESC,
  CASE WHEN p_sort='relevant' THEN
   (SELECT count(*) FROM public.avatar_comment_likes cl WHERE cl.comment_id=c.id)
  ELSE 0 END DESC,
  c.created_at DESC,c.id DESC
 LIMIT least(greatest(coalesce(p_limit,12),1),12)
 OFFSET least(greatest(coalesce(p_offset,0),0),10000)
$function$;

CREATE OR REPLACE FUNCTION public."comment_thread-page"(p_kind text, p_post_id uuid, p_sort text DEFAULT 'relevant'::text, p_offset integer DEFAULT 0, p_limit integer DEFAULT 12, p_parent uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, author_vatra_id bigint, body text, created_at timestamp with time zone, moderation_status text, likes bigint, parent_comment_id uuid, media_kind text, media_path text)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
 WITH friend_ids AS MATERIALIZED (
  SELECT CASE
   WHEN f.requester_id = a.vatra_id THEN f.recipient_id
   ELSE f.requester_id
  END AS friend_id
  FROM public.friendships f
  JOIN public.accounts a ON a.user_id = (SELECT auth.uid())
  WHERE p_parent IS NULL AND p_sort = 'relevant'
   AND f.status = 'accepted'
   AND (f.requester_id = a.vatra_id OR f.recipient_id = a.vatra_id)
 )
 SELECT c.id,c.author_vatra_id,c.body,c.created_at,c.moderation_status,
  comment_likes.likes,c.parent_comment_id,c.media_kind,c.media_path
 FROM public.post_comments c
 LEFT JOIN LATERAL (
  SELECT count(*)::bigint AS likes
  FROM public.post_comment_likes cl
  WHERE cl.comment_id = c.id
 ) comment_likes ON true
 WHERE c.post_kind = p_kind AND c.post_id = p_post_id
  AND ((p_parent IS NULL AND c.parent_comment_id IS NULL)
    OR (p_parent IS NOT NULL AND c.parent_comment_id = p_parent))
  AND (p_sort = 'all' OR c.moderation_status = 'visible')
 ORDER BY
  CASE WHEN p_parent IS NOT NULL THEN c.created_at END ASC NULLS LAST,
  CASE WHEN p_parent IS NULL AND p_sort = 'relevant'
    AND c.author_vatra_id IN (SELECT friend_id FROM friend_ids)
   THEN 1 ELSE 0 END DESC,
  CASE WHEN p_parent IS NULL AND p_sort = 'relevant'
   THEN comment_likes.likes ELSE 0 END DESC,
  c.created_at DESC,c.id DESC
 LIMIT least(greatest(coalesce(p_limit,12),1),12)
 OFFSET least(greatest(coalesce(p_offset,0),0),10000)
$function$;

CREATE OR REPLACE FUNCTION public.comment_page(p_kind text, p_post_id uuid, p_sort text DEFAULT 'relevant'::text, p_offset integer DEFAULT 0, p_limit integer DEFAULT 12)
 RETURNS TABLE(id uuid, author_vatra_id bigint, body text, created_at timestamp with time zone, moderation_status text, likes bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
 select c.id,c.author_vatra_id,c.body,c.created_at,c.moderation_status,
  (select count(*) from public.post_comment_likes cl where cl.comment_id=c.id) as likes
 from public.post_comments c
 where c.post_kind=p_kind and c.post_id=p_post_id
  and c.parent_comment_id is null
  and (p_sort='all' or c.moderation_status='visible')
 order by
  case when p_sort='relevant' and exists (
   select 1 from public.friendships f
   join public.accounts a on a.user_id=(select auth.uid())
   where f.status='accepted'
    and ((f.requester_id=a.vatra_id and f.recipient_id=c.author_vatra_id)
     or (f.recipient_id=a.vatra_id and f.requester_id=c.author_vatra_id))
  ) then 1 else 0 end desc,
  case when p_sort='relevant' then
   (select count(*) from public.post_comment_likes cl where cl.comment_id=c.id)
  else 0 end desc,
  c.created_at desc,c.id desc
 limit least(greatest(coalesce(p_limit,12),1),12)
 offset least(greatest(coalesce(p_offset,0),0),10000)
$function$;

CREATE OR REPLACE FUNCTION private."emit_member-notification"()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_recipient bigint;
 v_actor bigint;
 v_kind text;
 v_target_kind text;
 v_target uuid;
 v_context uuid;
 v_avatar_owner bigint;
 v_event_key text;
begin
 if tg_table_name='friendships' then
  if tg_op='INSERT' and new.status='pending' then
   v_recipient:=new.recipient_id;
   v_actor:=new.requester_id;
   v_kind:='friend_request';v_target_kind:='friend';v_target:=new.id;
   v_event_key:='friend_request:'||new.id::text;
  elsif tg_op='UPDATE' and new.status='accepted' and old.status='pending' then
   v_recipient:=new.requester_id;
   v_actor:=new.recipient_id;
   v_kind:='friend_accepted';v_target_kind:='friend';v_target:=new.id;
   v_event_key:='friend_accepted:'||new.id::text;
  else return new;end if;

 elsif tg_table_name='post_likes' and tg_op='INSERT' then
  select a.vatra_id into v_actor from public.accounts a where a.user_id=new.liker_id;
  if new.post_kind='person' then
   select p.author_vatra_id into v_recipient from public.feed_posts p where p.id=new.post_id;
  elsif new.post_kind='group' then
   select p.author_vatra_id into v_recipient from public.community_posts p where p.id=new.post_id;
  else return new;end if;
  v_kind:='post_like';v_target_kind:=new.post_kind;
  v_target:=new.post_id;v_context:=new.post_id;
  v_event_key:='post_like:'||new.post_kind||':'||new.post_id||':'||new.liker_id;

 elsif tg_table_name='post_comment_likes' and tg_op='INSERT' then
  select a.vatra_id into v_actor from public.accounts a where a.user_id=new.liker_id;
  select c.author_vatra_id,c.id,c.post_id
   into v_recipient,v_target,v_context
   from public.post_comments c where c.id=new.comment_id;
  v_kind:='comment_like';v_target_kind:='post_comment';
  v_event_key:='post_comment_like:'||new.comment_id||':'||new.liker_id;

 elsif tg_table_name='avatar_likes' and tg_op='INSERT' then
  select a.vatra_id into v_actor from public.accounts a where a.user_id=new.liker_id;
  v_recipient:=new.owner_vatra_id;v_avatar_owner:=new.owner_vatra_id;
  v_kind:='avatar_like';v_target_kind:='avatar';
  v_event_key:='avatar_like:'||new.owner_vatra_id||':'||new.avatar_path||':'||new.liker_id;

 elsif tg_table_name='avatar_comment_likes' and tg_op='INSERT' then
  select a.vatra_id into v_actor from public.accounts a where a.user_id=new.liker_id;
  select c.author_vatra_id,c.id,c.owner_vatra_id
   into v_recipient,v_target,v_avatar_owner from public.avatar_comments c
   where c.id=new.comment_id;
  v_kind:='avatar_comment_like';v_target_kind:='avatar_comment';
  v_event_key:='avatar_comment_like:'||new.comment_id||':'||new.liker_id;
 else
  return new;
 end if;
 if v_recipient is null or v_actor is null or v_recipient=v_actor or v_event_key is null then
  return new;
 end if;
 insert into public.member_notifications
  (recipient_vatra_id,actor_vatra_id,kind,target_kind,target_id,context_id,avatar_owner_vatra_id,event_key)
 values(v_recipient,v_actor,v_kind,v_target_kind,v_target,v_context,v_avatar_owner,v_event_key)
 on conflict(recipient_vatra_id,event_key) do nothing;
 return new;
end;
$function$;
revoke all on function private."emit_member-notification"() from public,anon,authenticated;
create trigger "notify_avatar-comment-like" after insert on public.avatar_comment_likes for each row execute function private."emit_member-notification"();
create trigger "notify_post-comment-like" after insert on public.post_comment_likes for each row execute function private."emit_member-notification"();
grant execute on function public."avatar_comment-page"(bigint,text,text,integer,integer),public.comment_page(text,uuid,text,integer,integer),public."comment_thread-page"(text,uuid,text,integer,integer,uuid) to authenticated;
