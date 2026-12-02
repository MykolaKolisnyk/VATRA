-- Restore only the six retired aliases; no data or privilege expansion.
begin;
set local lock_timeout='3s';
set local search_path=public,extensions;
CREATE OR REPLACE FUNCTION public.vatra_comment_page(p_kind text, p_post_id uuid, p_sort text DEFAULT 'relevant'::text, p_offset integer DEFAULT 0, p_limit integer DEFAULT 12)
 RETURNS TABLE(id uuid, author_vatra_id bigint, body text, created_at timestamp with time zone, moderation_status text, likes bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$select * from public.comment_page($1, $2, $3, $4, $5)$function$;
revoke all on function public.vatra_comment_page(text,uuid,text,integer,integer) from public, anon, authenticated, service_role;
grant execute on function public.vatra_comment_page(text,uuid,text,integer,integer) to authenticated, service_role;
comment on function public.vatra_comment_page(text,uuid,text,integer,integer) is 'Temporary compatibility endpoint; migrate clients to comment_page then remove after deployment verification.';
CREATE OR REPLACE FUNCTION public.vatra_has_block_between(other_vatra_id bigint)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$select public."has_block-between"($1)$function$;
revoke all on function public.vatra_has_block_between(bigint) from public, anon, authenticated, service_role;
grant execute on function public.vatra_has_block_between(bigint) to authenticated, service_role;
comment on function public.vatra_has_block_between(bigint) is 'Temporary compatibility endpoint; migrate clients to has_block-between then remove after deployment verification.';
CREATE OR REPLACE FUNCTION public.vatra_maintenance_access()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$select public.maintenance_access()$function$;
revoke all on function public.vatra_maintenance_access() from public, anon, authenticated, service_role;
grant execute on function public.vatra_maintenance_access() to authenticated, service_role;
comment on function public.vatra_maintenance_access() is 'Temporary compatibility endpoint; migrate clients to maintenance_access then remove after deployment verification.';
CREATE OR REPLACE FUNCTION public.vatra_poll_valid(value jsonb)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$select public.poll_valid($1)$function$;
revoke all on function public.vatra_poll_valid(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.vatra_poll_valid(jsonb) to authenticated, service_role;
comment on function public.vatra_poll_valid(jsonb) is 'Temporary compatibility endpoint; migrate clients to poll_valid then remove after deployment verification.';
create view public.post_like_members with (security_invoker=true) as SELECT post_kind,
    post_id,
    "liker_member-id" AS liker_vatra_id,
    liked_at
   FROM "post_like-members";
revoke all on public.post_like_members from public, anon, authenticated, service_role;
grant select on public.post_like_members to authenticated, service_role;
comment on view public.post_like_members is 'Temporary read-only compatibility alias for post_like-members; retire after deployment.';
create view public.post_poll_visible_choices with (security_invoker=true) as SELECT post_id,
    "voter_member-id" AS voter_vatra_id,
    choices
   FROM "post_poll-visible-choices";
revoke all on public.post_poll_visible_choices from public, anon, authenticated, service_role;
grant select on public.post_poll_visible_choices to authenticated, service_role;
comment on view public.post_poll_visible_choices is 'Temporary read-only compatibility alias for post_poll-visible-choices; retire after deployment.';
notify pgrst,'reload schema';
commit;
