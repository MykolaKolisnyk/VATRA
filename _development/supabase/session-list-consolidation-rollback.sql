-- Restore previous listing contracts; do not modify auth sessions or browser registrations.
begin;
set local lock_timeout='3s';
set local statement_timeout='30s';
set local search_path=pg_catalog;
drop function public.my_sessions() restrict;
alter function session_api.my_sessions() rename to my_sessions_v3;
CREATE OR REPLACE FUNCTION public."my_sessions-v3"()
 RETURNS TABLE(session_id uuid, browser_agent text, signed_in_at timestamp with time zone, refreshed_at timestamp with time zone, current_session boolean, session_count integer)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select * from session_api.my_sessions_v3() $function$;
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
revoke all on function session_api."my_sessions"() from public,anon,authenticated,service_role;
grant execute on function session_api."my_sessions"() to authenticated;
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
revoke all on function session_api."my_sessions_v2"() from public,anon,authenticated,service_role;
grant execute on function session_api."my_sessions_v2"() to authenticated;
CREATE OR REPLACE FUNCTION public.my_sessions()
 RETURNS TABLE(browser_agent text, signed_in_at timestamp with time zone, refreshed_at timestamp with time zone, current_session boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select * from session_api.my_sessions() $function$;
revoke all on function public."my_sessions"() from public,anon,authenticated,service_role;
grant execute on function public."my_sessions"() to authenticated,service_role;
CREATE OR REPLACE FUNCTION public."my_sessions-v2"()
 RETURNS TABLE(session_id uuid, browser_agent text, signed_in_at timestamp with time zone, refreshed_at timestamp with time zone, current_session boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select * from session_api.my_sessions_v2() $function$;
revoke all on function public."my_sessions-v2"() from public,anon,authenticated,service_role;
grant execute on function public."my_sessions-v2"() to authenticated,service_role;
CREATE OR REPLACE FUNCTION public.vatra_my_sessions()
 RETURNS TABLE(browser_agent text, signed_in_at timestamp with time zone, refreshed_at timestamp with time zone, current_session boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$select * from public.my_sessions()$function$;
revoke all on function public."vatra_my_sessions"() from public,anon,authenticated,service_role;
grant execute on function public."vatra_my_sessions"() to authenticated,service_role;
comment on function public."vatra_my_sessions"() is 'Temporary compatibility endpoint; migrate clients to my_sessions then remove after deployment verification.';
CREATE OR REPLACE FUNCTION public.vatra_my_sessions_v2()
 RETURNS TABLE(session_id uuid, browser_agent text, signed_in_at timestamp with time zone, refreshed_at timestamp with time zone, current_session boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$select * from public."my_sessions-v2"()$function$;
revoke all on function public."vatra_my_sessions_v2"() from public,anon,authenticated,service_role;
grant execute on function public."vatra_my_sessions_v2"() to authenticated,service_role;
comment on function public."vatra_my_sessions_v2"() is 'Temporary compatibility endpoint; migrate clients to my_sessions-v2 then remove after deployment verification.';
notify pgrst,'reload schema';
commit;
