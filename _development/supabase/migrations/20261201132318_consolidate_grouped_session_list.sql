-- Consolidate session listing implementations; preserve the two deployed v3 RPC entrypoints temporarily.
begin;
set local lock_timeout='3s';
set local statement_timeout='30s';
set local search_path=pg_catalog;
do $guard$
declare r record; f oid;
begin
 if current_user<>'postgres' then raise exception 'Unexpected owner'; end if;
 for r in select * from (values
 ('public."my_sessions"()','7c546ad8b93ca5fcffeb98a3d5e27194','{postgres=X/postgres,service_role=X/postgres,authenticated=X/postgres}',false),
 ('public."my_sessions-v2"()','35eae47e6ec9e993d324d8706f5ae9d0','{postgres=X/postgres,service_role=X/postgres,authenticated=X/postgres}',false),
 ('public."my_sessions-v3"()','7c2057486db1e248a308072ddb033368','{postgres=X/postgres,service_role=X/postgres,authenticated=X/postgres}',false),
 ('public."vatra_my_sessions"()','5a1b849654ecf4080982cb70297edb3d','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}',false),
 ('public."vatra_my_sessions_v2"()','891845c8ce8597a62a8bc9afa75324a2','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}',false),
 ('public."vatra_my_sessions_v3"()','73d49768ac20427b28b946d749a666f0','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}',false),
 ('session_api."my_sessions"()','d805c22cda42066ecc830177a8e385d3','{postgres=X/postgres,authenticated=X/postgres}',true),
 ('session_api."my_sessions_v2"()','bf28c43efa040aa3cc5c6cfc95470602','{postgres=X/postgres,authenticated=X/postgres}',true),
 ('session_api."my_sessions_v3"()','8c9e69f760cd4da115daa901d50c8fd9','{postgres=X/postgres,authenticated=X/postgres}',true)
 ) v(signature,hash,acl,definer)
 loop
 f:=to_regprocedure(r.signature);
 if not exists(select 1 from pg_proc p where p.oid=f and p.proowner=current_user::regrole and md5(p.prosrc)=r.hash and p.proacl::text=r.acl and p.prosecdef=r.definer) or exists(select 1 from pg_depend d where d.refclassid='pg_proc'::regclass and d.refobjid=f) then raise exception 'Unexpected routine %',r.signature; end if;
 end loop;
 if exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.prosrc ~ '(session_api[.]my_sessions|public[.]"?my_sessions)' and not(n.nspname='public' and p.proname in ('my_sessions','my_sessions-v2','my_sessions-v3','vatra_my_sessions','vatra_my_sessions_v2','vatra_my_sessions_v3'))) then raise exception 'Unreviewed session caller'; end if;
 if exists(select 1 from cron.job where command ~ 'my_sessions') then raise exception 'Unexpected Cron reference'; end if;
end
$guard$;
drop function public."my_sessions"() restrict;
drop function public."my_sessions-v2"() restrict;
drop function public."vatra_my_sessions"() restrict;
drop function public."vatra_my_sessions_v2"() restrict;
drop function session_api."my_sessions"() restrict;
drop function session_api."my_sessions_v2"() restrict;
alter function session_api.my_sessions_v3() rename to my_sessions;
CREATE OR REPLACE FUNCTION public.my_sessions()
 RETURNS TABLE(session_id uuid, browser_agent text, signed_in_at timestamp with time zone, refreshed_at timestamp with time zone, current_session boolean, session_count integer)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select * from session_api.my_sessions() $function$;
revoke all on function public.my_sessions() from public,anon,authenticated,service_role;
grant execute on function public.my_sessions() to authenticated,service_role;
CREATE OR REPLACE FUNCTION public."my_sessions-v3"()
 RETURNS TABLE(session_id uuid, browser_agent text, signed_in_at timestamp with time zone, refreshed_at timestamp with time zone, current_session boolean, session_count integer)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select * from session_api.my_sessions() $function$;
do $verify$
begin
 if not exists(select 1 from pg_proc p where p.oid=to_regprocedure('session_api.my_sessions()') and md5(p.prosrc)='8c9e69f760cd4da115daa901d50c8fd9' and p.prosecdef and p.proacl::text='{postgres=X/postgres,authenticated=X/postgres}') then raise exception 'Grouped implementation changed'; end if;
 if has_function_privilege('anon','public.my_sessions()','EXECUTE') or not has_function_privilege('authenticated','public.my_sessions()','EXECUTE') or has_function_privilege('anon','session_api.my_sessions()','EXECUTE') then raise exception 'Session grants changed'; end if;
 if to_regprocedure('session_api.my_sessions_v2()') is not null or to_regprocedure('session_api.my_sessions_v3()') is not null or to_regprocedure('public."my_sessions-v2"()') is not null or to_regprocedure('public.vatra_my_sessions()') is not null or to_regprocedure('public.vatra_my_sessions_v2()') is not null then raise exception 'Legacy routine remains'; end if;
end
$verify$;
notify pgrst,'reload schema';
commit;
