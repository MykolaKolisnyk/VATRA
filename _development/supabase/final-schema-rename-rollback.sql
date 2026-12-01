-- Rollback the last legacy-prefixed application schema name.
-- No authorization, public RPC signature, or Edge Function changes.
set local lock_timeout='3s';
set local statement_timeout='45s';
set local search_path=pg_catalog;
do $migration$
declare n oid; f oid; bm jsonb; am jsonb; bd jsonb; ad jsonb; src text; updated text; old_ref text:='restriction_private.'; new_ref text:='vatra_restriction_private.';
begin
 select oid,to_jsonb(s)-'nspname' into strict n,bm from pg_namespace s where nspname='restriction_private' and nspowner='postgres'::regrole;
 if exists(select 1 from pg_namespace where nspname='vatra_restriction_private')
 or exists(select 1 from pg_depend where classid='pg_namespace'::regclass and objid=n and deptype='e')
 or exists(select 1 from cron.job where strpos(command,'restriction_private')>0)
 or exists(select 1 from pg_db_role_setting where strpos(array_to_string(setconfig,','),'restriction_private')>0)
 or exists(select 1 from pg_proc where strpos(array_to_string(proconfig,','),'restriction_private')>0)
 then raise exception 'Unexpected dependency or collision'; end if;
 select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into bd from pg_depend d where (d.classid='pg_namespace'::regclass and d.objid=n) or (d.refclassid='pg_namespace'::regclass and d.refobjid=n);
 execute format('alter schema %I rename to %I','restriction_private','vatra_restriction_private');
 select to_jsonb(s)-'nspname' into strict am from pg_namespace s where oid=n and nspname='vatra_restriction_private';
 select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into ad from pg_depend d where (d.classid='pg_namespace'::regclass and d.objid=n) or (d.refclassid='pg_namespace'::regclass and d.refobjid=n);
 if bm is distinct from am or bd is distinct from ad then raise exception 'Schema metadata changed'; end if;
 f:=to_regprocedure('public.restriction_notice(text,text)');
 select prosrc,to_jsonb(p)-'prosrc' into strict src,bm from pg_proc p where oid=f and proowner='postgres'::regrole;
 if md5(replace(src,old_ref,new_ref))<>'150246d74fd0fa0487ac828c85fd05cd' or (length(src)-length(replace(src,old_ref,'')))/length(old_ref)<>1 then raise exception 'Dependent routine changed'; end if;
 updated:=replace(src,old_ref,new_ref);
 execute replace(pg_get_functiondef(f),old_ref,new_ref);
 select prosrc,to_jsonb(p)-'prosrc' into strict src,am from pg_proc p where oid=f;
 if src is distinct from updated or bm is distinct from am then raise exception 'Routine metadata changed'; end if;
 if exists(select 1 from pg_proc where strpos(prosrc,old_ref)>0) then raise exception 'Unresolved reference'; end if;
end
$migration$;
notify pgrst,'reload schema';
