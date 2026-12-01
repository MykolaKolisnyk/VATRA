-- Normalize two derived poll statistics tables. Legacy names are SELECT-only
-- security-invoker compatibility views for existing browser readers.
-- All writes remain on the original tables, via the reviewed trigger functions.
set local lock_timeout='3s';
set local statement_timeout='45s';
set local search_path=pg_catalog;
do $migration$
declare r record; g record; obj oid; alias_oid oid; f oid; bm jsonb; am jsonb; bd jsonb; ad jsonb; cols_before jsonb; cols_after jsonb; src text; updated text; rewritten int:=0; renamed int:=0;
begin
 for r in select * from (values ('post_poll_counts','post_poll-counts'),('post_poll_visible_choices','post_poll-visible-choices')) as m(old_name,new_name)
 loop
  obj:=to_regclass(format('public.%I',r.old_name));
  if obj is null or to_regclass(format('public.%I',r.new_name)) is not null then raise exception 'Missing table or collision'; end if;
  execute format('lock table public.%I in access exclusive mode',r.old_name);
  select to_jsonb(c)-'relname' into strict bm from pg_class c where oid=obj and relkind='r' and relowner='postgres'::regrole and relrowsecurity and relacl is not null;
  if exists(select 1 from pg_class c cross join lateral aclexplode(c.relacl) a where c.oid=obj and (a.grantee not in ('postgres'::regrole,'authenticated'::regrole,'service_role'::regrole) or a.grantor<>'postgres'::regrole or a.is_grantable or (a.grantee='authenticated'::regrole and a.privilege_type<>'SELECT'))) or has_table_privilege('anon',obj,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') or not has_table_privilege('authenticated',obj,'SELECT') or exists(select 1 from pg_attribute where attrelid=obj and attnum>0 and attacl is not null) or exists(select 1 from pg_publication_rel where prrelid=obj) or exists(select 1 from pg_depend where classid='pg_class'::regclass and objid=obj and deptype='e') or exists(select 1 from cron.job where strpos(command,r.old_name)>0) or exists(select 1 from pg_proc where strpos(array_to_string(proconfig,','),r.old_name)>0) or exists(select 1 from pg_db_role_setting where strpos(array_to_string(setconfig,','),r.old_name)>0) then raise exception 'Unexpected grants or dependencies: %',r.old_name; end if;
  select jsonb_agg(jsonb_build_array(attname,atttypid,atttypmod,attcollation) order by attnum) into cols_before from pg_attribute where attrelid=obj and attnum>0 and not attisdropped;
  select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into bd from pg_depend d where (d.classid='pg_class'::regclass and d.objid=obj) or (d.refclassid='pg_class'::regclass and d.refobjid=obj);
  execute format('alter table public.%I rename to %I',r.old_name,r.new_name);
  select to_jsonb(c)-'relname' into strict am from pg_class c where oid=obj and relname=r.new_name;
  select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into ad from pg_depend d where (d.classid='pg_class'::regclass and d.objid=obj) or (d.refclassid='pg_class'::regclass and d.refobjid=obj);
  if bm is distinct from am or bd is distinct from ad then raise exception 'Original table metadata changed'; end if;
  execute format('create view public.%I with (security_invoker=true) as select * from public.%I',r.old_name,r.new_name);
  alias_oid:=to_regclass(format('public.%I',r.old_name));
  for g in select distinct a.grantee from pg_class c cross join lateral aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a where c.oid=alias_oid and a.grantee<>c.relowner loop
   execute format('revoke all privileges on table public.%I from %s',r.old_name,case when g.grantee=0 then 'PUBLIC' else quote_ident(pg_get_userbyid(g.grantee)) end);
  end loop;
  execute format('grant select on table public.%I to authenticated, service_role',r.old_name);
  select jsonb_agg(jsonb_build_array(attname,atttypid,atttypmod,attcollation) order by attnum) into cols_after from pg_attribute where attrelid=alias_oid and attnum>0 and not attisdropped;
  if cols_before is distinct from cols_after or not exists(select 1 from pg_class where oid=alias_oid and reloptions=array['security_invoker=true']::text[] and relowner='postgres'::regrole) or has_table_privilege('anon',alias_oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') or not has_table_privilege('authenticated',alias_oid,'SELECT') or not has_table_privilege('service_role',alias_oid,'SELECT') or has_table_privilege('authenticated',alias_oid,'INSERT,UPDATE,DELETE,TRUNCATE') or has_table_privilege('service_role',alias_oid,'INSERT,UPDATE,DELETE,TRUNCATE') then raise exception 'Compatibility view mismatch'; end if;
  execute format('comment on view public.%I is %L',r.old_name,'Temporary read-only compatibility alias for '||r.new_name||'; retire after deployment.');
  renamed:=renamed+1;
 end loop;
 for r in select * from (values
 ('scheduler.initialize_poll()','aaef41026f749dff5f690415168b1c54','public.post_poll_counts','public."post_poll-counts"',1),
 ('scheduler."refresh_vote-counts"()','b8aeffd9f8299eece65dbdef0397c998','public.post_poll_counts','public."post_poll-counts"',4),
 ('scheduler."sync_visible-poll-choices"()','6932ae6f4ba36fb2c1d1cf5e7a2451cd','public.post_poll_visible_choices','public."post_poll-visible-choices"',2)
 ) as m(signature,original_hash,old_ref,new_ref,expected_refs)
 loop
  f:=to_regprocedure(r.signature);
  select prosrc,to_jsonb(p)-'prosrc' into strict src,bm from pg_proc p where oid=f and proowner='postgres'::regrole;
  if md5(src)<>r.original_hash or (length(src)-length(replace(src,r.old_ref,'')))/length(r.old_ref)<>r.expected_refs then raise exception 'Routine changed: %',r.signature; end if;
  updated:=replace(src,r.old_ref,r.new_ref);
  execute replace(pg_get_functiondef(f),r.old_ref,r.new_ref);
  select prosrc,to_jsonb(p)-'prosrc' into strict src,am from pg_proc p where oid=f;
  if updated is distinct from src or bm is distinct from am then raise exception 'Routine metadata changed'; end if;
  rewritten:=rewritten+1;
 end loop;
 if renamed<>2 or rewritten<>3 or exists(select 1 from pg_proc where prosrc ~ 'post_poll_(counts|visible_choices)') then raise exception 'Unresolved dependency'; end if;
end
$migration$;
notify pgrst,'reload schema';
