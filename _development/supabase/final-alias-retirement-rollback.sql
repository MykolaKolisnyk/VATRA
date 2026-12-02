-- CANDIDATE: restore the exact compatibility APIs after alias retirement.
-- Requires canonical columns still present. Execute in one transaction, before any column rollback.
set local lock_timeout='3s';
set local statement_timeout='60s';
set local search_path=pg_catalog;
do $guard$
begin
 if current_user<>'postgres' then raise exception 'Unexpected owner'; end if;
 if to_regclass('public."album_photo_likes"') is not null or to_regclass('public."album_photo-likes"') is null then raise exception 'View rollback collision: album_photo_likes'; end if;
 if to_regclass('public."avatar_comment_likes"') is not null or to_regclass('public."avatar_comment-likes"') is null then raise exception 'View rollback collision: avatar_comment_likes'; end if;
 if to_regclass('public."avatar_photo_descriptions"') is not null or to_regclass('public."avatar_photo-descriptions"') is null then raise exception 'View rollback collision: avatar_photo_descriptions'; end if;
 if to_regclass('public."avatar_photo_tags"') is not null or to_regclass('public."avatar_photo-tags"') is null then raise exception 'View rollback collision: avatar_photo_tags'; end if;
 if to_regclass('public."photo_album_comments"') is not null or to_regclass('public."photo_album-comments"') is null then raise exception 'View rollback collision: photo_album_comments'; end if;
 if to_regclass('public."photo_album_summaries"') is not null or to_regclass('public."photo_album-summaries"') is null then raise exception 'View rollback collision: photo_album_summaries'; end if;
 if to_regclass('public."post_comment_likes"') is not null or to_regclass('public."post_comment-likes"') is null then raise exception 'View rollback collision: post_comment_likes'; end if;
 if to_regclass('public."post_poll_counts"') is not null or to_regclass('public."post_poll-counts"') is null then raise exception 'View rollback collision: post_poll_counts'; end if;
 if to_regclass('public."post_poll_voters"') is not null or to_regclass('public."post_poll-voters"') is null then raise exception 'View rollback collision: post_poll_voters'; end if;
 if to_regclass('public."post_poll_votes"') is not null or to_regclass('public."post_poll-votes"') is null then raise exception 'View rollback collision: post_poll_votes'; end if;
 if to_regclass('public."scheduled_feed_posts"') is not null or to_regclass('public."scheduled_feed-posts"') is null then raise exception 'View rollback collision: scheduled_feed_posts'; end if;
 if to_regprocedure('public.vatra_avatar_comment_page(bigint,text,text,integer,integer)') is not null or to_regprocedure('public."avatar_comment-page"(bigint,text,text,integer,integer)') is null then raise exception 'Function rollback collision: vatra_avatar_comment_page'; end if;
 if to_regprocedure('public.vatra_comment_thread_page(text,uuid,text,integer,integer,uuid)') is not null or to_regprocedure('public."comment_thread-page"(text,uuid,text,integer,integer,uuid)') is null then raise exception 'Function rollback collision: vatra_comment_thread_page'; end if;
 if to_regprocedure('public.vatra_my_sessions_v3()') is not null or to_regprocedure('public.my_sessions()') is null then raise exception 'Function rollback collision: vatra_my_sessions_v3'; end if;
 if to_regprocedure('public.vatra_register_browser_session(uuid,uuid)') is not null or to_regprocedure('public."register_browser-session"(uuid,uuid)') is null then raise exception 'Function rollback collision: vatra_register_browser_session'; end if;
 if to_regprocedure('public."my_sessions-v3"()') is not null or to_regprocedure('public.my_sessions()') is null then raise exception 'Function rollback collision: my_sessions-v3'; end if;
 if to_regprocedure('public.comment_reply_counts(text,uuid,uuid[])') is not null or to_regprocedure('public."comment_reply-counts"(text,uuid,uuid[])') is null then raise exception 'Function rollback collision: comment_reply_counts'; end if;
 if to_regprocedure('public.post_engagement_page(jsonb)') is not null or to_regprocedure('public."post_engagement-page"(jsonb)') is null then raise exception 'Function rollback collision: post_engagement_page'; end if;
