-- Transitional naming for two existing invoker-security views.
-- Preserve original view OIDs, definitions, owner, privileges and dependencies.
-- Legacy aliases remain until client release is independently verified.
set local lock_timeout='3s';
set local statement_timeout='45s';
set local search_path=pg_catalog;
do $migration$
declare r record; g record; obj oid; alias_oid oid; bm jsonb; am jsonb; bd jsonb; ad jsonb; acl_before jsonb; acl_after jsonb; cols_before jsonb; cols_after jsonb; flags integer; changed int:=0;
begin
 for r in select * from (values ('photo_album_summaries','photo_album-summaries',28),('post_poll_voters','post_poll-voters',0)) as m(old_name,new_name,updatable)
 loop
  obj:=to_regclass(format('public.%I',r.old_name));
  if obj is null or to_regclass(format('public.%I',r.new_name)) is not null then raise exception 'Missing view or collision'; end if;
  select to_jsonb(c)-'relname' into strict bm from pg_class c where oid=obj and relkind='v' and relowner='postgres'::regrole and reloptions=array['security_invoker=true']::text[] and relacl is not null;
  if pg_relation_is_updatable(obj,false)<>r.updatable or exists(select 1 from pg_trigger where tgrelid=obj) or exists(select 1 from pg_rewrite where ev_class=obj and rulename<>'_RETURN') or exists(select 1 from pg_attrdef where adrelid=obj) or exists(select 1 from pg_attribute where attrelid=obj and attnum>0 and attacl is not null) or exists(select 1 from pg_depend where classid='pg_class'::regclass and objid=obj and deptype='e') or exists(select 1 from pg_proc where strpos(prosrc,r.old_name)>0 or strpos(array_to_string(proconfig,','),r.old_name)>0) or exists(select 1 from cron.job where strpos(command,r.old_name)>0) or exists(select 1 from pg_db_role_setting where strpos(array_to_string(setconfig,','),r.old_name)>0) then raise exception 'Unexpected view dependency'; end if;
  if exists(select 1 from pg_class c cross join lateral aclexplode(c.relacl) a where c.oid=obj and (a.grantee not in ('postgres'::regrole,'authenticated'::regrole,'service_role'::regrole) or a.grantor<>'postgres'::regrole or a.is_grantable)) then raise exception 'Unexpected original grants'; end if;
  select jsonb_agg(to_jsonb(a) order by a.grantee,a.grantor,a.privilege_type) into acl_before from pg_class c cross join lateral aclexplode(c.relacl) a where c.oid=obj;
  select jsonb_agg(jsonb_build_array(attname,atttypid,atttypmod,attcollation) order by attnum) into cols_before from pg_attribute where attrelid=obj and attnum>0 and not attisdropped;
  select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into bd from pg_depend d where (d.classid='pg_class'::regclass and d.objid=obj) or (d.refclassid='pg_class'::regclass and d.refobjid=obj);
  execute format('alter view public.%I rename to %I',r.old_name,r.new_name);
  select to_jsonb(c)-'relname' into strict am from pg_class c where oid=obj and relname=r.new_name;
  select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into ad from pg_depend d where (d.classid='pg_class'::regclass and d.objid=obj) or (d.refclassid='pg_class'::regclass and d.refobjid=obj);
  if bm is distinct from am or bd is distinct from ad then raise exception 'Canonical view metadata changed'; end if;
  execute format('create view public.%I with (security_invoker=true) as select * from public.%I',r.old_name,r.new_name);
  alias_oid:=to_regclass(format('public.%I',r.old_name));
  for g in select distinct a.grantee from pg_class c cross join lateral aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a where c.oid=alias_oid and a.grantee<>c.relowner loop
   execute format('revoke all privileges on table public.%I from %s',r.old_name,case when g.grantee=0 then 'PUBLIC' else quote_ident(pg_get_userbyid(g.grantee)) end);
  end loop;
  for g in select a.grantee,string_agg(a.privilege_type,', ' order by a.privilege_type) as privileges from pg_class c cross join lateral aclexplode(c.relacl) a where c.oid=obj and a.grantee<>c.relowner group by a.grantee loop
   execute format('grant %s on table public.%I to %I',g.privileges,r.old_name,pg_get_userbyid(g.grantee));
  end loop;
  select jsonb_agg(to_jsonb(a) order by a.grantee,a.grantor,a.privilege_type) into acl_after from pg_class c cross join lateral aclexplode(c.relacl) a where c.oid=alias_oid;
  select jsonb_agg(jsonb_build_array(attname,atttypid,atttypmod,attcollation) order by attnum) into cols_after from pg_attribute where attrelid=alias_oid and attnum>0 and not attisdropped;
  if acl_before is distinct from acl_after or cols_before is distinct from cols_after or pg_relation_is_updatable(alias_oid,false)<>r.updatable or not exists(select 1 from pg_class where oid=alias_oid and relowner='postgres'::regrole and reloptions=array['security_invoker=true']::text[]) then raise exception 'Compatibility view differs in grants, columns or updatability'; end if;
  execute format('comment on view public.%I is %L',r.old_name,'Temporary compatibility alias for '||r.new_name||'; security invoker, retire after client migration.');
  changed:=changed+1;
 end loop;
 if changed<>2 then raise exception 'Unexpected view count'; end if;
end
$migration$;
notify pgrst,'reload schema';
