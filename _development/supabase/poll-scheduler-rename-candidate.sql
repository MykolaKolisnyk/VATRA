-- CANDIDATE ONLY: do not apply to production before REST/API compatibility
-- and deployment gates are satisfied. Preserve the four vote and schedule triggers and scheduler worker.
set local lock_timeout='3s';
set local statement_timeout='45s';
set local search_path=pg_catalog;
do $migration$
declare r record; g record; default_col record; obj oid; alias_oid oid; bm jsonb; am jsonb; bd jsonb; ad jsonb; ca jsonb; cb jsonb; grant_before jsonb; grant_after jsonb; cron_ref boolean; renamed int:=0; f oid; src text; rewritten text;
begin
 for r in select * from (values ('post_poll_votes','post_poll-votes'),('scheduled_feed_posts','scheduled_feed-posts')) as m(old_name,new_name)
 loop
  obj:=to_regclass(format('public.%I',r.old_name));
  if obj is null or to_regclass(format('public.%I',r.new_name)) is not null then raise exception 'Missing table or collision: %',r.old_name; end if;
  execute format('lock table public.%I in access exclusive mode',r.old_name);
  select to_jsonb(c)-'relname' into strict bm from pg_class c where oid=obj and relkind='r' and relowner=current_user::regrole and relrowsecurity and relacl is not null;
  if has_table_privilege('anon',obj,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') or not has_table_privilege('authenticated',obj,'SELECT') or not has_table_privilege('authenticated',obj,'INSERT') or not has_table_privilege('authenticated',obj,'DELETE')
   or exists(select 1 from pg_class c cross join lateral aclexplode(c.relacl) a where c.oid=obj and (a.grantee<>c.relowner and (a.grantee=0 or pg_get_userbyid(a.grantee) not in ('authenticated','service_role') or a.grantor<>c.relowner or a.is_grantable)))
   or exists(select 1 from pg_attribute where attrelid=obj and attnum>0 and not attisdropped and (attacl is not null or attidentity<>'' or attgenerated<>''))
   or (select count(*) from pg_trigger where tgrelid=obj and not tgisinternal)<>(case when r.old_name='post_poll_votes' then 3 else 1 end)
   or (select count(*) from pg_trigger t join pg_proc p on p.oid=t.tgfoid where t.tgrelid=obj and not t.tgisinternal and t.tgenabled='O' and (md5(p.prosrc),t.tgtype) in (select v.hash,v.tgtype from (values
    ('post_poll_votes','11a90ee29109413c4deb8194594c9c1d',29),
    ('post_poll_votes','0d0fba7a64212cffc83c7b0aac6ddac6',31),
    ('post_poll_votes','ede238aee9ff4098da62f5eb9e6127d8',29),
    ('scheduled_feed_posts','1abe72d5e27764b4beddc8bcbe5d5fd5',23)
   ) as v(rel,hash,tgtype) where v.rel=r.old_name))<>(case when r.old_name='post_poll_votes' then 3 else 1 end)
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
 f:=to_regprocedure('scheduler."publish_due-posts"()');
 select p.prosrc,to_jsonb(p)-'prosrc' into strict src,bm from pg_proc p where p.oid=f and p.proowner=current_user::regrole;
 if md5(src)<>'331f7a6de94bd2b6f18a40c068d2a1bb' or (length(src)-length(replace(src,'public.scheduled_feed_posts','')))/length('public.scheduled_feed_posts')<>5 then raise exception 'Publishing routine changed'; end if;
 rewritten:=replace(src,'public.scheduled_feed_posts','public."scheduled_feed-posts"');
 execute replace(pg_get_functiondef(f),'public.scheduled_feed_posts','public."scheduled_feed-posts"');
 select p.prosrc,to_jsonb(p)-'prosrc' into strict src,am from pg_proc p where p.oid=f;
 if src is distinct from rewritten or bm is distinct from am or exists(select 1 from pg_proc where prosrc ~ '(post_poll_votes|scheduled_feed_posts)') then raise exception 'Unresolved publishing dependency or metadata change'; end if;

end
$migration$;
notify pgrst,'reload schema';
