-- Tested at a164eaf350ad18b14c0b610478ae93084e55c92d. Apply once.
-- Preserve generated expressions, FK actions, RLS, indexes and API result keys.
set local lock_timeout='3s';
set local statement_timeout='45s';
set local search_path=pg_catalog;
do $batch$
declare r record; t oid; a smallint; f oid; bm jsonb; am jsonb; bd jsonb; ad jsonb; cm jsonb; cn jsonb; fm jsonb; fn jsonb; src text; target text; expected_expression text; cron_ref boolean; changed int:=0;
begin
 lock table public.post_comments,public.post_likes,public.post_saves,public.profile_reports in access exclusive mode;
 if (select count(*) from pg_proc where prosrc ~ '(person_post_id|reporter_user_id)')<>2 then raise exception 'Unexpected routine inventory'; end if;
 for r in select * from (values
 ('post_comments','person_post_id','person_post-id','s',false,3,'post_comments-person-post-fk','post_comments-person-post-fk-idx',null::text),
 ('post_likes','person_post_id','person_post-id','s',false,3,'post_likes-person-post-fk','post_likes-person-post-fk-idx',null::text),
 ('post_saves','person_post_id','person_post-id','s',false,3,'post_saves-person-post-fk','post_saves-person-post-fk-idx',null::text),
 ('profile_reports','reporter_user_id','reporter_user-id','',true,4,'profile_reports-reporter-user-id-fkey','profile_reports-unique-target-reason-photo','profile_reports-submit-own')
 ) as m(rel,old_name,new_name,generated,required,dep_count,fk_name,index_name,policy_name)
 loop
  t:=to_regclass(format('public.%I',r.rel));
  if not exists(select 1 from pg_class where oid=t and relkind='r' and relrowsecurity and relowner=current_user::regrole)
   or exists(select 1 from pg_publication_rel where prrelid=t)
   or has_table_privilege('anon',t,'SELECT,INSERT,UPDATE,DELETE')
  then raise exception 'Unexpected table exposure: %',r.rel; end if;
  select attnum,to_jsonb(x)-'attname' into strict a,bm from pg_attribute x where attrelid=t and attname=r.old_name and not attisdropped and atttypid='uuid'::regtype and attacl is null and attnotnull=r.required and atthasdef and attidentity='' and attgenerated::text=r.generated;
  select pg_get_expr(d.adbin,d.adrelid) into strict expected_expression from pg_attrdef d where adrelid=t and adnum=a;
  if (r.generated='s' and regexp_replace(expected_expression,'[[:space:]]+','','g')<>'CASEWHEN(post_kind=''person''::text)THENpost_idELSENULL::uuidEND')
   or (r.generated='' and expected_expression<>'auth.uid()')
   or exists(select 1 from pg_attribute where attrelid=t and attname=r.new_name and not attisdropped)
   or (select count(*) from pg_depend where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=a)<>r.dep_count
   or not exists(select 1 from pg_constraint c where conrelid=t and conname=r.fk_name and contype='f' and convalidated and conkey=array[a]::smallint[] and confdeltype='c' and confrelid=(case when r.generated='s' then 'public.feed_posts'::regclass else 'auth.users'::regclass end))
   or not exists(select 1 from pg_index i join pg_class c on c.oid=i.indexrelid where i.indrelid=t and c.relname=r.index_name and i.indisvalid and i.indisready and a=any(i.indkey))
   or (r.policy_name is not null and not exists(select 1 from pg_policy where polrelid=t and polname=r.policy_name and polcmd='a'))
   or exists(select 1 from pg_depend d where d.refclassid='pg_class'::regclass and d.refobjid=t and d.refobjsubid=a and not (
    (d.classid='pg_attrdef'::regclass and d.objid=(select oid from pg_attrdef where adrelid=t and adnum=a))
    or (d.classid='pg_constraint'::regclass and d.objid=(select oid from pg_constraint where conrelid=t and conname=r.fk_name))
    or (d.classid='pg_class'::regclass and d.objid=to_regclass(format('public.%I',r.index_name)))
    or (r.policy_name is not null and d.classid='pg_policy'::regclass and d.objid=(select oid from pg_policy where polrelid=t and polname=r.policy_name))
   ))
   or exists(select 1 from pg_proc where strpos(array_to_string(proconfig,','),r.old_name)>0)
   or exists(select 1 from pg_db_role_setting where strpos(array_to_string(setconfig,','),r.old_name)>0)
  then raise exception 'Unexpected dependency or expression: %.%',r.rel,r.old_name; end if;
  if to_regclass('cron.job') is not null then
   execute 'select exists(select 1 from cron.job where strpos(command,$1)>0)' into cron_ref using r.old_name;
   if cron_ref then raise exception 'Unexpected Cron reference'; end if;
  end if;
  select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into bd from pg_depend d where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=a;
  select jsonb_build_object('constraints',(select jsonb_agg(to_jsonb(c) order by oid) from pg_constraint c where conrelid=t),'indexes',(select jsonb_agg(to_jsonb(i) order by indexrelid) from pg_index i where indrelid=t),'policies',(select jsonb_agg(to_jsonb(p) order by oid) from pg_policy p where polrelid=t),'defaults',(select jsonb_agg(to_jsonb(d) order by oid) from pg_attrdef d where adrelid=t)) into cm;
  execute format('alter table public.%I rename column %I to %I',r.rel,r.old_name,r.new_name);
  select to_jsonb(x)-'attname' into strict am from pg_attribute x where attrelid=t and attnum=a and attname=r.new_name;
  select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into ad from pg_depend d where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=a;
  select jsonb_build_object('constraints',(select jsonb_agg(to_jsonb(c) order by oid) from pg_constraint c where conrelid=t),'indexes',(select jsonb_agg(to_jsonb(i) order by indexrelid) from pg_index i where indrelid=t),'policies',(select jsonb_agg(to_jsonb(p) order by oid) from pg_policy p where polrelid=t),'defaults',(select jsonb_agg(to_jsonb(d) order by oid) from pg_attrdef d where adrelid=t)) into cn;
  if bm is distinct from am or bd is distinct from ad or cm is distinct from cn then raise exception 'Column or integrity metadata changed'; end if;
  changed:=changed+1;
 end loop;
 for r in select * from (values
 ('admin_private.mutate(text,text,text,text)','7f2f637a2695017b459c25b74c8b739c',1,0),
 ('admin_private.read_data(text,text,text,integer)','f422969f6ce64bdc7562f7f241f5e9a1',2,1)
 ) as m(signature,source_hash,post_refs,reporter_refs)
 loop
  f:=to_regprocedure(r.signature);
  select to_jsonb(p)-'prosrc',p.prosrc into strict fm,src from pg_proc p where oid=f and proowner=current_user::regrole and prosecdef and md5(prosrc)=r.source_hash;
  if (length(src)-length(replace(src,'person_post_id','')))/length('person_post_id')<>r.post_refs
   or (length(src)-length(replace(src,'reporter_user_id','')))/length('reporter_user_id')<>r.reporter_refs
   or has_function_privilege('anon',f,'EXECUTE')
  then raise exception 'Unexpected routine references or grants'; end if;
  target:=replace(replace(src,'person_post_id','"person_post-id"'),'reporter_user_id','"reporter_user-id"');
  execute replace(replace(pg_get_functiondef(f),'person_post_id','"person_post-id"'),'reporter_user_id','"reporter_user-id"');
  select to_jsonb(p)-'prosrc',p.prosrc into strict fn,src from pg_proc p where oid=f;
  if fm is distinct from fn or target is distinct from src then raise exception 'Unexpected routine change'; end if;
 end loop;
 if changed<>4 or exists(select 1 from pg_proc where prosrc ~ '(person_post_id|reporter_user_id)') then raise exception 'Incomplete batch'; end if;
end
$batch$;
notify pgrst,'reload schema';
