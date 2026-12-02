-- Disposable session regression fixture; never apply to live auth.
create schema auth;
create schema session_api;
revoke all on schema session_api from public,anon,authenticated;
grant usage on schema session_api,public,auth to authenticated;
grant usage on schema public to anon;
create function auth.uid() returns uuid language sql stable as $fn$
 select (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid
$fn$;
create function auth.jwt() returns jsonb language sql stable as $fn$
 select nullif(current_setting('request.jwt.claims',true),'')::jsonb
$fn$;
grant execute on function auth.uid(),auth.jwt() to authenticated;
create table auth.sessions(id uuid primary key,user_id uuid not null,user_agent text,created_at timestamptz not null default now(),refreshed_at timestamp,not_after timestamptz);
create table session_api.browser_sessions(session_id uuid primary key references auth.sessions(id) on delete cascade,browser_key uuid not null);
alter table session_api.browser_sessions enable row level security;
revoke all on session_api.browser_sessions from public,anon,authenticated;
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
revoke all on function session_api."my_sessions_v2"() from public,anon,authenticated;
grant execute on function session_api."my_sessions_v2"() to authenticated;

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
revoke all on function session_api."my_sessions_v3"() from public,anon,authenticated;
grant execute on function session_api."my_sessions_v3"() to authenticated;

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
revoke all on function session_api."register_browser_session"(uuid, uuid) from public,anon,authenticated;
grant execute on function session_api."register_browser_session"(uuid, uuid) to authenticated;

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
revoke all on function session_api."revoke_browser_sessions"(uuid) from public,anon,authenticated;
grant execute on function session_api."revoke_browser_sessions"(uuid) to authenticated;

CREATE OR REPLACE FUNCTION public."my_sessions-v2"()
 RETURNS TABLE(session_id uuid, browser_agent text, signed_in_at timestamp with time zone, refreshed_at timestamp with time zone, current_session boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select * from session_api.my_sessions_v2() $function$;
revoke all on function public."my_sessions-v2"() from public,anon,authenticated;
grant execute on function public."my_sessions-v2"() to authenticated;

CREATE OR REPLACE FUNCTION public."my_sessions-v3"()
 RETURNS TABLE(session_id uuid, browser_agent text, signed_in_at timestamp with time zone, refreshed_at timestamp with time zone, current_session boolean, session_count integer)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select * from session_api.my_sessions_v3() $function$;
revoke all on function public."my_sessions-v3"() from public,anon,authenticated;
grant execute on function public."my_sessions-v3"() to authenticated;

CREATE OR REPLACE FUNCTION public."register_browser-session"(expected_session uuid, browser_key uuid)
 RETURNS boolean
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select session_api.register_browser_session(expected_session,browser_key) $function$;
revoke all on function public."register_browser-session"(uuid, uuid) from public,anon,authenticated;
grant execute on function public."register_browser-session"(uuid, uuid) to authenticated;

CREATE OR REPLACE FUNCTION public."revoke_browser-sessions"(target_session uuid)
 RETURNS boolean
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select session_api.revoke_browser_sessions(target_session) $function$;
revoke all on function public."revoke_browser-sessions"(uuid) from public,anon,authenticated;
grant execute on function public."revoke_browser-sessions"(uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.vatra_my_sessions_v2()
 RETURNS TABLE(session_id uuid, browser_agent text, signed_in_at timestamp with time zone, refreshed_at timestamp with time zone, current_session boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$select * from public."my_sessions-v2"()$function$;
revoke all on function public."vatra_my_sessions_v2"() from public,anon,authenticated;
grant execute on function public."vatra_my_sessions_v2"() to authenticated;

CREATE OR REPLACE FUNCTION public.vatra_my_sessions_v3()
 RETURNS TABLE(session_id uuid, browser_agent text, signed_in_at timestamp with time zone, refreshed_at timestamp with time zone, current_session boolean, session_count integer)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$select * from public."my_sessions-v3"()$function$;
revoke all on function public."vatra_my_sessions_v3"() from public,anon,authenticated;
grant execute on function public."vatra_my_sessions_v3"() to authenticated;

CREATE OR REPLACE FUNCTION public.vatra_register_browser_session(expected_session uuid, browser_key uuid)
 RETURNS boolean
 LANGUAGE sql
 SET search_path TO ''
AS $function$select public."register_browser-session"($1, $2)$function$;
revoke all on function public."vatra_register_browser_session"(uuid, uuid) from public,anon,authenticated;
grant execute on function public."vatra_register_browser_session"(uuid, uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.vatra_revoke_browser_sessions(target_session uuid)
 RETURNS boolean
 LANGUAGE sql
 SET search_path TO ''
AS $function$select public."revoke_browser-sessions"($1)$function$;
revoke all on function public."vatra_revoke_browser_sessions"(uuid) from public,anon,authenticated;
grant execute on function public."vatra_revoke_browser_sessions"(uuid) to authenticated;
