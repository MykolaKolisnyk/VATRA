-- STAGED: preserve public RPC signatures and secret names; no data deletion.
begin;
set local lock_timeout='3s';
set local statement_timeout='45s';
set local search_path=pg_catalog;
do $migration$
declare
 old_names text[]:=array['vatra_id_counter','vatra_post_media_cleanup_queue','vatra_market_moderation_history_id_seq'];
 new_names text[]:=array['id_counter','post_media_cleanup_queue','marketplace_moderation_history_id_seq'];
 namespaces text[]:=array['private','private','public'];
 pattern text:='vatra_(id_counter|post_media_cleanup_queue|market_moderation_history_id_seq)';
 r record; i int; definition text; original_oid oid; command_text text;
begin
 for i in 1..3 loop
  if to_regclass(format('%I.%I',namespaces[i],old_names[i])) is null
     or to_regclass(format('%I.%I',namespaces[i],new_names[i])) is not null then
   raise exception 'Missing source or name collision: %',old_names[i];
  end if;
 end loop;
 if exists(select 1 from pg_db_role_setting where array_to_string(setconfig,',') ~ pattern)
    or exists(select 1 from pg_proc where array_to_string(proconfig,',') ~ pattern) then
  raise exception 'Unexpected configuration reference';
 end if;
 if exists(select 1 from pg_proc p join pg_language l on l.oid=p.prolang where p.prosrc ~ pattern
   and (p.prokind<>'f' or l.lanname not in ('sql','plpgsql') or pg_get_userbyid(p.proowner)<>current_user)) then
  raise exception 'Unexpected dependent routine';
 end if;
 for i in 1..3 loop
  original_oid:=to_regclass(format('%I.%I',namespaces[i],old_names[i]));
  execute format('alter %s %I.%I rename to %I',case when i=3 then 'sequence' else 'table' end,namespaces[i],old_names[i],new_names[i]);
  if to_regclass(format('%I.%I',namespaces[i],new_names[i]))::oid is distinct from original_oid then
   raise exception 'Relation identity changed';
  end if;
 end loop;
 for r in select p.oid,p.proacl,p.proowner,p.prosecdef from pg_proc p where p.prosrc ~ pattern loop
  definition:=pg_get_functiondef(r.oid);
  for i in 1..3 loop
   definition:=replace(definition,namespaces[i]||'.'||old_names[i],namespaces[i]||'.'||new_names[i]);
  end loop;
  execute definition;
  if not exists(select 1 from pg_proc p where p.oid=r.oid and p.proacl is not distinct from r.proacl and p.proowner=r.proowner and p.prosecdef=r.prosecdef) then
   raise exception 'Routine security attributes changed';
  end if;
 end loop;
 for r in select jobid,command from cron.job where command ~ pattern loop
  command_text:=r.command;
  for i in 1..3 loop
   command_text:=replace(command_text,namespaces[i]||'.'||old_names[i],namespaces[i]||'.'||new_names[i]);
  end loop;
  perform cron.alter_job(r.jobid,command=>command_text);
 end loop;
 if exists(select 1 from pg_proc where prosrc ~ pattern)
    or exists(select 1 from cron.job where command ~ pattern) then
  raise exception 'Unresolved legacy relation reference';
 end if;
end
$migration$;
notify pgrst,'reload schema';
commit;
