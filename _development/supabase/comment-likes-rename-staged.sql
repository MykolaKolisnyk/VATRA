-- Isolated SQL and REST tests passed at 0ea4b9cdc8b508a9fa0dc81dd93f34ca7137a5c7; apply once.
-- Preserve original table identity and existing RLS/ACL; legacy views mirror DML grants.
set local lock_timeout='3s';
set local statement_timeout='45s';
set local search_path=pg_catalog;
do $migration$
declare r record; g record; default_col record; obj oid; alias_oid oid; bm jsonb; am jsonb; bd jsonb; ad jsonb; ca jsonb; cb jsonb; grant_before jsonb; grant_after jsonb; cron_ref boolean; renamed int:=0; f oid; src text; rewritten text; routine_count int:=0;
begin
 for r in select * from (values ('avatar_comment_likes','avatar_comment-likes'),('post_comment_likes','post_comment-likes')) as m(old_name,new_name)
 loop
  obj:=to_regclass(format('public.%I',r.old_name));
  if obj is null or to_regclass(format('public.%I',r.new_name)) is not null then raise exception 'Missing table or collision: %',r.old_name; end if;
  execute format('lock table public.%I in access exclusive mode',r.old_name);
  select to_jsonb(c)-'relname' into strict bm from pg_class c where oid=obj and relkind='r' and relowner=current_user::regrole and relrowsecurity and relacl is not null;
  if has_table_privilege('anon',obj,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') or not has_table_privilege('authenticated',obj,'SELECT') or not has_table_privilege('authenticated',obj,'INSERT') or not has_table_privilege('authenticated',obj,'DELETE')
   or exists(select 1 from pg_class c cross join lateral aclexplode(c.relacl) a where c.oid=obj and (a.grantee<>c.relowner and (a.grantee=0 or pg_get_userbyid(a.grantee) not in ('anon','authenticated','service_role') or (pg_get_userbyid(a.grantee)='anon' and a.privilege_type<>'MAINTAIN') or a.grantor<>c.relowner or a.is_grantable)))
   or exists(select 1 from pg_attribute where attrelid=obj and attnum>0 and not attisdropped and (attacl is not null or attidentity<>'' or attgenerated<>''))
   or (select count(*) from pg_trigger where tgrelid=obj and not tgisinternal and tgenabled='O' and tgtype=5 and tgfoid='private."emit_member-notification"()'::regprocedure)<>1
   or (select count(*) from pg_trigger where tgrelid=obj and not tgisinternal)<>1
   or exists(select 1 from pg_publication_rel where prrelid=obj)
   or exists(select 1 from pg_depend where classid='pg_class'::regclass and objid=obj and deptype='e')
   or exists(select 1 from pg_proc where strpos(array_to_string(proconfig,','),r.old_name)>0)
   or exists(select 1 from pg_db_role_setting where strpos(array_to_string(setconfig,','),r.old_name)>0)
  then raise exception 'Unexpected dependency or grants: %',r.old_name; end if;
  if to_regclass('cron.job') is not null then
   execute 'select exists(select 1 from cron.job where strpos(command,$1)>0)' into cron_ref using r.old_name;
   if cron_ref then raise exception 'Unexpected Cron reference'; end if;
  end if;
  select jsonb_agg(jsonb_build_array(attname,atttypid,atttypmod,attcollation) order by attnum) into ca from pg_attribute where attrelid=obj and attnum>0 and not attisdropped;
  select jsonb_agg(to_jsonb(a) order by a.grantee,a.grantor,a.privilege_type) into grant_before from pg_class c cross join lateral aclexplode(c.relacl) a where c.oid=obj and a.grantee<>c.relowner and a.privilege_type in ('SELECT','INSERT','UPDATE','DELETE');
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
  for g in select a.grantee,string_agg(a.privilege_type,', ' order by a.privilege_type) as privileges from pg_class c cross join lateral aclexplode(c.relacl) a where c.oid=obj and a.grantee<>c.relowner and a.privilege_type in ('SELECT','INSERT','UPDATE','DELETE') group by a.grantee loop
   execute format('grant %s on table public.%I to %I',g.privileges,r.old_name,pg_get_userbyid(g.grantee));
  end loop;
  -- Explicitly copy base defaults so API metadata can discover omitted values.
  for default_col in select a.attname,pg_get_expr(x.adbin,x.adrelid) as expression from pg_attrdef x join pg_attribute a on a.attrelid=x.adrelid and a.attnum=x.adnum where x.adrelid=obj loop
   execute format('alter view public.%I alter column %I set default %s',r.old_name,default_col.attname,default_col.expression);
  end loop;
  select jsonb_agg(jsonb_build_array(attname,atttypid,atttypmod,attcollation) order by attnum) into cb from pg_attribute where attrelid=alias_oid and attnum>0 and not attisdropped;
  select jsonb_agg(to_jsonb(a) order by a.grantee,a.grantor,a.privilege_type) into grant_after from pg_class c cross join lateral aclexplode(c.relacl) a where c.oid=alias_oid and a.grantee<>c.relowner and a.privilege_type in ('SELECT','INSERT','UPDATE','DELETE');
  if ca is distinct from cb or grant_before is distinct from grant_after or pg_relation_is_updatable(alias_oid,false)<>28 or not exists(select 1 from pg_class where oid=alias_oid and reloptions=array['security_invoker=true']::text[] and relowner=current_user::regrole) or has_table_privilege('anon',alias_oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') or has_table_privilege('authenticated',alias_oid,'TRUNCATE') then raise exception 'Compatibility view mismatch'; end if;
  execute format('comment on view public.%I is %L',r.old_name,'Temporary writable compatibility alias for '||r.new_name||'; requires REST validation before deployment.');
  renamed:=renamed+1;
 end loop;
 if renamed<>2 then raise exception 'Unexpected rename count'; end if;
 -- Dispatch by TG_TABLE_NAME must use the actual renamed base table name.
 -- Event keys and kinds remain unchanged.
 for r in select * from (values
 ('private."emit_member-notification"()','d76b48ce8723d8700bb708fe3d63acb1',1,1),
 ('public."avatar_comment-page"(bigint,text,text,integer,integer)','812c8e846c7d62dc0f95ab1a66f0a6c3',2,0),
 ('public.comment_page(text,uuid,text,integer,integer)','f69adc1db922c2f8094a1d0f2ca199c9',0,2),
 ('public."comment_thread-page"(text,uuid,text,integer,integer,uuid)','42ebfeedf73ec97753d8b72d517cce10',0,1)
 ) as m(signature,original_hash,avatar_refs,post_refs)
 loop
  f:=to_regprocedure(r.signature);
  select p.prosrc,to_jsonb(p)-'prosrc' into strict src,bm from pg_proc p where p.oid=f and p.proowner=current_user::regrole;
  if md5(src)<>r.original_hash or (length(src)-length(replace(src,'avatar_comment_likes','')))/length('avatar_comment_likes')<>r.avatar_refs or (length(src)-length(replace(src,'post_comment_likes','')))/length('post_comment_likes')<>r.post_refs then raise exception 'Routine changed: %',r.signature; end if;
  if r.signature='private."emit_member-notification"()' then
   rewritten:=replace(replace(src,'tg_table_name=''avatar_comment_likes''','tg_table_name=''avatar_comment-likes'''),'tg_table_name=''post_comment_likes''','tg_table_name=''post_comment-likes''');
   execute replace(replace(pg_get_functiondef(f),'tg_table_name=''avatar_comment_likes''','tg_table_name=''avatar_comment-likes'''),'tg_table_name=''post_comment_likes''','tg_table_name=''post_comment-likes''');
  else
   rewritten:=replace(replace(src,'public.avatar_comment_likes','public."avatar_comment-likes"'),'public.post_comment_likes','public."post_comment-likes"');
   execute replace(replace(pg_get_functiondef(f),'public.avatar_comment_likes','public."avatar_comment-likes"'),'public.post_comment_likes','public."post_comment-likes"');
  end if;
  select p.prosrc,to_jsonb(p)-'prosrc' into strict src,am from pg_proc p where p.oid=f;
  if src is distinct from rewritten or bm is distinct from am then raise exception 'Routine metadata changed'; end if;
  routine_count:=routine_count+1;
 end loop;
 if routine_count<>4 or exists(select 1 from pg_proc where prosrc ~ '(avatar_comment_likes|post_comment_likes)') then raise exception 'Unresolved routine reference'; end if;

end
$migration$;
notify pgrst,'reload schema';
