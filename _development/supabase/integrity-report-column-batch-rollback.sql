-- Guarded reverse of four integrity/report column names. Coordinate with clients.
set local lock_timeout='3s';
set local statement_timeout='45s';
set local search_path=pg_catalog;
do $rollback$
declare r record; t oid; a smallint; f oid; bm jsonb; am jsonb; bd jsonb; ad jsonb; fm jsonb; fn jsonb; src text; restored text;
begin
 lock table public.post_comments,public.post_likes,public.post_saves,public.profile_reports in access exclusive mode;
 if (select count(*) from pg_proc where prosrc ~ '(person_post-id|reporter_user-id)')<>2 then raise exception 'Unexpected routine inventory'; end if;
 for r in select * from (values
 ('post_comments','person_post-id','person_post_id',3),
 ('post_likes','person_post-id','person_post_id',3),
 ('post_saves','person_post-id','person_post_id',3),
 ('profile_reports','reporter_user-id','reporter_user_id',4)
 ) as x(rel,current_name,old_name,deps)
 loop
  t:=to_regclass(format('public.%I',r.rel));
  select attnum,to_jsonb(x)-'attname' into strict a,bm from pg_attribute x where attrelid=t and attname=r.current_name and not attisdropped and atttypid='uuid'::regtype;
  if exists(select 1 from pg_attribute where attrelid=t and attname=r.old_name and not attisdropped) or (select count(*) from pg_depend where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=a)<>r.deps then raise exception 'Unexpected rollback dependency'; end if;
  select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into bd from pg_depend d where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=a;
  execute format('alter table public.%I rename column %I to %I',r.rel,r.current_name,r.old_name);
  select to_jsonb(x)-'attname' into strict am from pg_attribute x where attrelid=t and attnum=a and attname=r.old_name;
  select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into ad from pg_depend d where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=a;
  if bm is distinct from am or bd is distinct from ad then raise exception 'Column metadata changed'; end if;
 end loop;
 for r in select * from (values ('admin_private.mutate(text,text,text,text)','7f2f637a2695017b459c25b74c8b739c'),('admin_private.read_data(text,text,text,integer)','f422969f6ce64bdc7562f7f241f5e9a1')) x(signature,source_hash)
 loop
  f:=to_regprocedure(r.signature);
  select to_jsonb(p)-'prosrc',p.prosrc into strict fm,src from pg_proc p where oid=f and proowner=current_user::regrole and prosecdef;
  restored:=replace(replace(src,'"person_post-id"','person_post_id'),'"reporter_user-id"','reporter_user_id');
  if md5(restored)<>r.source_hash then raise exception 'Routine changed since batch'; end if;
  execute replace(replace(pg_get_functiondef(f),'"person_post-id"','person_post_id'),'"reporter_user-id"','reporter_user_id');
  select to_jsonb(p)-'prosrc',p.prosrc into strict fn,src from pg_proc p where oid=f;
  if fm is distinct from fn or restored is distinct from src then raise exception 'Routine metadata changed'; end if;
 end loop;
end
$rollback$;
notify pgrst,'reload schema';
