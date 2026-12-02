-- Tested at 099b603591e147e97bb89cc576d3a55a753274de. Apply once; no access-control change.
set local lock_timeout='3s';
set local statement_timeout='45s';
set local search_path=pg_catalog;
do $migration$
declare t oid; a smallint; k oid; f oid; r record; bm jsonb; am jsonb; bd jsonb; ad jsonb; km jsonb; kn jsonb; fm jsonb; fn jsonb; src text; target text; check_def text; cron_refs boolean;
begin
 t:=to_regclass('admin_private.admin_staff');
 if t is null then raise exception 'Missing admin metadata table'; end if;
 lock table admin_private.admin_staff in access exclusive mode;
 if not exists(select 1 from pg_class where oid=t and relkind='r' and relrowsecurity and relowner=current_user::regrole)
 or has_table_privilege('anon',t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
 or has_table_privilege('authenticated',t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
 or exists(select 1 from pg_publication_rel where prrelid=t)
 or exists(select 1 from pg_trigger where tgrelid=t and not tgisinternal)
 then raise exception 'Unexpected metadata table exposure or triggers'; end if;
 select attnum,to_jsonb(x)-'attname' into strict a,bm from pg_attribute x where attrelid=t and attname='unlocked_session_id' and not attisdropped and atttypid='uuid'::regtype and attacl is null and not attnotnull and not atthasdef and attgenerated='' and attidentity='';
 select oid,to_jsonb(c),pg_get_constraintdef(oid) into strict k,km,check_def from pg_constraint c where conrelid=t and conname='admin_staff-check' and contype='c' and convalidated;
 if check_def<>'CHECK (((unlocked_session_id IS NULL) = (unlocked_until IS NULL)))'
 or exists(select 1 from pg_attribute where attrelid=t and attname='unlocked_session-id' and not attisdropped)
 or (select count(*) from pg_depend where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=a)<>2
 or exists(select 1 from pg_depend where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=a and (classid<>'pg_constraint'::regclass or objid<>k))
 or (select count(*) from pg_proc where strpos(prosrc,'unlocked_session_id')>0)<>3
 or exists(select 1 from pg_proc where strpos(array_to_string(proconfig,','),'unlocked_session_id')>0)
 or exists(select 1 from pg_db_role_setting where strpos(array_to_string(setconfig,','),'unlocked_session_id')>0)
 then raise exception 'Unexpected column dependency'; end if;
 if to_regclass('cron.job') is not null then
  execute 'select exists(select 1 from cron.job where strpos(command,$1)>0)' into cron_refs using 'unlocked_session_id';
  if cron_refs then raise exception 'Unexpected Cron dependency'; end if;
 end if;
 select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into bd from pg_depend d where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=a;
 alter table admin_private.admin_staff rename column unlocked_session_id to "unlocked_session-id";
 select to_jsonb(x)-'attname' into strict am from pg_attribute x where attrelid=t and attnum=a and attname='unlocked_session-id';
 select to_jsonb(c) into strict kn from pg_constraint c where oid=k;
 select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into ad from pg_depend d where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=a;
 if bm is distinct from am or km is distinct from kn or bd is distinct from ad or pg_get_constraintdef(k)<>replace(check_def,'unlocked_session_id','"unlocked_session-id"') then raise exception 'Column or constraint metadata changed'; end if;
 for r in select * from (values
 ('admin_private.lock_panel()','db734fe1327630c9034a6b8a09ece922',2),
 ('admin_private.require_staff()','33a99cd1d24e9e0708175108af1e3ead',1),
 ('admin_private.unlock(text)','c3784fb2040141d4d5feec2fa5ee8601',1)
 ) as m(signature,source_hash,refs)
 loop
  f:=to_regprocedure(r.signature);
  select to_jsonb(p)-'prosrc',p.prosrc into strict fm,src from pg_proc p where oid=f and proowner=current_user::regrole and prosecdef and md5(prosrc)=r.source_hash;
  if (length(src)-length(replace(src,'unlocked_session_id','')))/length('unlocked_session_id')<>r.refs or has_function_privilege('anon',f,'EXECUTE') then raise exception 'Unexpected function references or grants'; end if;
  target:=replace(src,'unlocked_session_id','"unlocked_session-id"');
  execute replace(pg_get_functiondef(f),'unlocked_session_id','"unlocked_session-id"');
  select to_jsonb(p)-'prosrc',p.prosrc into strict fn,src from pg_proc p where oid=f;
  if fm is distinct from fn or target is distinct from src then raise exception 'Routine changed unexpectedly'; end if;
 end loop;
 if exists(select 1 from pg_proc where strpos(prosrc,'unlocked_session_id')>0) then raise exception 'Unresolved column reference'; end if;
end
$migration$;
notify pgrst,'reload schema';
