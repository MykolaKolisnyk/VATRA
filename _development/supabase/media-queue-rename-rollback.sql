-- Rollback the media-cleanup queue. Preserve existing data, grants and job schedule.
-- Use the documented owner's cron.alter_job API, not direct writes or locks on cron.job.
set local lock_timeout='3s';
set local statement_timeout='45s';
set local search_path=pg_catalog;
do $migration$
declare r record; obj oid; f oid; bm jsonb; am jsonb; bd jsonb; ad jsonb; src text; updated text; j bigint; old_command text; new_command text; checked_command text; bj jsonb; aj jsonb; rewritten int:=0;
begin
 obj:=to_regclass('private."post_media-cleanup-queue"');
 if obj is null or to_regclass('private."vatra_post_media_cleanup_queue"') is not null then raise exception 'Queue missing or target exists'; end if;
 execute format('lock table private.%I in access exclusive mode','post_media-cleanup-queue');
 select to_jsonb(c)-'relname' into strict bm from pg_class c where oid=obj and relkind='r' and relowner='postgres'::regrole;
 if exists(select 1 from pg_depend where classid='pg_class'::regclass and objid=obj and deptype='e') or exists(select 1 from pg_publication_rel where prrelid=obj) or exists(select 1 from pg_db_role_setting where strpos(array_to_string(setconfig,','),'post_media-cleanup-queue')>0) or exists(select 1 from pg_proc where strpos(array_to_string(proconfig,','),'post_media-cleanup-queue')>0) then raise exception 'Unexpected dependency'; end if;
 select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into bd from pg_depend d where (d.classid='pg_class'::regclass and d.objid=obj) or (d.refclassid='pg_class'::regclass and d.refobjid=obj);
 select jobid,command,to_jsonb(c)-'command' into strict j,old_command,bj from cron.job c where jobname='vatra-post-media-cleanup' and username=current_user and active and schedule='*/10 * * * *';
 if not has_function_privilege(current_user,'cron.alter_job(bigint,text,text,text,text,boolean)','execute') or md5(replace(old_command,'private."post_media-cleanup-queue"','private.vatra_post_media_cleanup_queue'))<>'7e40d173444aee8da8c1e4b49260b06e' or (length(old_command)-length(replace(old_command,'private."post_media-cleanup-queue"','')))/length('private."post_media-cleanup-queue"')<>1 then raise exception 'Unexpected Cron command or permission'; end if;
 if exists(select 1 from cron.job where jobid<>j and strpos(command,'private."post_media-cleanup-queue"')>0) then raise exception 'Additional Cron dependency'; end if;
 new_command:=replace(old_command,'private."post_media-cleanup-queue"','private.vatra_post_media_cleanup_queue');
 execute format('alter table private.%I rename to %I','post_media-cleanup-queue','vatra_post_media_cleanup_queue');
 select to_jsonb(c)-'relname' into strict am from pg_class c where oid=obj and relname='vatra_post_media_cleanup_queue';
 select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into ad from pg_depend d where (d.classid='pg_class'::regclass and d.objid=obj) or (d.refclassid='pg_class'::regclass and d.refobjid=obj);
 if bm is distinct from am or bd is distinct from ad then raise exception 'Queue metadata changed'; end if;
 for r in select * from (values
    ('private."queue_post-media"(bigint,text,text,text)','c1138989ce20dfd9b82e755c99daf92e',1),
    ('public."claim_post-media-cleanup"(text)','5eab84e13ce0c138ac25067486a1eace',2),
    ('public."finish_post-media-cleanup"(uuid,boolean)','c714acd1c77bf36a7ca2c723a77fb67a',2)
 ) as m(signature,original_hash,expected_refs)
 loop
  f:=to_regprocedure(r.signature);
  select prosrc,to_jsonb(p)-'prosrc' into strict src,bm from pg_proc p where oid=f and proowner='postgres'::regrole;
  if md5(replace(src,'private."post_media-cleanup-queue"','private.vatra_post_media_cleanup_queue'))<>r.original_hash or (length(src)-length(replace(src,'private."post_media-cleanup-queue"','')))/length('private."post_media-cleanup-queue"')<>r.expected_refs then raise exception 'Function changed: %',r.signature; end if;
  updated:=replace(src,'private."post_media-cleanup-queue"','private.vatra_post_media_cleanup_queue');
  execute replace(pg_get_functiondef(f),'private."post_media-cleanup-queue"','private.vatra_post_media_cleanup_queue');
  select prosrc,to_jsonb(p)-'prosrc' into strict src,am from pg_proc p where oid=f;
  if updated is distinct from src or bm is distinct from am then raise exception 'Routine metadata changed'; end if;
  rewritten:=rewritten+1;
 end loop;
 perform cron.alter_job(j,command=>new_command);
 select command,to_jsonb(c)-'command' into strict checked_command,aj from cron.job c where jobid=j;
 if bj is distinct from aj or checked_command is distinct from new_command or rewritten<>3 then raise exception 'Unexpected job metadata or rewrite count'; end if;
 if exists(select 1 from pg_proc where strpos(prosrc,'private."post_media-cleanup-queue"')>0) or exists(select 1 from cron.job where strpos(command,'private."post_media-cleanup-queue"')>0) then raise exception 'Unresolved qualified reference'; end if;
end
$migration$;
notify pgrst,'reload schema';
