-- Restore previous RPCs without modifying any auth sessions.
begin;
set local search_path=pg_catalog;
set local lock_timeout='3s';
alter function session_api."register_browser-session"(uuid,uuid) rename to register_browser_session;
alter function session_api."revoke_browser-sessions"(uuid) rename to revoke_browser_sessions;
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
CREATE OR REPLACE FUNCTION public."register_browser-session"(expected_session uuid, browser_key uuid)
 RETURNS boolean
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select session_api.register_browser_session(expected_session,browser_key) $function$;
CREATE OR REPLACE FUNCTION public."revoke_browser-sessions"(target_session uuid)
 RETURNS boolean
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select session_api.revoke_browser_sessions(target_session) $function$;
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
revoke all on function session_api."revoke_session"(uuid) from public,anon,authenticated,service_role;
grant execute on function session_api."revoke_session"(uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.revoke_session(target_session uuid)
 RETURNS boolean
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select session_api.revoke_session(target_session) $function$;
revoke all on function public."revoke_session"(uuid) from public,anon,authenticated,service_role;
grant execute on function public."revoke_session"(uuid) to authenticated,service_role;
CREATE OR REPLACE FUNCTION public.vatra_revoke_session(target_session uuid)
 RETURNS boolean
 LANGUAGE sql
 SET search_path TO ''
AS $function$select public.revoke_session($1)$function$;
revoke all on function public."vatra_revoke_session"(uuid) from public,anon,authenticated,service_role;
grant execute on function public."vatra_revoke_session"(uuid) to authenticated,service_role;
comment on function public."vatra_revoke_session"(uuid) is 'Temporary compatibility endpoint; migrate clients to revoke_session then remove after deployment verification.';
notify pgrst,'reload schema';
commit;