end
$guard$;
create view public."album_photo_likes" with (security_invoker=true) as select "photo_id", "liker_id", "created_at" from public."album_photo-likes";
revoke all on table public."album_photo_likes" from public,anon,authenticated,service_role;
grant DELETE,INSERT,SELECT,UPDATE on table public."album_photo_likes" to authenticated;
grant DELETE,INSERT,SELECT,UPDATE on table public."album_photo_likes" to service_role;
comment on view public."album_photo_likes" is 'Temporary writable compatibility alias for album_photo-likes; requires REST validation before deployment.';

create view public."avatar_comment_likes" with (security_invoker=true) as select "comment_id", "liker_id", "created_at" from public."avatar_comment-likes";
revoke all on table public."avatar_comment_likes" from public,anon,authenticated,service_role;
grant DELETE,INSERT,SELECT on table public."avatar_comment_likes" to authenticated;
grant DELETE,INSERT,SELECT,UPDATE on table public."avatar_comment_likes" to service_role;
comment on view public."avatar_comment_likes" is 'Temporary writable compatibility alias for avatar_comment-likes; requires REST validation before deployment.';

create view public."avatar_photo_descriptions" with (security_invoker=true) as select "owner_member-id" AS "owner_vatra_id", "avatar_path", "caption" from public."avatar_photo-descriptions";
revoke all on table public."avatar_photo_descriptions" from public,anon,authenticated,service_role;
grant DELETE,INSERT,SELECT,UPDATE on table public."avatar_photo_descriptions" to authenticated;
grant DELETE,INSERT,SELECT,UPDATE on table public."avatar_photo_descriptions" to service_role;
comment on view public."avatar_photo_descriptions" is 'Temporary writable compatibility alias for avatar_photo-descriptions; requires REST validation before deployment.';

create view public."avatar_photo_tags" with (security_invoker=true) as select "id", "owner_member-id" AS "owner_vatra_id", "avatar_path", "tagged_member-id" AS "tagged_vatra_id", "x_pct", "y_pct", "created_by", "created_at" from public."avatar_photo-tags";
revoke all on table public."avatar_photo_tags" from public,anon,authenticated,service_role;
grant DELETE,INSERT,SELECT on table public."avatar_photo_tags" to authenticated;
grant DELETE,INSERT,SELECT,UPDATE on table public."avatar_photo_tags" to service_role;
comment on view public."avatar_photo_tags" is 'Temporary writable compatibility alias for avatar_photo-tags; requires REST validation before deployment.';

create view public."photo_album_comments" with (security_invoker=true) as select "id", "album_id", "author_id", "author_member-id" AS "author_vatra_id", "body", "created_at", "photo_id" from public."photo_album-comments";
revoke all on table public."photo_album_comments" from public,anon,authenticated,service_role;
grant DELETE,INSERT,SELECT,UPDATE on table public."photo_album_comments" to authenticated;
grant DELETE,INSERT,SELECT,UPDATE on table public."photo_album_comments" to service_role;
comment on view public."photo_album_comments" is 'Temporary writable compatibility alias for photo_album-comments; requires REST validation before deployment.';

create view public."photo_album_summaries" with (security_invoker=true) as select "id", "owner_member-id" AS "owner_vatra_id", "title", "description", "visibility", "comments_mode", "show_in-photos" AS "show_in_photos", "created_at", "photo_count", "cover_path", "is_personal" from public."photo_album-summaries";
revoke all on table public."photo_album_summaries" from public,anon,authenticated,service_role;
grant DELETE,INSERT,MAINTAIN,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE on table public."photo_album_summaries" to authenticated;
grant DELETE,INSERT,MAINTAIN,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE on table public."photo_album_summaries" to service_role;
comment on view public."photo_album_summaries" is 'Temporary compatibility alias for photo_album-summaries; security invoker, retire after client migration.';

