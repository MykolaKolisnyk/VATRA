-- Rollback moderation history table name only; keep rows, RLS and grants.
set local lock_timeout='3s';
set local statement_timeout='45s';
set local search_path=pg_catalog;
do $migration$
declare r record; obj oid; f oid; bm jsonb; am jsonb; bd jsonb; ad jsonb; src text; updated text; rewritten int:=0;
begin
 obj:=to_regclass('public."marketplace_moderation-history"');
 if obj is null or to_regclass('public."marketplace_moderation_history"') is not null then raise exception 'Missing source or name collision'; end if;
 execute format('lock table public.%I in access exclusive mode','marketplace_moderation-history');
 select to_jsonb(c)-'relname' into strict bm from pg_class c where oid=obj and relkind='r' and relowner='postgres'::regrole and relrowsecurity;
 if has_table_privilege('anon',obj,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') or has_table_privilege('authenticated',obj,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') or exists(select 1 from pg_depend where classid='pg_class'::regclass and objid=obj and deptype='e') or exists(select 1 from pg_publication_rel where prrelid=obj) or exists(select 1 from cron.job where strpos(command,'marketplace_moderation-history')>0) or exists(select 1 from pg_db_role_setting where strpos(array_to_string(setconfig,','),'marketplace_moderation-history')>0) or exists(select 1 from pg_proc where strpos(array_to_string(proconfig,','),'marketplace_moderation-history')>0) then raise exception 'Unexpected dependency or client grant'; end if;
 select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into bd from pg_depend d where (d.classid='pg_class'::regclass and d.objid=obj) or (d.refclassid='pg_class'::regclass and d.refobjid=obj);
 execute format('alter table public.%I rename to %I','marketplace_moderation-history','marketplace_moderation_history');
 select to_jsonb(c)-'relname' into strict am from pg_class c where oid=obj and relname='marketplace_moderation_history';
 select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into ad from pg_depend d where (d.classid='pg_class'::regclass and d.objid=obj) or (d.refclassid='pg_class'::regclass and d.refobjid=obj);
 if bm is distinct from am or bd is distinct from ad then raise exception 'Table metadata changed'; end if;
 for r in select * from (values
    ('admin_private.mutate(text,text,text,text)','0a60869fbc9c6d02e16017163960f063',1),
    ('market_private."log_case-resolution"()','f3c4bf33ef31be78c5774ce004126c59',2),
    ('market_private.log_listing()','3bf12bd8209c32655bf35d8ff4bfeb3c',2),
    ('market_private.log_suspension()','25318f77a8ad08aa51fa996301ffbd73',2)
 ) as m(signature,original_hash,expected_refs)
 loop
  f:=to_regprocedure(r.signature);
  select prosrc,to_jsonb(p)-'prosrc' into strict src,bm from pg_proc p where oid=f and proowner='postgres'::regrole;
  if md5(replace(src,'public."marketplace_moderation-history"','public.marketplace_moderation_history'))<>r.original_hash or (length(src)-length(replace(src,'public."marketplace_moderation-history"','')))/length('public."marketplace_moderation-history"')<>r.expected_refs then raise exception 'Routine changed: %',r.signature; end if;
  updated:=replace(src,'public."marketplace_moderation-history"','public.marketplace_moderation_history');
  execute replace(pg_get_functiondef(f),'public."marketplace_moderation-history"','public.marketplace_moderation_history');
  select prosrc,to_jsonb(p)-'prosrc' into strict src,am from pg_proc p where oid=f;
  if updated is distinct from src or bm is distinct from am then raise exception 'Unexpected routine metadata change'; end if;
  rewritten:=rewritten+1;
 end loop;
 if rewritten<>4 or exists(select 1 from pg_proc where strpos(prosrc,'public."marketplace_moderation-history"')>0) then raise exception 'Unresolved reference'; end if;
end
$migration$;
notify pgrst,'reload schema';
