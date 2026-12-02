-- Guarded reverse migration for internal notice metadata.
set local lock_timeout='3s';
set local statement_timeout='45s';
set local search_path=pg_catalog;
do $rollback$
declare r record; t oid; f oid; src text; restored text; definition text; bm jsonb; am jsonb; a smallint; cm jsonb; cn jsonb;
begin
 t:=to_regclass('admin_private.account_restrictions');
 f:=to_regprocedure('restriction_private.read_notice(text,text)');
 lock table admin_private.account_restrictions in access exclusive mode;
 select to_jsonb(p)-'prosrc',p.prosrc into strict bm,src from pg_proc p where oid=f and proowner=current_user::regrole and prosecdef;
 restored:=replace(replace(src,'"notice_used-sent-at"','notice_used_sent_at'),'"notice_window-at"','notice_window_at');
 if md5(restored)<>'896538dd5559b7ebe3a9c4eef059ec88' then raise exception 'Notice function changed'; end if;
 definition:=replace(replace(pg_get_functiondef(f),'"notice_used-sent-at"','notice_used_sent_at'),'"notice_window-at"','notice_window_at');
 for r in select * from (values ('notice_used-sent-at','notice_used_sent_at'),('notice_window-at','notice_window_at')) m(current_name,old_name)
 loop
  select attnum,to_jsonb(x)-'attname' into strict a,cm from pg_attribute x where attrelid=t and attname=r.current_name and not attisdropped and atttypid='timestamptz'::regtype;
  if exists(select 1 from pg_attribute where attrelid=t and attname=r.old_name and not attisdropped) or exists(select 1 from pg_depend where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=a) or exists(select 1 from pg_proc where oid<>f and strpos(prosrc,r.current_name)>0) then raise exception 'Unexpected column dependency'; end if;
  execute format('alter table admin_private.account_restrictions rename column %I to %I',r.current_name,r.old_name);
  select to_jsonb(x)-'attname' into strict cn from pg_attribute x where attrelid=t and attnum=a and attname=r.old_name;
  if cm is distinct from cn then raise exception 'Column metadata changed'; end if;
 end loop;
 execute definition;
 select to_jsonb(p)-'prosrc',p.prosrc into strict am,src from pg_proc p where oid=f;
 if bm is distinct from am or restored is distinct from src then raise exception 'Routine metadata changed'; end if;
end
$rollback$;
notify pgrst,'reload schema';
