-- Rename two application schemas, preserving public RPC names, authentication logic and grants.
-- No Cron changes; apply only to the reviewed database state.
set local lock_timeout='3s';
set local statement_timeout='45s';
set local search_path=pg_catalog;
do $migration$
declare r record; obj oid; f oid; before_meta jsonb; after_meta jsonb; before_dep jsonb; after_dep jsonb; src text; updated text; renamed int:=0; rewritten int:=0;
begin
 for r in select * from (values
    ('vatra_security_private', 'security_private'),
    ('vatra_session_api', 'session_api')
 ) as m(old_name,new_name)
 loop
  select n.oid,to_jsonb(n)-'nspname' into strict obj,before_meta from pg_namespace n where n.nspname=r.old_name and n.nspowner='postgres'::regrole;
  if exists(select 1 from pg_namespace where nspname=r.new_name)
    or exists(select 1 from pg_depend d where d.classid='pg_namespace'::regclass and d.objid=obj and d.deptype='e')
    or exists(select 1 from cron.job where strpos(command,r.old_name)>0)
    or exists(select 1 from pg_db_role_setting where strpos(array_to_string(setconfig,','),r.old_name)>0)
    or exists(select 1 from pg_proc where strpos(array_to_string(proconfig,','),r.old_name)>0)
  then raise exception 'Unexpected dependency or name collision: %',r.old_name; end if;
  select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into before_dep from pg_depend d where (d.classid='pg_namespace'::regclass and d.objid=obj) or (d.refclassid='pg_namespace'::regclass and d.refobjid=obj);
  execute format('alter schema %I rename to %I',r.old_name,r.new_name);
  select to_jsonb(n)-'nspname' into strict after_meta from pg_namespace n where n.oid=obj and n.nspname=r.new_name;
  select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into after_dep from pg_depend d where (d.classid='pg_namespace'::regclass and d.objid=obj) or (d.refclassid='pg_namespace'::regclass and d.refobjid=obj);
  if before_meta is distinct from after_meta or before_dep is distinct from after_dep then raise exception 'Schema metadata changed: %',r.old_name; end if;
  renamed:=renamed+1;
 end loop;
 for r in select * from (values
    ('public.maintenance_access()', '2b7e8cd57eda96754894a9bb771a9d93', 'vatra_security_private.', 'security_private.', 2),
    ('public.my_sessions()', '5559f148f91562cc5f0069ef17bba15e', 'vatra_session_api.', 'session_api.', 1),
    ('public."my_sessions-v2"()', '98938be67f8bdd3921dd337b855a5cef', 'vatra_session_api.', 'session_api.', 1),
    ('public."my_sessions-v3"()', '7eb62b96d730fa72e80785337a411c89', 'vatra_session_api.', 'session_api.', 1),
    ('public."register_browser-session"(uuid,uuid)', '6ae5f108905c694dfdb4e5b14aaebd29', 'vatra_session_api.', 'session_api.', 1),
    ('public."revoke_browser-sessions"(uuid)', 'd5d7b08c3a82eacb9afa8800044ebbda', 'vatra_session_api.', 'session_api.', 1),
    ('public.revoke_session(uuid)', 'd985acb83f145e11c91389d83b8015c3', 'vatra_session_api.', 'session_api.', 1),
    ('security_private.is_owner()', '444c8e975b1654ac61a741b47af5d03c', 'vatra_security_private.', 'security_private.', 1),
    ('session_api.my_sessions_v3()', 'd23ab9525230909c846c5af5c89158e4', 'vatra_session_api.', 'session_api.', 1),
    ('session_api.register_browser_session(uuid,uuid)', 'f2c270e1ca2eed0f4c680ddbf70d1e06', 'vatra_session_api.', 'session_api.', 2),
    ('session_api.revoke_browser_sessions(uuid)', '96a70f262b0e0ccaef2d85f2bfc42506', 'vatra_session_api.', 'session_api.', 3)
 ) as m(signature,original_hash,old_ref,new_ref,expected_refs)
 loop
  f:=to_regprocedure(r.signature);
  select p.prosrc,to_jsonb(p)-'prosrc' into strict src,before_meta from pg_proc p where p.oid=f and p.proowner='postgres'::regrole;
  if md5(src)<>r.original_hash or (length(src)-length(replace(src,r.old_ref,'')))/length(r.old_ref)<>r.expected_refs then raise exception 'Routine changed: %',r.signature; end if;
  updated:=replace(src,r.old_ref,r.new_ref);
  execute replace(pg_get_functiondef(f),r.old_ref,r.new_ref);
  select p.prosrc,to_jsonb(p)-'prosrc' into strict src,after_meta from pg_proc p where p.oid=f;
  if updated is distinct from src or before_meta is distinct from after_meta then raise exception 'Unexpected routine metadata change: %',r.signature; end if;
  rewritten:=rewritten+1;
 end loop;
 if renamed<>2 or rewritten<>11 then raise exception 'Unexpected rename counts'; end if;
 if exists(select 1 from pg_proc where prosrc ~ 'vatra_(security_private|session_api)' or array_to_string(proconfig,',') ~ 'vatra_(security_private|session_api)')
  or exists(select 1 from cron.job where command ~ 'vatra_(security_private|session_api)')
  or exists(select 1 from pg_namespace where nspname in ('vatra_security_private','vatra_session_api'))
 then raise exception 'Unresolved legacy schema reference'; end if;
end
$migration$;
notify pgrst,'reload schema';
