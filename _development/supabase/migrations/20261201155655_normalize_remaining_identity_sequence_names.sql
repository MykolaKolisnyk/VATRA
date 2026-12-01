begin;
set local lock_timeout='3s';
set local statement_timeout='30s';
set local search_path=pg_catalog;
do $migration$
declare r record; obj oid; owner_table oid; a smallint; b jsonb; e jsonb; sb jsonb; se jsonb; db jsonb; de jsonb; vb jsonb; ve jsonb; renamed integer:=0;
begin
 if current_user<>'postgres' then raise exception 'Unexpected migration role'; end if;
 if exists(select 1 from pg_proc p where p.prosrc ~ 'admin_audit_id_seq|communities_club_id_seq' or array_to_string(p.proconfig,',') ~ 'admin_audit_id_seq|communities_club_id_seq')
 or exists(select 1 from cron.job where command ~ 'admin_audit_id_seq|communities_club_id_seq')
 or exists(select 1 from pg_db_role_setting where array_to_string(setconfig,',') ~ 'admin_audit_id_seq|communities_club_id_seq') then raise exception 'Unexpected sequence name reference'; end if;
 lock table admin_private.admin_audit,public.communities in access exclusive mode;
 for r in select * from (values
 ('admin_private','admin_audit_id_seq','admin_audit-id-seq','admin_audit','id'),
 ('public','communities_club_id_seq','communities_club-id-seq','communities','club_id')
 ) v(s,old_name,new_name,t,col) loop
  obj:=to_regclass(format('%I.%I',r.s,r.old_name));
  owner_table:=to_regclass(format('%I.%I',r.s,r.t));
  if obj is null or owner_table is null or to_regclass(format('%I.%I',r.s,r.new_name)) is not null then raise exception 'Unexpected sequence inventory: %',r.old_name; end if;
  select attnum into strict a from pg_attribute where attrelid=owner_table and attname=r.col and attidentity='a' and not attisdropped;
  select to_jsonb(c)-'relname' into strict b from pg_class c where oid=obj and relkind='S' and relowner=current_user::regrole;
  select to_jsonb(s) into strict sb from pg_sequence s where seqrelid=obj;
  select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into db from pg_depend d where (d.classid='pg_class'::regclass and d.objid=obj) or (d.refclassid='pg_class'::regclass and d.refobjid=obj);
  if not exists(select 1 from pg_depend d where d.classid='pg_class'::regclass and d.objid=obj and d.refclassid='pg_class'::regclass and d.refobjid=owner_table and d.refobjsubid=a and d.deptype='i')
  or exists(select 1 from pg_depend d where d.classid='pg_class'::regclass and d.objid=obj and d.deptype='e')
  or exists(select 1 from pg_depend d where d.refclassid='pg_class'::regclass and d.refobjid=obj)
  or to_regclass(pg_get_serial_sequence(format('%I.%I',r.s,r.t),r.col)) is distinct from obj then raise exception 'Unexpected identity dependency: %',r.old_name; end if;
  execute format('select jsonb_build_object(''last_value'',last_value,''is_called'',is_called,''log_cnt'',log_cnt) from %I.%I',r.s,r.old_name) into strict vb;
  execute format('alter sequence %I.%I rename to %I',r.s,r.old_name,r.new_name);
  select to_jsonb(c)-'relname' into strict e from pg_class c where oid=obj and relname=r.new_name;
  select to_jsonb(s) into strict se from pg_sequence s where seqrelid=obj;
  select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into de from pg_depend d where (d.classid='pg_class'::regclass and d.objid=obj) or (d.refclassid='pg_class'::regclass and d.refobjid=obj);
  execute format('select jsonb_build_object(''last_value'',last_value,''is_called'',is_called,''log_cnt'',log_cnt) from %I.%I',r.s,r.new_name) into strict ve;
  if b is distinct from e or sb is distinct from se or db is distinct from de or vb is distinct from ve
  or to_regclass(pg_get_serial_sequence(format('%I.%I',r.s,r.t),r.col)) is distinct from obj then raise exception 'Sequence metadata or value changed: %',r.old_name; end if;
  renamed:=renamed+1;
 end loop;
 if renamed<>2 then raise exception 'Unexpected sequence count'; end if;
end
$migration$;
notify pgrst,'reload schema';
commit;