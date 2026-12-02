-- Normalize three remaining prefixed relations; preserve rows, identity, privileges and sequence state.
-- Explicitly reviewed four dependent bodies and one cron command. No secret values stored.
set local lock_timeout='3s';
set local statement_timeout='45s';
set local search_path=pg_catalog;
do $migration$
declare r record; obj oid; f oid; before_meta jsonb; after_meta jsonb; before_dep jsonb; after_dep jsonb; src text; updated text; command_before text; job_before jsonb; job_after jsonb; renamed int:=0; rewritten int:=0;
begin
 for r in select * from (values
    ('private', 'vatra_id_counter', 'id_counter', 'r'),
    ('private', 'vatra_post_media_cleanup_queue', 'post_media-cleanup-queue', 'r'),
    ('public', 'vatra_market_moderation_history_id_seq', 'marketplace_moderation-history-id-seq', 'S')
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
 for r in select * from (values
    ('private."assign_member-id"()', '8fe412190394b9a69464223fc52e95e5', 'private.vatra_id_counter', 'private.id_counter', 1),
    ('public."claim_post-media-cleanup"(text)', '5eab84e13ce0c138ac25067486a1eace', 'private.vatra_post_media_cleanup_queue', 'private."post_media-cleanup-queue"', 2),
    ('public."finish_post-media-cleanup"(uuid,boolean)', 'c714acd1c77bf36a7ca2c723a77fb67a', 'private.vatra_post_media_cleanup_queue', 'private."post_media-cleanup-queue"', 2),
    ('private."queue_post-media"(bigint,text,text,text)', 'c1138989ce20dfd9b82e755c99daf92e', 'private.vatra_post_media_cleanup_queue', 'private."post_media-cleanup-queue"', 1)
 ) as m(signature,original_hash,old_ref,new_ref,expected_refs)
 loop
  f:=to_regprocedure(r.signature);
  select p.prosrc,to_jsonb(p)-'prosrc' into strict src,before_meta from pg_proc p where p.oid=f and p.proowner='postgres'::regrole;
  if md5(src)<>r.original_hash or (length(src)-length(replace(src,r.old_ref,'')))/length(r.old_ref)<>r.expected_refs then raise exception 'Function body changed: %',r.signature; end if;
  updated:=replace(src,r.old_ref,r.new_ref);
  execute replace(pg_get_functiondef(f),r.old_ref,r.new_ref);
  select p.prosrc,to_jsonb(p)-'prosrc' into strict src,after_meta from pg_proc p where p.oid=f;
  if updated is distinct from src or before_meta is distinct from after_meta then raise exception 'Unexpected routine metadata change'; end if;
  rewritten:=rewritten+1;
 end loop;
 select j.command,to_jsonb(j)-'command' into strict command_before,job_before from cron.job j where j.jobname='vatra-post-media-cleanup' for update;
 if md5(command_before)<>'7e40d173444aee8da8c1e4b49260b06e' or (length(command_before)-length(replace(command_before,'private.vatra_post_media_cleanup_queue','')))/length('private.vatra_post_media_cleanup_queue')<>1 then raise exception 'Cron command changed; review required'; end if;
 updated:=replace(command_before,'private.vatra_post_media_cleanup_queue','private."post_media-cleanup-queue"');
 perform cron.alter_job((job_before->>'jobid')::bigint,command=>updated);
 select j.command,to_jsonb(j)-'command' into strict src,job_after from cron.job j where j.jobname='vatra-post-media-cleanup';
 if src is distinct from updated or job_before is distinct from job_after then raise exception 'Unexpected cron metadata change'; end if;
 if renamed<>3 or rewritten<>4 then raise exception 'Unexpected rename counts'; end if;
 if exists(select 1 from pg_proc where prosrc ~ 'vatra_(id_counter|post_media_cleanup_queue|market_moderation_history_id_seq)') or exists(select 1 from cron.job where command ~ 'vatra_(id_counter|post_media_cleanup_queue|market_moderation_history_id_seq)') or exists(select 1 from pg_db_role_setting where array_to_string(setconfig,',') ~ 'vatra_(id_counter|post_media_cleanup_queue|market_moderation_history_id_seq)') or exists(select 1 from pg_proc where array_to_string(proconfig,',') ~ 'vatra_(id_counter|post_media_cleanup_queue|market_moderation_history_id_seq)') then raise exception 'Unresolved legacy relation reference'; end if;
end
$migration$;
notify pgrst,'reload schema';
