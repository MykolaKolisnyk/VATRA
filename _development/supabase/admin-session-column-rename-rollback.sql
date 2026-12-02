-- Guarded reverse of the administrator session metadata rename.
set local lock_timeout='3s';
set local statement_timeout='45s';
set local search_path=pg_catalog;
do $rollback$
declare t oid; a smallint; k oid; f oid; r record; bm jsonb; am jsonb; bd jsonb; ad jsonb; km jsonb; kn jsonb; fm jsonb; fn jsonb; src text; restored text;
begin
 t:=to_regclass('admin_private.admin_staff');
 lock table admin_private.admin_staff in access exclusive mode;
 select attnum,to_jsonb(x)-'attname' into strict a,bm from pg_attribute x where attrelid=t and attname='unlocked_session-id' and not attisdropped and atttypid='uuid'::regtype;
 select oid,to_jsonb(c) into strict k,km from pg_constraint c where conrelid=t and conname='admin_staff-check' and contype='c' and convalidated and pg_get_constraintdef(oid)='CHECK ((("unlocked_session-id" IS NULL) = (unlocked_until IS NULL)))';
 if exists(select 1 from pg_attribute where attrelid=t and attname='unlocked_session_id' and not attisdropped)
 or (select count(*) from pg_depend where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=a)<>2
 or exists(select 1 from pg_depend where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=a and (classid<>'pg_constraint'::regclass or objid<>k))
 or (select count(*) from pg_proc where strpos(prosrc,'unlocked_session-id')>0)<>3
 then raise exception 'Unexpected rollback dependency'; end if;
 select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into bd from pg_depend d where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=a;
 alter table admin_private.admin_staff rename column "unlocked_session-id" to unlocked_session_id;
 select to_jsonb(x)-'attname' into strict am from pg_attribute x where attrelid=t and attnum=a and attname='unlocked_session_id';
 select to_jsonb(c) into strict kn from pg_constraint c where oid=k;
 select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into ad from pg_depend d where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=a;
 if bm is distinct from am or km is distinct from kn or bd is distinct from ad then raise exception 'Column metadata changed'; end if;
 for r in select * from (values
 ('admin_private.lock_panel()','db734fe1327630c9034a6b8a09ece922'),
 ('admin_private.require_staff()','33a99cd1d24e9e0708175108af1e3ead'),
 ('admin_private.unlock(text)','c3784fb2040141d4d5feec2fa5ee8601')
 ) as m(signature,source_hash)
 loop
  f:=to_regprocedure(r.signature);
  select to_jsonb(p)-'prosrc',p.prosrc into strict fm,src from pg_proc p where oid=f and proowner=current_user::regrole and prosecdef;
  restored:=replace(src,'"unlocked_session-id"','unlocked_session_id');
  if md5(restored)<>r.source_hash then raise exception 'Unexpected routine source'; end if;
  execute replace(pg_get_functiondef(f),'"unlocked_session-id"','unlocked_session_id');
  select to_jsonb(p)-'prosrc',p.prosrc into strict fn,src from pg_proc p where oid=f;
  if fm is distinct from fn or restored is distinct from src then raise exception 'Unexpected routine change'; end if;
 end loop;
 if exists(select 1 from pg_proc where strpos(prosrc,'unlocked_session-id')>0) then raise exception 'Unresolved rollback reference'; end if;
end
$rollback$;
notify pgrst,'reload schema';
