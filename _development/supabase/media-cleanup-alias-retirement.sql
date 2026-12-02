-- Retire two obsolete service-role-only RPC aliases after deployed Edge v5 source inspection.
-- Last legacy requests 2026-11-30 18:10 UTC; v5 deployed 2026-12-01 08:10 UTC.
-- Restore with media-cleanup-alias-retirement-rollback.sql if needed.
begin;
set local lock_timeout='3s';
set local statement_timeout='30s';
set local search_path=public,extensions;
do $retire$
declare r record; t oid; canonical oid;
begin
 if current_user<>'postgres' then raise exception 'Unexpected owner'; end if;
 for r in select * from (values
 ('vatra_claim_post_media_cleanup','public.vatra_claim_post_media_cleanup(text)','public."claim_post-media-cleanup"(text)','735a44a773900898fbfb492f09baf714','{postgres=X/postgres,service_role=X/postgres}','Temporary compatibility endpoint; migrate clients to claim_post-media-cleanup then remove after deployment verification.'),
 ('vatra_finish_post_media_cleanup','public.vatra_finish_post_media_cleanup(uuid,boolean)','public."finish_post-media-cleanup"(uuid,boolean)','c80b02e8ba534905eab0a79a99eccbb1','{postgres=X/postgres,service_role=X/postgres}','Temporary compatibility endpoint; migrate clients to finish_post-media-cleanup then remove after deployment verification.')
 ) v(name,signature,canonical_signature,source_hash,acl,description)
 loop
  t:=to_regprocedure(r.signature);
  canonical:=to_regprocedure(r.canonical_signature);
  if t is null or canonical is null or not has_function_privilege('service_role',canonical,'EXECUTE') or has_function_privilege('authenticated',canonical,'EXECUTE') or has_function_privilege('anon',canonical,'EXECUTE') or not exists(select 1 from pg_proc c where c.oid=canonical and c.proowner=current_user::regrole and c.prosecdef and c.proacl::text='{postgres=X/postgres,service_role=X/postgres}') or not exists(select 1 from pg_proc p where p.oid=t and p.proowner=current_user::regrole and not p.prosecdef and md5(p.prosrc)=r.source_hash and p.proacl::text=r.acl and obj_description(p.oid,'pg_proc')=r.description) or exists(select 1 from pg_depend where refclassid='pg_proc'::regclass and refobjid=t) then raise exception 'Unexpected function state: %',r.name; end if;
  if exists(select 1 from pg_proc p where p.oid<>t and p.prosrc ~ ('\m'||r.name||'\M')) or exists(select 1 from pg_views v where v.viewname<>r.name and v.definition ~ ('\m'||r.name||'\M')) or exists(select 1 from pg_policies p where coalesce(p.qual,'') ~ ('\m'||r.name||'\M') or coalesce(p.with_check,'') ~ ('\m'||r.name||'\M')) or exists(select 1 from cron.job j where j.command ~ ('\m'||r.name||'\M')) then raise exception 'Alias still referenced: %',r.name; end if;
  execute 'drop function '||r.signature||' restrict';
 end loop;
end
$retire$;
notify pgrst,'reload schema';
commit;
