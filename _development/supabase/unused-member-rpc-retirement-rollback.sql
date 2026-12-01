-- Restore only removed legacy wrappers.
begin;
set local search_path=pg_catalog;
CREATE FUNCTION public.vatra_my_restriction()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$select public.my_restriction()$function$;
revoke all on function public.vatra_my_restriction() from public,anon,authenticated,service_role;
grant execute on function public.vatra_my_restriction() to authenticated,service_role;
comment on function public.vatra_my_restriction() is 'Temporary compatibility endpoint; migrate clients to my_restriction then remove after deployment verification.';
CREATE FUNCTION public.vatra_revoke_browser_sessions(target_session uuid)
 RETURNS boolean
 LANGUAGE sql
 SET search_path TO ''
AS $function$select public."revoke_browser-sessions"($1)$function$;
revoke all on function public.vatra_revoke_browser_sessions(uuid) from public,anon,authenticated,service_role;
grant execute on function public.vatra_revoke_browser_sessions(uuid) to authenticated,service_role;
comment on function public.vatra_revoke_browser_sessions(uuid) is 'Temporary compatibility endpoint; migrate clients to revoke_browser-sessions then remove after deployment verification.';
CREATE FUNCTION public.vatra_set_post_pin(p_post_id uuid, p_pin boolean)
 RETURNS boolean
 LANGUAGE sql
 SET search_path TO ''
AS $function$select public."set_post-pin"($1, $2)$function$;
revoke all on function public.vatra_set_post_pin(uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.vatra_set_post_pin(uuid,boolean) to authenticated,service_role;
comment on function public.vatra_set_post_pin(uuid,boolean) is 'Temporary compatibility endpoint; migrate clients to set_post-pin then remove after deployment verification.';
notify pgrst,'reload schema';
commit;
