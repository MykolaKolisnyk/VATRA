-- EMERGENCY ROLLBACK ONLY: after the matching eight-column migration, with coordinated client release.
-- Eight fields, six tables, eleven routines. No changes to permissions or predicates.
set local lock_timeout='3s';
set local statement_timeout='45s';
set local search_path=pg_catalog;
do $batch$
declare r record; m record; t oid; a smallint; f oid; before_meta jsonb; after_meta jsonb; before_deps jsonb; after_deps jsonb; before_objects jsonb; after_objects jsonb; src text; target text; definition text; acl text; cron_ref boolean; changed int:=0;
begin
 lock table public.marketplace_cases,public.marketplace_listings,public."marketplace_moderation-history",public.marketplace_suspensions,public.member_blocks,public.profile_presence in access exclusive mode;
 if (select count(*) from pg_proc where prosrc ~ '(seller_member-id|rules_accepted-at|blocked_member-id|blocker_member-id|last_seen-at)')<>11 then raise exception 'Unexpected routine inventory'; end if;
 for r in select * from (values
 ('marketplace_cases','seller_member-id','seller_vatra_id','bigint',true,false,'',0),
 ('marketplace_listings','rules_accepted-at','rules_accepted_at','timestamp with time zone',false,false,'authenticated:SELECT:false',0),
 ('marketplace_listings','seller_member-id','seller_vatra_id','bigint',true,false,'authenticated:INSERT:false,authenticated:SELECT:false',10),
 ('marketplace_moderation-history','seller_member-id','seller_vatra_id','bigint',true,false,'authenticated:SELECT:false',1),
 ('marketplace_suspensions','seller_member-id','seller_vatra_id','bigint',true,false,'',4),
 ('member_blocks','blocked_member-id','blocked_vatra_id','bigint',true,false,'',8),
 ('member_blocks','blocker_member-id','blocker_vatra_id','bigint',true,false,'',9),
 ('profile_presence','last_seen-at','last_seen_at','timestamp with time zone',true,true,'authenticated:UPDATE:false',2)
 ) as m(rel,old_name,new_name,type_name,required,has_default,expected_acl,deps)
 loop
  t:=to_regclass(format('public.%I',r.rel));
  if not exists(select 1 from pg_class where oid=t and relkind='r' and relrowsecurity and relowner=current_user::regrole)
   or exists(select 1 from pg_publication_rel where prrelid=t)
   or has_table_privilege('anon',t,'SELECT,INSERT,UPDATE,DELETE')
  then raise exception 'Unexpected relation exposure: %',r.rel; end if;
  select attnum,to_jsonb(x)-'attname' into strict a,before_meta from pg_attribute x where attrelid=t and attname=r.old_name and not attisdropped and format_type(atttypid,atttypmod)=r.type_name and attnotnull=r.required and atthasdef=r.has_default and attidentity='' and attgenerated='';
  select coalesce(string_agg(pr.rolname||':'||x.privilege_type||':'||x.is_grantable::text,',' order by pr.rolname,x.privilege_type),'') into acl from pg_attribute y cross join lateral aclexplode(y.attacl) x join pg_roles pr on pr.oid=x.grantee where y.attrelid=t and y.attnum=a;
  if acl<>r.expected_acl or exists(select 1 from pg_attribute where attrelid=t and attname=r.new_name and not attisdropped)
   or (select count(*) from pg_depend where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=a)<>r.deps
   or exists(select 1 from pg_depend d where d.refclassid='pg_class'::regclass and d.refobjid=t and d.refobjsubid=a and d.classid not in ('pg_class'::regclass,'pg_constraint'::regclass,'pg_attrdef'::regclass,'pg_policy'::regclass))
   or exists(select 1 from pg_proc where strpos(array_to_string(proconfig,','),r.old_name)>0)
   or exists(select 1 from pg_db_role_setting where strpos(array_to_string(setconfig,','),r.old_name)>0)
  then raise exception 'Unexpected column dependency or ACL: %.%',r.rel,r.old_name; end if;
  if to_regclass('cron.job') is not null then
   execute 'select exists(select 1 from cron.job where strpos(command,$1)>0)' into cron_ref using r.old_name;
   if cron_ref then raise exception 'Unexpected Cron reference'; end if;
  end if;
  select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into before_deps from pg_depend d where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=a;
  select coalesce(jsonb_agg(jsonb_build_object('class',d.classid,'id',d.objid,'metadata',case d.classid when 'pg_class'::regclass then (select to_jsonb(i) from pg_index i where i.indexrelid=d.objid) when 'pg_constraint'::regclass then (select to_jsonb(c) from pg_constraint c where c.oid=d.objid) when 'pg_policy'::regclass then (select to_jsonb(p) from pg_policy p where p.oid=d.objid) when 'pg_attrdef'::regclass then (select to_jsonb(ad) from pg_attrdef ad where ad.oid=d.objid) end) order by d.classid,d.objid,d.deptype),'[]'::jsonb) into before_objects from pg_depend d where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=a;
  execute format('alter table public.%I rename column %I to %I',r.rel,r.old_name,r.new_name);
  select to_jsonb(x)-'attname' into strict after_meta from pg_attribute x where attrelid=t and attnum=a and attname=r.new_name;
  select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into after_deps from pg_depend d where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=a;
  select coalesce(jsonb_agg(jsonb_build_object('class',d.classid,'id',d.objid,'metadata',case d.classid when 'pg_class'::regclass then (select to_jsonb(i) from pg_index i where i.indexrelid=d.objid) when 'pg_constraint'::regclass then (select to_jsonb(c) from pg_constraint c where c.oid=d.objid) when 'pg_policy'::regclass then (select to_jsonb(p) from pg_policy p where p.oid=d.objid) when 'pg_attrdef'::regclass then (select to_jsonb(ad) from pg_attrdef ad where ad.oid=d.objid) end) order by d.classid,d.objid,d.deptype),'[]'::jsonb) into after_objects from pg_depend d where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=a;
  if before_meta is distinct from after_meta or before_deps is distinct from after_deps or before_objects is distinct from after_objects then raise exception 'Column or dependent object changed'; end if;
  changed:=changed+1;
 end loop;
 for r in select * from (values
 ('public."has_block-between"(bigint)','4796e0ff36ff9a353f34df25ce6f1c42',0,0,2,2,0),
 ('admin_private.mutate(text,text,text,text)','d6bbb707360b28b6372abd68bf67f02b',2,0,0,0,0),
 ('admin_private.read_data(text,text,text,integer)','833d5738081adb3663a2278b8423dabb',5,0,0,0,0),
 ('market_private."log_case-resolution"()','ee6afee7e39a53fbb4fd6fe6171696bc',4,0,0,0,0),
 ('market_private."set_case-seller"()','14ea261c2abfb8604ba9db49a39f5e72',3,0,0,0,0),
 ('market_private.guard_listing()','0f05f2e3266478380f21656ff3aadb27',2,1,0,0,0),
 ('market_private.is_suspended(bigint)','a4e65b3f5ff5cc18146b881c260faf83',1,0,0,0,0),
 ('market_private.log_listing()','cfd01c5fb2b377a677355e0492e76d26',4,0,0,0,0),
 ('market_private.log_suspension()','c921d4574bfc7e4244f6ddedd6d5acf0',4,0,0,0,0),
 ('private."stamp_profile-presence"()','31f07dd5bfbacc45d2658f0c3d902ac7',0,0,0,0,1),
 ('public.search_site(text,integer)','5a2b676e70f1230e086d53ad2a058bf7',2,0,0,0,0)
 ) as m(signature,source_hash,seller_refs,rules_refs,blocked_refs,blocker_refs,presence_refs)
 loop
  f:=to_regprocedure(r.signature);
  select to_jsonb(p)-'prosrc',p.prosrc into strict before_meta,src from pg_proc p where oid=f and proowner=current_user::regrole ;
  target:=src;definition:=pg_get_functiondef(f);
  for m in select * from (values ('seller_member-id','seller_vatra_id',r.seller_refs),('rules_accepted-at','rules_accepted_at',r.rules_refs),('blocked_member-id','blocked_vatra_id',r.blocked_refs),('blocker_member-id','blocker_vatra_id',r.blocker_refs),('last_seen-at','last_seen_at',r.presence_refs)) x(old_name,new_name,refs)
  loop
   if (length(src)-length(replace(src,quote_ident(m.old_name),'')))/length(quote_ident(m.old_name))<>m.refs then raise exception 'Unexpected routine reference count'; end if;
   target:=replace(target,quote_ident(m.old_name),m.new_name);
   definition:=replace(definition,quote_ident(m.old_name),m.new_name);
  end loop;
  if md5(target)<>r.source_hash then raise exception 'Unexpected canonical routine source: %',r.signature; end if;
  execute definition;
  select to_jsonb(p)-'prosrc',p.prosrc into strict after_meta,src from pg_proc p where oid=f;
  if before_meta is distinct from after_meta or target is distinct from src then raise exception 'Unexpected routine change'; end if;
 end loop;
 if changed<>8 or exists(select 1 from pg_proc where prosrc ~ '(seller_member-id|rules_accepted-at|blocked_member-id|blocker_member-id|last_seen-at)') then raise exception 'Incomplete batch'; end if;
end
$batch$;
notify pgrst,'reload schema';
