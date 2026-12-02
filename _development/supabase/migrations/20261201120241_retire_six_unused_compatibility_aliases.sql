-- Retire six verified unused compatibility aliases, not base tables or canonical endpoints.
-- Supported main/ADMIN and branch inventory, four Edge sources, preceding 24h request logs inspected.
-- Apply only after verifying current deployed clients; restore using unused-alias-retirement-rollback.sql.
begin;
set local lock_timeout='3s';
set local statement_timeout='30s';
set local search_path=public,extensions;
do $retire$
declare r record; t oid; canonical oid;
begin
 if current_user<>'postgres' then raise exception 'Unexpected owner'; end if;
 for r in select * from (values
 ('vatra_comment_page','public.vatra_comment_page(text,uuid,text,integer,integer)','public.comment_page(text,uuid,text,integer,integer)','e1b43da4b5b043f8ef41a0e1f0497aa4','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}','Temporary compatibility endpoint; migrate clients to comment_page then remove after deployment verification.'),
 ('vatra_has_block_between','public.vatra_has_block_between(bigint)','public."has_block-between"(bigint)','e36d4502361d33be983775f91034478f','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}','Temporary compatibility endpoint; migrate clients to has_block-between then remove after deployment verification.'),
 ('vatra_maintenance_access','public.vatra_maintenance_access()','public.maintenance_access()','9fcc76f22d299f26257c1827b2b4ab1f','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}','Temporary compatibility endpoint; migrate clients to maintenance_access then remove after deployment verification.'),
 ('vatra_poll_valid','public.vatra_poll_valid(jsonb)','public.poll_valid(jsonb)','af0062888b8298cf39a2956163fe5834','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}','Temporary compatibility endpoint; migrate clients to poll_valid then remove after deployment verification.')
 ) v(name,signature,canonical_signature,source_hash,acl,description)
 loop
  t:=to_regprocedure(r.signature);
  canonical:=to_regprocedure(r.canonical_signature);
  if t is null or canonical is null or not has_function_privilege('authenticated',canonical,'EXECUTE') or not exists(select 1 from pg_proc p where p.oid=t and p.proowner=current_user::regrole and not p.prosecdef and md5(p.prosrc)=r.source_hash and p.proacl::text=r.acl and obj_description(p.oid,'pg_proc')=r.description) or exists(select 1 from pg_depend where refclassid='pg_proc'::regclass and refobjid=t) then raise exception 'Unexpected function state: %',r.name; end if;
  if exists(select 1 from pg_proc p where p.oid<>t and p.prosrc ~ ('\m'||r.name||'\M')) or exists(select 1 from pg_views v where v.viewname<>r.name and v.definition ~ ('\m'||r.name||'\M')) or exists(select 1 from pg_policies p where coalesce(p.qual,'') ~ ('\m'||r.name||'\M') or coalesce(p.with_check,'') ~ ('\m'||r.name||'\M')) or exists(select 1 from cron.job j where j.command ~ ('\m'||r.name||'\M')) then raise exception 'Alias still referenced: %',r.name; end if;
  execute 'drop function '||r.signature||' restrict';
 end loop;
 for r in select * from (values
 ('post_like_members','public."post_like-members"','ac68d2468b6bcfc910c08dbf8af22878','{postgres=arwdDxtm/postgres,authenticated=r/postgres,service_role=r/postgres}','Temporary read-only compatibility alias for post_like-members; retire after deployment.'),
 ('post_poll_visible_choices','public."post_poll-visible-choices"','ab7a4d06d41a7ae607f40f86949fbeb1','{postgres=arwdDxtm/postgres,authenticated=r/postgres,service_role=r/postgres}','Temporary read-only compatibility alias for post_poll-visible-choices; retire after deployment.')
 ) v(name,canonical_relation,source_hash,acl,description)
 loop
  t:=to_regclass(format('public.%I',r.name));
  canonical:=to_regclass(r.canonical_relation);
  if t is null or canonical is null or not has_table_privilege('authenticated',canonical,'SELECT') or not exists(select 1 from pg_class c where c.oid=t and c.relkind='v' and c.relowner=current_user::regrole and c.reloptions=array['security_invoker=true'] and c.relacl::text=r.acl and md5(pg_get_viewdef(c.oid,false))=r.source_hash and obj_description(c.oid,'pg_class')=r.description) or exists(select 1 from pg_attribute a where a.attrelid=t and a.attnum>0 and not a.attisdropped and (a.attacl is not null or a.atthasdef or col_description(t,a.attnum) is not null)) or exists(select 1 from pg_depend d where d.refclassid='pg_class'::regclass and d.refobjid=t and not(d.classid='pg_rewrite'::regclass and d.objid in (select oid from pg_rewrite where ev_class=t)) and not(d.classid='pg_type'::regclass and d.deptype='i')) then raise exception 'Unexpected view state: %',r.name; end if;
  if exists(select 1 from pg_proc p where p.oid<>t and p.prosrc ~ ('\m'||r.name||'\M')) or exists(select 1 from pg_views v where v.viewname<>r.name and v.definition ~ ('\m'||r.name||'\M')) or exists(select 1 from pg_policies p where coalesce(p.qual,'') ~ ('\m'||r.name||'\M') or coalesce(p.with_check,'') ~ ('\m'||r.name||'\M')) or exists(select 1 from cron.job j where j.command ~ ('\m'||r.name||'\M')) then raise exception 'Alias still referenced: %',r.name; end if;
  execute format('drop view public.%I restrict',r.name);
 end loop;
end
$retire$;
notify pgrst,'reload schema';
commit;