create view public."post_comment_likes" with (security_invoker=true) as select "comment_id", "liker_id", "created_at" from public."post_comment-likes";
revoke all on table public."post_comment_likes" from public,anon,authenticated,service_role;
grant DELETE,INSERT,SELECT on table public."post_comment_likes" to authenticated;
grant DELETE,INSERT,SELECT,UPDATE on table public."post_comment_likes" to service_role;
comment on view public."post_comment_likes" is 'Temporary writable compatibility alias for post_comment-likes; requires REST validation before deployment.';

create view public."post_poll_counts" with (security_invoker=true) as select "post_id", "counts", "total_voters", "updated_at" from public."post_poll-counts";
revoke all on table public."post_poll_counts" from public,anon,authenticated,service_role;
grant SELECT on table public."post_poll_counts" to authenticated;
grant SELECT on table public."post_poll_counts" to service_role;
comment on view public."post_poll_counts" is 'Temporary read-only compatibility alias for post_poll-counts; retire after deployment.';

create view public."post_poll_voters" with (security_invoker=true) as select "post_id", "choices", "member_id" AS "vatra_id", "display_name" from public."post_poll-voters";
revoke all on table public."post_poll_voters" from public,anon,authenticated,service_role;
grant SELECT on table public."post_poll_voters" to authenticated;
grant DELETE,INSERT,MAINTAIN,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE on table public."post_poll_voters" to service_role;
comment on view public."post_poll_voters" is 'Temporary compatibility alias for post_poll-voters; security invoker, retire after client migration.';

create view public."post_poll_votes" with (security_invoker=true) as select "post_id", "voter_id", "voter_member-id" AS "voter_vatra_id", "choices", "created_at", "updated_at" from public."post_poll-votes";
revoke all on table public."post_poll_votes" from public,anon,authenticated,service_role;
grant DELETE,INSERT,SELECT,UPDATE on table public."post_poll_votes" to authenticated;
grant DELETE,INSERT,SELECT,UPDATE on table public."post_poll_votes" to service_role;
comment on view public."post_poll_votes" is 'Temporary writable compatibility alias for post_poll-votes; requires REST validation before deployment.';

create view public."scheduled_feed_posts" with (security_invoker=true) as select "id", "author_id", "author_member-id" AS "author_vatra_id", "body", "visibility", "media_items", "poll", "publish_at", "status", "published_post-id" AS "published_post_id", "attempts", "last_error", "next_attempt-at" AS "next_attempt_at", "created_at", "updated_at" from public."scheduled_feed-posts";
revoke all on table public."scheduled_feed_posts" from public,anon,authenticated,service_role;
grant DELETE,INSERT,SELECT,UPDATE on table public."scheduled_feed_posts" to authenticated;
grant DELETE,INSERT,SELECT,UPDATE on table public."scheduled_feed_posts" to service_role;
comment on view public."scheduled_feed_posts" is 'Temporary writable compatibility alias for scheduled_feed-posts; requires REST validation before deployment.';
CREATE OR REPLACE FUNCTION public."my_sessions-v3"()
 RETURNS TABLE(session_id uuid, browser_agent text, signed_in_at timestamp with time zone, refreshed_at timestamp with time zone, current_session boolean, session_count integer)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select * from session_api.my_sessions() $function$;
revoke all on function public."my_sessions-v3"() from public,anon,authenticated,service_role;
grant execute on function public."my_sessions-v3"() to authenticated,service_role;
comment on function public."my_sessions-v3"() is NULL;

CREATE OR REPLACE FUNCTION public.vatra_register_browser_session(expected_session uuid, browser_key uuid)
 RETURNS boolean
 LANGUAGE sql
 SET search_path TO ''
