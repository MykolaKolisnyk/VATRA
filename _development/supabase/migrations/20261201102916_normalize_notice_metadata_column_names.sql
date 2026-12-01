-- Tested at e52216e97b42c98e372472e8d19c312e06abd779; apply once.
-- Preserve all existing authorization, replay and rate-limit predicates.
set local lock_timeout='3s';
set local statement_timeout='45s';
set local search_path=pg_catalog;
do $migration$
declare r record; t oid; f oid; a smallint; bm jsonb; am jsonb; fm jsonb; fn jsonb; src text; target text; definition text; cron_ref boolean;
begin
 t:=to_regclass('admin_private.account_restrictions');
 f:=to_regprocedure('restriction_private.read_notice(text,text)');
 if t is null or f is null then raise exception 'Unexpected inventory'; end if;
 lock table admin_private.account_restrictions in access exclusive mode;
 if not exists(select 1 from pg_class where oid=t and relkind='r' and relrowsecurity and relowner=current_user::regrole)
 or has_table_privilege('anon',t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
 or has_table_privilege('authenticated',t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
 or exists(select 1 from pg_publication_rel where prrelid=t)
 or exists(select 1 from pg_trigger where tgrelid=t and not tgisinternal)
 then raise exception 'Unexpected table exposure or triggers'; end if;
 select to_jsonb(p)-'prosrc',p.prosrc into strict fm,src from pg_proc p where oid=f and proowner=current_user::regrole and prosecdef and md5(prosrc)='896538dd5559b7ebe3a9c4eef059ec88';
 if has_function_privilege('anon',f,'EXECUTE') or has_function_privilege('authenticated',f,'EXECUTE') or not has_function_privilege('service_role',f,'EXECUTE') then raise exception 'Notice permissions changed'; end if;
 target:=src; definition:=pg_get_functiondef(f);
 for r in select * from (values
 ('notice_used_sent_at','notice_used-sent-at',2),
 ('notice_window_at','notice_window-at',8)
 ) as m(old_name,new_name,refs)
 loop
  select attnum,to_jsonb(x)-'attname' into strict a,bm from pg_attribute x where attrelid=t and attname=r.old_name and not attisdropped and atttypid='timestamptz'::regtype and attacl is null and not attnotnull and not atthasdef and attgenerated='' and attidentity='';
  if exists(select 1 from pg_attribute where attrelid=t and attname=r.new_name and not attisdropped)
   or exists(select 1 from pg_depend where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=a)
   or exists(select 1 from pg_proc where oid<>f and (strpos(prosrc,r.old_name)>0 or strpos(array_to_string(proconfig,','),r.old_name)>0))
   or exists(select 1 from pg_db_role_setting where strpos(array_to_string(setconfig,','),r.old_name)>0)
   or (length(src)-length(replace(src,r.old_name,'')))/length(r.old_name)<>r.refs
  then raise exception 'Unexpected column dependency: %',r.old_name; end if;
  if to_regclass('cron.job') is not null then
   execute 'select exists(select 1 from cron.job where strpos(command,$1)>0)' into cron_ref using r.old_name;
   if cron_ref then raise exception 'Unexpected Cron dependency'; end if;
  end if;
  execute format('alter table admin_private.account_restrictions rename column %I to %I',r.old_name,r.new_name);
  select to_jsonb(x)-'attname' into strict am from pg_attribute x where attrelid=t and attnum=a and attname=r.new_name;
  if bm is distinct from am then raise exception 'Column metadata changed'; end if;
  target:=replace(target,r.old_name,quote_ident(r.new_name));
  definition:=replace(definition,r.old_name,quote_ident(r.new_name));
 end loop;
 execute definition;
 select to_jsonb(p)-'prosrc',p.prosrc into strict fn,src from pg_proc p where oid=f;
 if fm is distinct from fn or target is distinct from src or exists(select 1 from pg_proc where prosrc ~ '(notice_used_sent_at|notice_window_at)') then raise exception 'Unexpected notice routine change'; end if;
end
$migration$;
notify pgrst,'reload schema';
