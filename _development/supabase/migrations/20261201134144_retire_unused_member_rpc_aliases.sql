-- Retire unused legacy restriction, browser-revoke and pin aliases.
-- Main and ADMIN source search, dependency checks, and 6,505 observed API requests reviewed.
-- No user data changes; restore with unused-member-rpc-retirement-rollback.sql.
begin;
set local lock_timeout='3s';
set local statement_timeout='30s';
set local search_path=public,extensions;
do $retire$
declare r record; t oid; canonical oid;
begin
 if current_user<>'postgres' then raise exception 'Unexpected owner'; end if;
 for r in select * from (values
 ('vatra_my_restriction','public.vatra_my_restriction()','public."my_restriction"()','94f0d74362f5f40a72e9c06a8d9509d9','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}','Temporary compatibility endpoint; migrate clients to my_restriction then remove after deployment verification.'),
 ('vatra_revoke_browser_sessions','public.vatra_revoke_browser_sessions(uuid)','public."revoke_browser-sessions"(uuid)','1ef95e8f771a22e1d702ebf36fdf308c','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}','Temporary compatibility endpoint; migrate clients to revoke_browser-sessions then remove after deployment verification.'),
 ('vatra_set_post_pin','public.vatra_set_post_pin(uuid,boolean)','public."set_post-pin"(uuid,boolean)','15316aa50428c740fe2d68e41cc7d270','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}','Temporary compatibility endpoint; migrate clients to set_post-pin then remove after deployment verification.')
 ) v(name,signature,canonical_signature,source_hash,acl,description)
 loop
  t:=to_regprocedure(r.signature);
  canonical:=to_regprocedure(r.canonical_signature);
  if t is null or canonical is null or not has_function_privilege('service_role',canonical,'EXECUTE') or not has_function_privilege('authenticated',canonical,'EXECUTE') or has_function_privilege('anon',canonical,'EXECUTE') or not exists(select 1 from pg_proc c where c.oid=canonical and c.proowner=current_user::regrole and not c.prosecdef and c.proacl::text in ('{postgres=X/postgres,service_role=X/postgres,authenticated=X/postgres}','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}')) or not exists(select 1 from pg_proc p where p.oid=t and p.proowner=current_user::regrole and not p.prosecdef and md5(p.prosrc)=r.source_hash and p.proacl::text=r.acl and obj_description(p.oid,'pg_proc')=r.description) or exists(select 1 from pg_depend where refclassid='pg_proc'::regclass and refobjid=t) then raise exception 'Unexpected function state: %',r.name; end if;
  if exists(select 1 from pg_proc p where p.oid<>t and p.prosrc ~ ('\m'||r.name||'\M')) or exists(select 1 from pg_views v where v.viewname<>r.name and v.definition ~ ('\m'||r.name||'\M')) or exists(select 1 from pg_policies p where coalesce(p.qual,'') ~ ('\m'||r.name||'\M') or coalesce(p.with_check,'') ~ ('\m'||r.name||'\M')) or exists(select 1 from cron.job j where j.command ~ ('\m'||r.name||'\M')) then raise exception 'Alias still referenced: %',r.name; end if;
  execute 'drop function '||r.signature||' restrict';
 end loop;
end
$retire$;
notify pgrst,'reload schema';
commit;