AS $function$select public."register_browser-session"($1, $2)$function$;
revoke all on function public.vatra_register_browser_session(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.vatra_register_browser_session(uuid,uuid) to authenticated,service_role;
comment on function public.vatra_register_browser_session(uuid,uuid) is 'Temporary compatibility endpoint; migrate clients to register_browser-session then remove after deployment verification.';

CREATE OR REPLACE FUNCTION public.vatra_my_sessions_v3()
 RETURNS TABLE(session_id uuid, browser_agent text, signed_in_at timestamp with time zone, refreshed_at timestamp with time zone, current_session boolean, session_count integer)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$select * from public."my_sessions-v3"()$function$;
revoke all on function public.vatra_my_sessions_v3() from public,anon,authenticated,service_role;
grant execute on function public.vatra_my_sessions_v3() to authenticated,service_role;
comment on function public.vatra_my_sessions_v3() is 'Temporary compatibility endpoint; migrate clients to my_sessions-v3 then remove after deployment verification.';

CREATE OR REPLACE FUNCTION public.vatra_comment_thread_page(p_kind text, p_post_id uuid, p_sort text DEFAULT 'relevant'::text, p_offset integer DEFAULT 0, p_limit integer DEFAULT 12, p_parent uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, author_vatra_id bigint, body text, created_at timestamp with time zone, moderation_status text, likes bigint, parent_comment_id uuid, media_kind text, media_path text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$select * from public."comment_thread-page"($1, $2, $3, $4, $5, $6)$function$;
revoke all on function public.vatra_comment_thread_page(text,uuid,text,integer,integer,uuid) from public,anon,authenticated,service_role;
grant execute on function public.vatra_comment_thread_page(text,uuid,text,integer,integer,uuid) to authenticated,service_role;
comment on function public.vatra_comment_thread_page(text,uuid,text,integer,integer,uuid) is 'Temporary compatibility endpoint; migrate clients to comment_thread-page then remove after deployment verification.';

CREATE OR REPLACE FUNCTION public.vatra_avatar_comment_page(p_owner bigint, p_avatar_path text, p_sort text DEFAULT 'relevant'::text, p_offset integer DEFAULT 0, p_limit integer DEFAULT 12)
 RETURNS TABLE(id uuid, author_vatra_id bigint, body text, created_at timestamp with time zone, moderation_status text, likes bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$select * from public."avatar_comment-page"($1, $2, $3, $4, $5)$function$;
revoke all on function public.vatra_avatar_comment_page(bigint,text,text,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.vatra_avatar_comment_page(bigint,text,text,integer,integer) to authenticated,service_role;
comment on function public.vatra_avatar_comment_page(bigint,text,text,integer,integer) is 'Temporary compatibility endpoint; migrate clients to avatar_comment-page then remove after deployment verification.';
CREATE OR REPLACE FUNCTION public.comment_reply_counts(p_kind text, p_post_id uuid, p_parents uuid[])
 RETURNS TABLE(parent_id uuid, reply_count bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$select * from public."comment_reply-counts"($1, $2, $3)$function$;
revoke all on function public.comment_reply_counts(text,uuid,uuid[]) from public,anon,authenticated,service_role;
grant execute on function public.comment_reply_counts(text,uuid,uuid[]) to authenticated,service_role;
comment on function public.comment_reply_counts(text,uuid,uuid[]) is 'Temporary compatibility endpoint; migrate clients to comment_reply-counts then remove after deployment verification.';

CREATE OR REPLACE FUNCTION public.post_engagement_page(p_posts jsonb)
 RETURNS TABLE(post_kind text, post_id uuid, like_count bigint, comment_count bigint, share_count bigint, viewer_liked boolean, viewer_saved boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$select * from public."post_engagement-page"($1)$function$;
revoke all on function public.post_engagement_page(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.post_engagement_page(jsonb) to authenticated,service_role;
comment on function public.post_engagement_page(jsonb) is 'Temporary compatibility endpoint; migrate clients to post_engagement-page then remove after deployment verification.';

notify pgrst,'reload schema';
