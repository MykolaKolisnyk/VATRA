CREATE OR REPLACE FUNCTION public."avatar_comment-page"(p_owner bigint, p_avatar_path text, p_sort text DEFAULT 'relevant'::text, p_offset integer DEFAULT 0, p_limit integer DEFAULT 12)
 RETURNS TABLE(id uuid, author_vatra_id bigint, body text, created_at timestamp with time zone, moderation_status text, likes bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
 SELECT c.id,c.author_vatra_id,c.body,c.created_at,c.moderation_status,
  (SELECT count(*) FROM public."avatar_comment-likes" cl WHERE cl.comment_id=c.id) AS likes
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
   (SELECT count(*) FROM public."avatar_comment-likes" cl WHERE cl.comment_id=c.id)
  ELSE 0 END DESC,
  c.created_at DESC,c.id DESC
 LIMIT least(greatest(coalesce(p_limit,12),1),12)
 OFFSET least(greatest(coalesce(p_offset,0),0),10000)
$function$;

CREATE OR REPLACE FUNCTION public."avatar_description-preserve-source"()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if (new.owner_vatra_id,new.avatar_path) is distinct from (old.owner_vatra_id,old.avatar_path) then
  raise exception 'Avatar source is immutable' using errcode='23514';
 end if;
 return new;
end $function$;

CREATE OR REPLACE FUNCTION public."claim_post-media-cleanup"(p_token text)
 RETURNS TABLE(bucket text, object_path text, lease_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if p_token is null or not exists(select 1 from vault.decrypted_secrets s where s.name='vatra_post_media_cleanup_token' and s.decrypted_secret=p_token) then raise exception 'Unauthorized' using errcode='42501'; end if;
 return query
 with next_files as (
  select q.bucket,q.object_path from private."post_media-cleanup-queue" q
  where q.run_after<=now()
  and not exists(select 1 from public.feed_posts p where p.media_path=q.object_path or p.media_items @> jsonb_build_array(jsonb_build_object('media_path',q.object_path)) or p.media_items @> jsonb_build_array(jsonb_build_object('preview_path',q.object_path)))
  and not exists(select 1 from public.community_posts p where p.media_path=q.object_path or p.media_items @> jsonb_build_array(jsonb_build_object('media_path',q.object_path)) or p.media_items @> jsonb_build_array(jsonb_build_object('preview_path',q.object_path)))
  and not exists(select 1 from public.post_comments c where c.media_path=q.object_path)
  order by q.run_after limit 50 for update of q skip locked
 )
 update private."post_media-cleanup-queue" q set lease_id=gen_random_uuid(),attempts=q.attempts+1,run_after=now()+interval '15 minutes'
 from next_files f where q.bucket=f.bucket and q.object_path=f.object_path returning q.bucket,q.object_path,q.lease_id;
end $function$;

CREATE OR REPLACE FUNCTION public.comment_page(p_kind text, p_post_id uuid, p_sort text DEFAULT 'relevant'::text, p_offset integer DEFAULT 0, p_limit integer DEFAULT 12)
 RETURNS TABLE(id uuid, author_vatra_id bigint, body text, created_at timestamp with time zone, moderation_status text, likes bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
 select c.id,c.author_vatra_id,c.body,c.created_at,c.moderation_status,
  (select count(*) from public."post_comment-likes" cl where cl.comment_id=c.id) as likes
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
   (select count(*) from public."post_comment-likes" cl where cl.comment_id=c.id)
  else 0 end desc,
  c.created_at desc,c.id desc
 limit least(greatest(coalesce(p_limit,12),1),12)
 offset least(greatest(coalesce(p_offset,0),0),10000)
$function$;

CREATE OR REPLACE FUNCTION public."comment_reply-counts"(p_kind text, p_post_id uuid, p_parents uuid[])
 RETURNS TABLE(parent_id uuid, reply_count bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  SELECT c.parent_comment_id AS parent_id, count(*)::bigint AS reply_count
  FROM public.post_comments AS c
  WHERE p_kind IN ('person', 'group')
    AND c.post_kind = p_kind
    AND c.post_id = p_post_id
    AND c.parent_comment_id = ANY(p_parents)
    AND cardinality(p_parents) BETWEEN 1 AND 24
  GROUP BY c.parent_comment_id
$function$;

CREATE OR REPLACE FUNCTION public.comment_reply_counts(p_kind text, p_post_id uuid, p_parents uuid[])
 RETURNS TABLE(parent_id uuid, reply_count bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$select * from public."comment_reply-counts"($1, $2, $3)$function$;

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
  FROM public."post_comment-likes" cl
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

CREATE OR REPLACE FUNCTION public."feed_poll-guard"()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
 IF TG_OP='UPDATE' AND NEW.poll IS DISTINCT FROM OLD.poll THEN
  RAISE EXCEPTION 'Published polls cannot be changed' USING ERRCODE='23514';
 END IF;
 IF TG_OP='INSERT' AND NEW.poll IS NOT NULL
    AND NULLIF(NEW.poll->>'closes_at','') IS NOT NULL THEN
  IF (NEW.poll->>'closes_at')::timestamptz <= now() THEN
   RAISE EXCEPTION 'Poll must close in the future' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public."finish_post-media-cleanup"(p_lease uuid, p_success boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if p_success then
  delete from private."post_media-cleanup-queue" q where q.lease_id=p_lease and not exists(select 1 from storage.objects o where o.bucket_id=q.bucket and o.name=q.object_path);
  if found then return true; end if;
 end if;
 update private."post_media-cleanup-queue" set lease_id=null,run_after=now()+interval '5 minutes' where lease_id=p_lease;
 return false;
end $function$;

CREATE OR REPLACE FUNCTION public."has_block-between"(other_vatra_id bigint)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select exists(
   select 1 from public.member_blocks b
    join public.accounts a on a.user_id=(select auth.uid())
   where (b.blocker_vatra_id=a.vatra_id and b.blocked_vatra_id=other_vatra_id)
      or (b.blocker_vatra_id=other_vatra_id and b.blocked_vatra_id=a.vatra_id)
  );
 $function$;

CREATE OR REPLACE FUNCTION public.maintenance_access()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$select security_private.is_owner() and security_private.allowed()$function$;

CREATE OR REPLACE FUNCTION public.my_restriction()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select admin_private.my_restriction(); $function$;

CREATE OR REPLACE FUNCTION public.my_sessions()
 RETURNS TABLE(browser_agent text, signed_in_at timestamp with time zone, refreshed_at timestamp with time zone, current_session boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select * from session_api.my_sessions() $function$;

CREATE OR REPLACE FUNCTION public."my_sessions-v2"()
 RETURNS TABLE(session_id uuid, browser_agent text, signed_in_at timestamp with time zone, refreshed_at timestamp with time zone, current_session boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select * from session_api.my_sessions_v2() $function$;

CREATE OR REPLACE FUNCTION public."my_sessions-v3"()
 RETURNS TABLE(session_id uuid, browser_agent text, signed_in_at timestamp with time zone, refreshed_at timestamp with time zone, current_session boolean, session_count integer)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select * from session_api.my_sessions_v3() $function$;

CREATE OR REPLACE FUNCTION public.poll_valid(value jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE option_text text;
BEGIN
 IF value IS NULL THEN RETURN true; END IF;
 IF jsonb_typeof(value) IS DISTINCT FROM 'object' THEN RETURN false; END IF;
 IF jsonb_typeof(value->'question') IS DISTINCT FROM 'string'
  OR char_length(btrim(value->>'question')) NOT BETWEEN 1 AND 240 THEN RETURN false; END IF;
 IF jsonb_typeof(value->'options') IS DISTINCT FROM 'array'
  OR jsonb_array_length(value->'options') NOT BETWEEN 2 AND 10 THEN RETURN false; END IF;
 IF jsonb_typeof(value->'multiple') IS DISTINCT FROM 'boolean'
  OR jsonb_typeof(value->'anonymous') IS DISTINCT FROM 'boolean'
  OR jsonb_typeof(value->'allow_revote') IS DISTINCT FROM 'boolean' THEN RETURN false; END IF;
 IF value ? 'closes_at' AND jsonb_typeof(value->'closes_at') NOT IN ('string','null') THEN RETURN false; END IF;
 IF EXISTS (
  SELECT 1 FROM jsonb_array_elements(value->'options') AS choices(item)
  WHERE jsonb_typeof(item) <> 'string'
 ) THEN RETURN false; END IF;
 FOR option_text IN SELECT jsonb_array_elements_text(value->'options') LOOP
  IF char_length(btrim(option_text)) NOT BETWEEN 1 AND 120 THEN RETURN false; END IF;
 END LOOP;
 IF (SELECT count(DISTINCT lower(btrim(choice))) FROM jsonb_array_elements_text(value->'options') AS answer(choice))
     <> jsonb_array_length(value->'options') THEN RETURN false; END IF;
 RETURN true;
EXCEPTION WHEN others THEN RETURN false;
END;
$function$;

CREATE OR REPLACE FUNCTION public."post_engagement-page"(p_posts jsonb)
 RETURNS TABLE(post_kind text, post_id uuid, like_count bigint, comment_count bigint, share_count bigint, viewer_liked boolean, viewer_saved boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 with requested as materialized (
  select distinct p.kind as post_kind, p.id as post_id
  from jsonb_to_recordset(case
   when jsonb_typeof(p_posts)='array' and jsonb_array_length(p_posts) between 1 and 24
    then p_posts else '[]'::jsonb end) as p(kind text,id uuid)
  where p.kind in ('person','group') and p.id is not null
 ),
 visible as materialized (
  select p.post_kind,p.post_id
  from requested p
  where (p.post_kind='person' and exists (
    select 1 from public.feed_posts f where f.id=p.post_id
  )) or (p.post_kind='group' and exists (
    select 1 from public.community_posts g where g.id=p.post_id
  ))
 ),
 likes as (
  select l.post_kind,l.post_id,count(*)::bigint as n,
   coalesce(bool_or(l.liker_id=(select auth.uid())),false) as mine
  from public.post_likes l
  join visible p on p.post_kind=l.post_kind and p.post_id=l.post_id
  group by l.post_kind,l.post_id
 ),
 comments as (
  select c.post_kind,c.post_id,count(*)::bigint as n
  from public.post_comments c
  join visible p on p.post_kind=c.post_kind and p.post_id=c.post_id
  group by c.post_kind,c.post_id
 ),
 shares as (
  select f.shared_post_kind as post_kind,f.shared_post_id as post_id,count(*)::bigint as n
  from public.feed_posts f
  join visible p on p.post_kind=f.shared_post_kind and p.post_id=f.shared_post_id
  where f.archived_at is null
  group by f.shared_post_kind,f.shared_post_id
 ),
 saves as (
  select s.post_kind,s.post_id,true as mine
  from public.post_saves s
  join visible p on p.post_kind=s.post_kind and p.post_id=s.post_id
  where s.owner_vatra_id in (
   select a.vatra_id from public.accounts a where a.user_id=(select auth.uid())
  )
  group by s.post_kind,s.post_id
 )
 select p.post_kind,p.post_id,
  coalesce(l.n,0)::bigint,coalesce(c.n,0)::bigint,coalesce(sh.n,0)::bigint,
  coalesce(l.mine,false),coalesce(s.mine,false)
 from visible p
 left join likes l on l.post_kind=p.post_kind and l.post_id=p.post_id
 left join comments c on c.post_kind=p.post_kind and c.post_id=p.post_id
 left join shares sh on sh.post_kind=p.post_kind and sh.post_id=p.post_id
 left join saves s on s.post_kind=p.post_kind and s.post_id=p.post_id
$function$;

CREATE OR REPLACE FUNCTION public.post_engagement_page(p_posts jsonb)
 RETURNS TABLE(post_kind text, post_id uuid, like_count bigint, comment_count bigint, share_count bigint, viewer_liked boolean, viewer_saved boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$select * from public."post_engagement-page"($1)$function$;

CREATE OR REPLACE FUNCTION public."register_browser-session"(expected_session uuid, browser_key uuid)
 RETURNS boolean
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select session_api.register_browser_session(expected_session,browser_key) $function$;

CREATE OR REPLACE FUNCTION public.restriction_notice(p_email text, p_code text)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$
 select restriction_private.read_notice(p_email,p_code);
$function$;

CREATE OR REPLACE FUNCTION public."revoke_browser-sessions"(target_session uuid)
 RETURNS boolean
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select session_api.revoke_browser_sessions(target_session) $function$;

CREATE OR REPLACE FUNCTION public.revoke_session(target_session uuid)
 RETURNS boolean
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select session_api.revoke_session(target_session) $function$;

CREATE OR REPLACE FUNCTION public."scheduled_post-guard"()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.publish_at<=now()+interval '2 minutes' THEN
   RAISE EXCEPTION 'Schedule at least two minutes in advance' USING ERRCODE='23514';
  END IF;
  IF NEW.status<>'queued' OR NEW.attempts<>0
   OR NEW."published_post-id" IS NOT NULL
   OR NEW.last_error IS NOT NULL OR NEW."next_attempt-at" IS NOT NULL THEN
   RAISE EXCEPTION 'Only an untouched pending post may be scheduled' USING ERRCODE='23514';
  END IF;
  NEW.created_at=now();
 ELSIF (SELECT auth.uid()) IS NOT NULL THEN
  IF NEW.author_id IS DISTINCT FROM OLD.author_id
    OR NEW.author_vatra_id IS DISTINCT FROM OLD.author_vatra_id
    OR NEW.created_at IS DISTINCT FROM OLD.created_at
    OR NEW."published_post-id" IS DISTINCT FROM OLD."published_post-id"
    OR NEW.attempts IS DISTINCT FROM OLD.attempts
    OR NEW.last_error IS DISTINCT FROM OLD.last_error
    OR NEW."next_attempt-at" IS DISTINCT FROM OLD."next_attempt-at" THEN
   RAISE EXCEPTION 'Protected schedule fields cannot be edited' USING ERRCODE='42501';
  END IF;
  IF OLD.status<>'queued' OR NEW.status NOT IN ('queued','cancelled') THEN
   RAISE EXCEPTION 'Only pending schedules can be changed or cancelled' USING ERRCODE='23514';
  END IF;
  IF NEW.status='queued' AND NEW.publish_at<=now()+interval '2 minutes' THEN
   RAISE EXCEPTION 'Schedule at least two minutes in advance' USING ERRCODE='23514';
  END IF;
 END IF;
 IF NEW.poll IS NOT NULL AND NULLIF(NEW.poll->>'closes_at','') IS NOT NULL
  AND (NEW.poll->>'closes_at')::timestamptz <= NEW.publish_at THEN
  RAISE EXCEPTION 'Poll must end after publication time' USING ERRCODE='23514';
 END IF;
 NEW.updated_at=now();
 RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.search_site(p_query text, p_limit integer DEFAULT 20)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
with args as (
 select left(btrim(coalesce(p_query,'')),120) as term, greatest(1,least(coalesce(p_limit,20),30)) as n
), q as (
 select *, '%'||replace(replace(replace(term,chr(92),chr(92)||chr(92)),'%',chr(92)||'%'),'_',chr(92)||'_')||'%' as pattern,
 substring(lower(term) from '^(?:(?:vatra *)?id *#? *)?([1-9][0-9]{0,18})$') as exact_id
 from args where char_length(term)>=2 or term ~ '^[1-9]$'
), people as (
 select p.vatra_id::text as vatra_id,p.display_name,left(p.status_text,180) as status_text,m.avatar_path,
 exists(select 1 from public.verified_accounts v where v.vatra_id=p.vatra_id) as verified
 from public.public_profiles p cross join q left join public.profile_media m on m.vatra_id=p.vatra_id
 where (q.exact_id is not null and p.vatra_id::text=q.exact_id) or (q.exact_id is null and (p.display_name ilike q.pattern or p.status_text ilike q.pattern))
 order by p.display_name,p.vatra_id limit (select n from args)
), clubs as (
 select c.club_id::text as club_id,c.name,left(c.description,180) as description
 from public.communities c cross join q where c.name ilike q.pattern or c.description ilike q.pattern
 order by c.created_at desc,c.club_id limit (select n from args)
), matches as (
 select f.id,null::text as club_id,left(f.body,220) as body,f.created_at,'person'::text as kind,coalesce(f.is_clip,false) as is_clip,
 (f.media_kind='image' or coalesce(f.media_items @> '[{"media_kind":"image"}]'::jsonb,false)) as photo,
 (f.media_kind='video' or coalesce(f.media_items @> '[{"media_kind":"video"}]'::jsonb,false)) as video
 from public.feed_posts f cross join q where f.archived_at is null and f.visibility='public' and f.body ilike q.pattern
 union all
 select c.id,c.club_id::text,left(c.body,220),c.created_at,'group',false,
 (c.media_kind='image' or coalesce(c.media_items @> '[{"media_kind":"image"}]'::jsonb,false)),
 (c.media_kind='video' or coalesce(c.media_items @> '[{"media_kind":"video"}]'::jsonb,false))
 from public.community_posts c cross join q where c.body ilike q.pattern
), posts as (select id,club_id,body,created_at,kind from matches where not is_clip order by created_at desc,id limit (select n from args)),
 clips as (select id,body,created_at from matches where is_clip order by created_at desc,id limit (select n from args)),
 photos as (select id,club_id,body,created_at,kind from matches where photo and not is_clip order by created_at desc,id limit (select n from args)),
 videos as (select id,club_id,body,created_at,kind from matches where video and not is_clip order by created_at desc,id limit (select n from args)),
 products as (
 select m.id,m.title,left(m.description,180) as description,m.price,m.currency,m.city,m.category
 from public.marketplace_listings m cross join q
 where m.status='active' and m.moderation_status='approved'
 and not market_private.is_suspended(m.seller_vatra_id)
 and not public."has_block-between"(m.seller_vatra_id)
 and (m.title ilike q.pattern or m.description ilike q.pattern or m.city ilike q.pattern or m.category ilike q.pattern)
 order by m.created_at desc,m.id limit (select n from args)
)
select jsonb_build_object(
 'people',coalesce((select jsonb_agg(to_jsonb(p)) from people p),'[]'::jsonb),
 'communities',coalesce((select jsonb_agg(to_jsonb(c)) from clubs c),'[]'::jsonb),
 'posts',coalesce((select jsonb_agg(to_jsonb(p)) from posts p),'[]'::jsonb),
 'products',coalesce((select jsonb_agg(to_jsonb(p)) from products p),'[]'::jsonb),
 'clips',coalesce((select jsonb_agg(to_jsonb(c)) from clips c),'[]'::jsonb),
 'photos',coalesce((select jsonb_agg(to_jsonb(p)) from photos p),'[]'::jsonb),
 'videos',coalesce((select jsonb_agg(to_jsonb(v)) from videos v),'[]'::jsonb)
);
$function$;

CREATE OR REPLACE FUNCTION public."set_post-pin"(p_post_id uuid, p_pin boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare owner_id uuid := auth.uid();
begin
 if owner_id is null or p_pin is null then return false; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(owner_id::text,0));
 if not exists(select 1 from public.feed_posts where id=p_post_id and author_id=owner_id and archived_at is null and not is_clip) then return false;end if;
 if p_pin then
  update public.feed_posts set pinned_at=null where author_id=owner_id and pinned_at is not null and id<>p_post_id;
 end if;
 update public.feed_posts set pinned_at=case when p_pin then pg_catalog.now() else null end where id=p_post_id and author_id=owner_id and archived_at is null and not is_clip;
 return found;
end;$function$;

CREATE OR REPLACE FUNCTION public.validate_vote()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE poll_data jsonb; vote_index smallint;
BEGIN
 -- Direct client withdrawals are checked by the DELETE policy. Do not
 -- block FK cascades when a voter or post is removed, even for closed polls.
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 IF NEW.voter_id IS DISTINCT FROM (SELECT auth.uid()) THEN
  RAISE EXCEPTION 'Vote must belong to the signed-in account' USING ERRCODE='42501';
 END IF;
 IF TG_OP='UPDATE' AND (NEW.post_id IS DISTINCT FROM OLD.post_id
  OR NEW.voter_id IS DISTINCT FROM OLD.voter_id
  OR NEW."voter_member-id" IS DISTINCT FROM OLD."voter_member-id"
  OR NEW.created_at IS DISTINCT FROM OLD.created_at) THEN
  RAISE EXCEPTION 'Vote identity cannot change' USING ERRCODE='23514';
 END IF;
 SELECT p.poll INTO poll_data FROM public.feed_posts p
  WHERE p.id=NEW.post_id AND p.archived_at IS NULL;
 IF poll_data IS NULL THEN RAISE EXCEPTION 'Poll is unavailable' USING ERRCODE='23514'; END IF;
 IF NULLIF(poll_data->>'closes_at','') IS NOT NULL
  AND (poll_data->>'closes_at')::timestamptz <= now() THEN
  RAISE EXCEPTION 'Poll is closed' USING ERRCODE='23514';
 END IF;
 IF TG_OP='UPDATE' AND (poll_data->>'allow_revote')::boolean IS FALSE THEN
  RAISE EXCEPTION 'The poll author disabled changing votes' USING ERRCODE='23514';
 END IF;
 IF coalesce(cardinality(NEW.choices),0)<1 OR cardinality(NEW.choices)>10
  OR ((poll_data->>'multiple')::boolean IS FALSE AND cardinality(NEW.choices)<>1)
  OR cardinality(NEW.choices)<>(SELECT count(DISTINCT c) FROM unnest(NEW.choices) AS c) THEN
  RAISE EXCEPTION 'Invalid number of choices' USING ERRCODE='23514';
 END IF;
 FOREACH vote_index IN ARRAY NEW.choices LOOP
  IF vote_index IS NULL OR vote_index<0
    OR vote_index>=jsonb_array_length(poll_data->'options') THEN
   RAISE EXCEPTION 'Choice is outside poll options' USING ERRCODE='23514';
  END IF;
 END LOOP;
 IF TG_OP='INSERT' THEN
  SELECT a.vatra_id INTO NEW."voter_member-id" FROM public.accounts a
   WHERE a.user_id=NEW.voter_id;
  IF NEW."voter_member-id" IS NULL THEN
   RAISE EXCEPTION 'Voter account is unavailable' USING ERRCODE='42501';
  END IF;
  NEW.created_at=now();
 END IF;
 NEW.updated_at=now();
 RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.vatra_avatar_comment_page(p_owner bigint, p_avatar_path text, p_sort text DEFAULT 'relevant'::text, p_offset integer DEFAULT 0, p_limit integer DEFAULT 12)
 RETURNS TABLE(id uuid, author_vatra_id bigint, body text, created_at timestamp with time zone, moderation_status text, likes bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$select * from public."avatar_comment-page"($1, $2, $3, $4, $5)$function$;

CREATE OR REPLACE FUNCTION public.vatra_claim_post_media_cleanup(p_token text)
 RETURNS TABLE(bucket text, object_path text, lease_id uuid)
 LANGUAGE sql
 SET search_path TO ''
AS $function$select * from public."claim_post-media-cleanup"($1)$function$;

CREATE OR REPLACE FUNCTION public.vatra_comment_thread_page(p_kind text, p_post_id uuid, p_sort text DEFAULT 'relevant'::text, p_offset integer DEFAULT 0, p_limit integer DEFAULT 12, p_parent uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, author_vatra_id bigint, body text, created_at timestamp with time zone, moderation_status text, likes bigint, parent_comment_id uuid, media_kind text, media_path text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$select * from public."comment_thread-page"($1, $2, $3, $4, $5, $6)$function$;

CREATE OR REPLACE FUNCTION public.vatra_finish_post_media_cleanup(p_lease uuid, p_success boolean)
 RETURNS boolean
 LANGUAGE sql
 SET search_path TO ''
AS $function$select public."finish_post-media-cleanup"($1, $2)$function$;

CREATE OR REPLACE FUNCTION public.vatra_my_restriction()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$select public.my_restriction()$function$;

CREATE OR REPLACE FUNCTION public.vatra_my_sessions()
 RETURNS TABLE(browser_agent text, signed_in_at timestamp with time zone, refreshed_at timestamp with time zone, current_session boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$select * from public.my_sessions()$function$;

CREATE OR REPLACE FUNCTION public.vatra_my_sessions_v2()
 RETURNS TABLE(session_id uuid, browser_agent text, signed_in_at timestamp with time zone, refreshed_at timestamp with time zone, current_session boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$select * from public."my_sessions-v2"()$function$;

CREATE OR REPLACE FUNCTION public.vatra_my_sessions_v3()
 RETURNS TABLE(session_id uuid, browser_agent text, signed_in_at timestamp with time zone, refreshed_at timestamp with time zone, current_session boolean, session_count integer)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$select * from public."my_sessions-v3"()$function$;

CREATE OR REPLACE FUNCTION public.vatra_register_browser_session(expected_session uuid, browser_key uuid)
 RETURNS boolean
 LANGUAGE sql
 SET search_path TO ''
AS $function$select public."register_browser-session"($1, $2)$function$;

CREATE OR REPLACE FUNCTION public.vatra_restriction_notice(p_email text, p_code text)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$select public.restriction_notice($1, $2)$function$;

CREATE OR REPLACE FUNCTION public.vatra_revoke_browser_sessions(target_session uuid)
 RETURNS boolean
 LANGUAGE sql
 SET search_path TO ''
AS $function$select public."revoke_browser-sessions"($1)$function$;

CREATE OR REPLACE FUNCTION public.vatra_revoke_session(target_session uuid)
 RETURNS boolean
 LANGUAGE sql
 SET search_path TO ''
AS $function$select public.revoke_session($1)$function$;

CREATE OR REPLACE FUNCTION public.vatra_set_post_pin(p_post_id uuid, p_pin boolean)
 RETURNS boolean
 LANGUAGE sql
 SET search_path TO ''
AS $function$select public."set_post-pin"($1, $2)$function$;

CREATE OR REPLACE FUNCTION public.verification_state()
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select admin_private.verification_state(); $function$;

CREATE OR REPLACE FUNCTION public.verification_submit(p_statement text)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select admin_private.verification_submit(p_statement); $function$;

CREATE OR REPLACE FUNCTION restriction_private.read_notice(p_email text, p_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare vid bigint; stamp timestamptz:=clock_timestamp(); result jsonb;
begin
 if p_email is null or char_length(p_email)>254 or p_email<>lower(btrim(p_email))
 or p_code is null or p_code !~ '^[0-9]{6,10}$' then return null; end if;
 select a.vatra_id into vid from auth.users u
 join public.accounts a on a.user_id=u.id
 join public.account_states s on s.vatra_id=a.vatra_id
 join admin_private.account_restrictions b on b.vatra_id=a.vatra_id
 where u.email=p_email and u.aud='authenticated' and not coalesce(u.is_sso_user,false)
 and u.email_confirmed_at is not null and u.deleted_at is null
 and s.state='blocked' and s.blocked_until>stamp and s.blocked_until=b.blocked_until and u.banned_until=s.blocked_until
 and u.recovery_sent_at>=b.blocked_at and u.recovery_sent_at between stamp-interval '5 minutes' and stamp;
 if vid is null then return null; end if;
 -- Serialize attempts per restricted account. A resend must not reset this window.
 update admin_private.account_restrictions b
 set notice_attempts=case when b."notice_window-at" is null or b."notice_window-at"<=stamp-interval '30 minutes' then 1 else b.notice_attempts+1 end,
 "notice_window-at"=case when b."notice_window-at" is null or b."notice_window-at"<=stamp-interval '30 minutes' then stamp else b."notice_window-at" end
 where b.vatra_id=vid and (b."notice_window-at" is null or b."notice_window-at"<=stamp-interval '30 minutes' or b.notice_attempts<5);
 if not found then return null; end if;
 -- A fresh Auth email code is proof of mailbox ownership only. Never create a session,
 -- return a recovery token or modify the managed Auth credential/token records.
 update admin_private.account_restrictions b
 set "notice_used-sent-at"=u.recovery_sent_at
 from public.accounts a join auth.users u on u.id=a.user_id
 join public.account_states s on s.vatra_id=a.vatra_id
 where b.vatra_id=vid and a.vatra_id=b.vatra_id and u.email=p_email
 and u.aud='authenticated' and not coalesce(u.is_sso_user,false)
 and u.email_confirmed_at is not null and u.deleted_at is null
 and s.state='blocked' and s.blocked_until>stamp and b.blocked_until=s.blocked_until and u.banned_until=s.blocked_until
 and u.recovery_sent_at>=b.blocked_at and u.recovery_sent_at between stamp-interval '5 minutes' and stamp
 and b."notice_used-sent-at" is distinct from u.recovery_sent_at
 and u.recovery_token in (encode(sha224(convert_to(u.email||p_code,'UTF8')),'hex'),'pkce_'||encode(sha224(convert_to(u.email||p_code,'UTF8')),'hex'))
 returning jsonb_build_object('reason',b.reason,'description',b.description,'blocked_at',b.blocked_at,'blocked_until',b.blocked_until) into result;
 return result;
end;
$function$;

CREATE OR REPLACE FUNCTION scheduler.initialize_poll()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 IF NEW.poll IS NOT NULL THEN
  INSERT INTO public."post_poll-counts"(post_id,counts)
   SELECT NEW.id,coalesce(jsonb_agg(0 ORDER BY ord),'[]'::jsonb)
    FROM jsonb_array_elements(NEW.poll->'options') WITH ORDINALITY AS opt(value,ord);
 END IF;
 RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION scheduler."publish_due-posts"()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE queued public."scheduled_feed-posts"%ROWTYPE; new_post uuid; published_count integer:=0;
BEGIN
 FOR queued IN
  SELECT * FROM public."scheduled_feed-posts"
   WHERE status='queued' AND publish_at<=now()
    AND coalesce("next_attempt-at",publish_at)<=now()
   ORDER BY publish_at,id LIMIT 25 FOR UPDATE SKIP LOCKED
 LOOP
  BEGIN
   -- The worker bypasses RLS, so enforce the same account moderation gate
   -- for the actual author rather than the worker's (empty) auth.uid().
   IF NOT EXISTS (
    SELECT 1 FROM public.accounts a
     WHERE a.user_id=queued.author_id AND a.vatra_id=queued.author_vatra_id
   ) OR EXISTS (
    SELECT 1 FROM public.account_states s WHERE s.vatra_id=queued.author_vatra_id
     AND (s.state='deleted' OR (s.state='blocked'
      AND (s.blocked_until IS NULL OR s.blocked_until>now())))
   ) THEN
    UPDATE public."scheduled_feed-posts"
     SET status='failed',last_error='Author account is not active',
      "next_attempt-at"=NULL,updated_at=now()
     WHERE id=queued.id;
    CONTINUE;
   END IF;
   INSERT INTO public.feed_posts(author_id,author_vatra_id,body,visibility,media_items,poll)
    VALUES(queued.author_id,queued.author_vatra_id,queued.body,queued.visibility,queued.media_items,queued.poll)
    RETURNING id INTO new_post;
   UPDATE public."scheduled_feed-posts"
    SET status='published',"published_post-id"=new_post,updated_at=now(),last_error=NULL
    WHERE id=queued.id;
   published_count:=published_count+1;
  EXCEPTION WHEN others THEN
   UPDATE public."scheduled_feed-posts"
    SET attempts=least(attempts+1,5),
        status=CASE WHEN attempts>=4 THEN 'failed' ELSE 'queued' END,
        "next_attempt-at"=now()+interval '5 minutes',
        last_error=left(SQLERRM,400),updated_at=now()
    WHERE id=queued.id;
  END;
 END LOOP;
 RETURN published_count;
END;
$function$;

CREATE OR REPLACE FUNCTION scheduler."refresh_vote-counts"()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE ix smallint;
BEGIN
 IF TG_OP IN ('UPDATE','DELETE') THEN
  FOREACH ix IN ARRAY OLD.choices LOOP
   UPDATE public."post_poll-counts"
    SET counts=jsonb_set(counts,ARRAY[ix::text],
      to_jsonb(greatest(0,(counts->>ix)::bigint-1)),false),
     updated_at=now()
    WHERE post_id=OLD.post_id;
  END LOOP;
 END IF;
 IF TG_OP IN ('INSERT','UPDATE') THEN
  FOREACH ix IN ARRAY NEW.choices LOOP
   UPDATE public."post_poll-counts"
    SET counts=jsonb_set(counts,ARRAY[ix::text],
      to_jsonb((counts->>ix)::bigint+1),false),
     updated_at=now()
    WHERE post_id=NEW.post_id;
  END LOOP;
 END IF;
 IF TG_OP='INSERT' THEN
  UPDATE public."post_poll-counts" SET total_voters=total_voters+1,updated_at=now() WHERE post_id=NEW.post_id;
 ELSIF TG_OP='DELETE' THEN
  UPDATE public."post_poll-counts" SET total_voters=greatest(0,total_voters-1),updated_at=now() WHERE post_id=OLD.post_id;
 END IF;
 RETURN NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION scheduler."sync_visible-poll-choices"()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 IF TG_OP IN ('UPDATE','DELETE') THEN
  DELETE FROM public."post_poll-visible-choices"
   WHERE post_id=OLD.post_id AND "voter_member-id"=OLD."voter_member-id";
 END IF;
 IF TG_OP IN ('INSERT','UPDATE') AND EXISTS (
  SELECT 1 FROM public.feed_posts p
   WHERE p.id=NEW.post_id AND (p.poll->>'anonymous')='false'
 ) THEN
  INSERT INTO public."post_poll-visible-choices"(post_id,"voter_member-id",choices)
  VALUES(NEW.post_id,NEW."voter_member-id",NEW.choices)
  ON CONFLICT(post_id,"voter_member-id") DO UPDATE
   SET choices=excluded.choices;
 END IF;
 RETURN NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION security_private.allowed()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select not exists(select 1 from public.accounts a join public.account_states s on s.vatra_id=a.vatra_id where a.user_id=auth.uid() and (s.state='deleted' or (s.state='blocked' and (s.blocked_until is null or s.blocked_until>now()))))
$function$;

CREATE OR REPLACE FUNCTION security_private.is_owner()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$select exists(select 1 from security_private.site_owner where user_id=auth.uid())$function$;

CREATE OR REPLACE FUNCTION session_api.my_sessions()
 RETURNS TABLE(browser_agent text, signed_in_at timestamp with time zone, refreshed_at timestamp with time zone, current_session boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select left(coalesce(s.user_agent,''),256),s.created_at,s.refreshed_at at time zone 'UTC',s.id::text=(auth.jwt()->>'session_id')
 from auth.sessions s
 where s.user_id=(select auth.uid())
   and (s.not_after is null or s.not_after>now())
   and exists(select 1 from auth.sessions c where c.user_id=(select auth.uid()) and c.id::text=(auth.jwt()->>'session_id') and (c.not_after is null or c.not_after>now()))
 order by (s.id::text=(auth.jwt()->>'session_id')) desc, coalesce(s.refreshed_at at time zone 'UTC',s.created_at) desc
 limit 100
$function$;

CREATE OR REPLACE FUNCTION session_api.my_sessions_v2()
 RETURNS TABLE(session_id uuid, browser_agent text, signed_in_at timestamp with time zone, refreshed_at timestamp with time zone, current_session boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select s.id,left(coalesce(s.user_agent,''),256),s.created_at,s.refreshed_at at time zone 'UTC',s.id::text=(auth.jwt()->>'session_id')
 from auth.sessions s
 where s.user_id=(select auth.uid())
 and (s.not_after is null or s.not_after>now())
 and exists(select 1 from auth.sessions c where c.user_id=(select auth.uid()) and c.id::text=(auth.jwt()->>'session_id') and (c.not_after is null or c.not_after>now()))
 order by (s.id::text=(auth.jwt()->>'session_id')) desc,coalesce(s.refreshed_at at time zone 'UTC',s.created_at) desc
 limit 100
$function$;

CREATE OR REPLACE FUNCTION session_api.my_sessions_v3()
 RETURNS TABLE(session_id uuid, browser_agent text, signed_in_at timestamp with time zone, refreshed_at timestamp with time zone, current_session boolean, session_count integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 with own_sessions as (
  select s.id,left(coalesce(s.user_agent,''),256) agent,s.created_at,s.refreshed_at at time zone 'UTC' refreshed,
   s.id::text=(auth.jwt()->>'session_id') current_one,
   case when b.browser_key is not null then 'browser:'||b.browser_key::text else 'session:'||s.id::text end group_key
  from auth.sessions s left join session_api.browser_sessions b on b.session_id=s.id
  where s.user_id=(select auth.uid()) and (s.not_after is null or s.not_after>now())
  and exists(select 1 from auth.sessions c where c.user_id=(select auth.uid()) and c.id::text=(auth.jwt()->>'session_id') and (c.not_after is null or c.not_after>now()))
 ), ranked as (
  select *,row_number() over(partition by group_key order by current_one desc,greatest(refreshed,created_at) desc,id) rank,
   max(created_at) over(partition by group_key) latest_login,
   max(refreshed) over(partition by group_key) latest_refresh,
   bool_or(current_one) over(partition by group_key) is_current,
   (count(*) over(partition by group_key))::integer total_sessions
  from own_sessions
 )
 select id,agent,latest_login,latest_refresh,is_current,total_sessions from ranked where rank=1
 order by is_current desc,greatest(latest_refresh,latest_login) desc,id limit 100
$function$;

CREATE OR REPLACE FUNCTION session_api.register_browser_session(expected_session uuid, browser_key uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare caller uuid:=auth.uid();
begin
 if caller is null or expected_session is null or browser_key is null or
    coalesce(auth.jwt()->>'session_id','')<>expected_session::text then return false; end if;
 perform 1 from auth.sessions s where s.id=expected_session and s.user_id=caller and (s.not_after is null or s.not_after>now()) for share;
 if not found then return false; end if;
 insert into session_api.browser_sessions(session_id,browser_key)
 values(expected_session,register_browser_session.browser_key) on conflict(session_id) do nothing;
 return exists(select 1 from session_api.browser_sessions b where b.session_id=expected_session and b.browser_key=register_browser_session.browser_key);
end
$function$;

CREATE OR REPLACE FUNCTION session_api.revoke_browser_sessions(target_session uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare caller uuid:=auth.uid(); current_id text:=auth.jwt()->>'session_id'; target_key uuid; affected integer;
begin
 if caller is null or current_id is null or target_session is null or target_session::text=current_id then return false; end if;
 perform 1 from auth.sessions c where c.user_id=caller and c.id::text=current_id and (c.not_after is null or c.not_after>now()) for update;
 if not found then return false; end if;
 select b.browser_key into target_key from auth.sessions s left join session_api.browser_sessions b on b.session_id=s.id
 where s.id=target_session and s.user_id=caller and (s.not_after is null or s.not_after>now());
 if not found then return false; end if;
 if target_key is not null and exists(select 1 from session_api.browser_sessions b where b.session_id::text=current_id and b.browser_key=target_key) then return false; end if;
 delete from auth.sessions s where s.user_id=caller and s.id::text<>current_id and
 (s.id=target_session or (target_key is not null and exists(select 1 from session_api.browser_sessions b where b.session_id=s.id and b.browser_key=target_key)));
 get diagnostics affected=row_count;
 return affected>0;
end
$function$;

CREATE OR REPLACE FUNCTION session_api.revoke_session(target_session uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare caller uuid:=auth.uid(); current_id text:=auth.jwt()->>'session_id'; affected integer;
begin
 if caller is null or current_id is null or target_session is null or target_session::text=current_id then return false; end if;
 perform 1 from auth.sessions c where c.user_id=caller and c.id::text=current_id and (c.not_after is null or c.not_after>now()) for share;
 if not found then return false; end if;
 delete from auth.sessions s where s.id=target_session and s.user_id=caller and s.id::text<>current_id;
 get diagnostics affected=row_count;
 return affected=1;
end
$function$;

