-- Rename three application schemas without changing API names, ownership or grants.
-- No Cron changes. Review and apply only to the audited database state.
set local lock_timeout='3s';
set local statement_timeout='45s';
set local search_path=pg_catalog;
do $migration$
declare r record; obj oid; f oid; before_meta jsonb; after_meta jsonb; before_dep jsonb; after_dep jsonb; src text; updated text; renamed int:=0; rewritten int:=0;
begin
 for r in select * from (values
    ('vatra_guest_private', 'guest_private'),
    ('vatra_internal', 'internal'),
    ('vatra_market_private', 'market_private')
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
    ('public.search_site(text,integer)', '78e549d275c4659e520ec50ee3a01d73', 'vatra_market_private.', 'market_private.', 1),
    ('guest_private.public_name(bigint)', 'b078ed939dc40031392e5d2e7d8bbac5', 'vatra_guest_private.', 'guest_private.', 1),
    ('market_private.guard_listing()', 'c82a0f98cafc25085ad3090341f57a1a', 'vatra_market_private.', 'market_private.', 3)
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
 if renamed<>3 or rewritten<>3 then raise exception 'Unexpected rename counts'; end if;
 if exists(select 1 from pg_proc where prosrc ~ 'vatra_(guest_private|internal|market_private)' or array_to_string(proconfig,',') ~ 'vatra_(guest_private|internal|market_private)')
  or exists(select 1 from cron.job where command ~ 'vatra_(guest_private|internal|market_private)')
  or exists(select 1 from pg_namespace where nspname in ('vatra_guest_private','vatra_internal','vatra_market_private'))
 then raise exception 'Unresolved legacy schema reference'; end if;
end
$migration$;
notify pgrst,'reload schema';
