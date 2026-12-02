-- Normalize counter and sequence names. No Cron changes.
-- The media cleanup queue is intentionally excluded: the earlier transaction
-- was rejected by the database's Cron table permission check.
set local lock_timeout='3s';
set local statement_timeout='45s';
set local search_path=pg_catalog;
do $migration$
declare r record; obj oid; f oid; before_meta jsonb; after_meta jsonb; before_dep jsonb; after_dep jsonb; src text; updated text; old_ref text:='private.vatra_id_counter'; new_ref text:='private.id_counter'; renamed int:=0;
begin
 for r in select * from (values
   ('private','vatra_id_counter','id_counter','r'),
   ('public','vatra_market_moderation_history_id_seq','marketplace_moderation-history-id-seq','S')
 ) as m(schema_name,old_name,new_name,kind)
 loop
  obj:=to_regclass(format('%I.%I',r.schema_name,r.old_name));
  if obj is null or to_regclass(format('%I.%I',r.schema_name,r.new_name)) is not null then raise exception 'Missing object or collision: %',r.old_name; end if;
  if r.kind='r' then execute format('lock table %I.%I in access exclusive mode',r.schema_name,r.old_name); end if;
  select to_jsonb(c)-'relname' into strict before_meta from pg_class c where c.oid=obj and c.relkind::text=r.kind and c.relowner='postgres'::regrole;
  if exists(select 1 from pg_depend d where d.classid='pg_class'::regclass and d.objid=obj and d.deptype='e')
    or exists(select 1 from pg_publication_rel d where d.prrelid=obj) then raise exception 'Unexpected extension or publication dependency'; end if;
  select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into before_dep from pg_depend d where (d.classid='pg_class'::regclass and d.objid=obj) or (d.refclassid='pg_class'::regclass and d.refobjid=obj);
  execute format('alter %s %I.%I rename to %I',case when r.kind='S' then 'sequence' else 'table' end,r.schema_name,r.old_name,r.new_name);
  select to_jsonb(c)-'relname' into strict after_meta from pg_class c where c.oid=obj and c.relname=r.new_name;
  select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into after_dep from pg_depend d where (d.classid='pg_class'::regclass and d.objid=obj) or (d.refclassid='pg_class'::regclass and d.refobjid=obj);
  if before_meta is distinct from after_meta or before_dep is distinct from after_dep then raise exception 'Relation metadata changed: %',r.old_name; end if;
  renamed:=renamed+1;
 end loop;
 f:=to_regprocedure('private."assign_member-id"()');
 select p.prosrc,to_jsonb(p)-'prosrc' into strict src,before_meta from pg_proc p where p.oid=f and p.proowner='postgres'::regrole;
 if md5(src)<>'8fe412190394b9a69464223fc52e95e5' or (length(src)-length(replace(src,old_ref,'')))/length(old_ref)<>1 then raise exception 'Assignment body changed'; end if;
 updated:=replace(src,old_ref,new_ref);
 execute replace(pg_get_functiondef(f),old_ref,new_ref);
 select p.prosrc,to_jsonb(p)-'prosrc' into strict src,after_meta from pg_proc p where p.oid=f;
 if updated is distinct from src or before_meta is distinct from after_meta then raise exception 'Unexpected assignment function change'; end if;
 if renamed<>2 then raise exception 'Unexpected rename count'; end if;
 if exists(select 1 from pg_proc where prosrc ~ 'vatra_(id_counter|market_moderation_history_id_seq)') or exists(select 1 from cron.job where command ~ 'vatra_(id_counter|market_moderation_history_id_seq)') or exists(select 1 from pg_db_role_setting where array_to_string(setconfig,',') ~ 'vatra_(id_counter|market_moderation_history_id_seq)') or exists(select 1 from pg_proc where array_to_string(proconfig,',') ~ 'vatra_(id_counter|market_moderation_history_id_seq)') then raise exception 'Unresolved legacy relation reference'; end if;
end
$migration$;
notify pgrst,'reload schema';
