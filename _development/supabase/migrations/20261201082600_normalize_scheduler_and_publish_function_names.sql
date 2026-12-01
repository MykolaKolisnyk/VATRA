-- Normalize scheduler schema and scheduled publication function.
-- Use the owner's documented cron.alter_job API; no direct writes to cron.job.
-- Preserve job ID, schedule, active state, owner and all other attributes.
set local lock_timeout='3s';
set local statement_timeout='45s';
set local search_path=pg_catalog;
do $migration$
declare n oid; f oid; before_schema jsonb; after_schema jsonb; before_fn jsonb; after_fn jsonb; before_dep jsonb; after_dep jsonb; j bigint; old_command text; new_command text; checked_command text; before_job jsonb; after_job jsonb;
begin
 select oid,to_jsonb(s)-'nspname' into strict n,before_schema from pg_namespace s where nspname='vatra_scheduler' and nspowner='postgres'::regrole;
 if exists(select 1 from pg_namespace where nspname='scheduler') or exists(select 1 from pg_depend where classid='pg_namespace'::regclass and objid=n and deptype='e') then raise exception 'Schema collision or extension membership'; end if;
 f:=to_regprocedure('vatra_scheduler."publish_due_posts"()');
 select to_jsonb(p)-'proname' into strict before_fn from pg_proc p where p.oid=f and p.proowner='postgres'::regrole and p.prokind='f';
 if exists(select 1 from pg_proc where pronamespace=n and proname='publish_due-posts') or exists(select 1 from pg_proc where strpos(prosrc,'vatra_scheduler.')>0 or strpos(prosrc,'publish_due_posts')>0 or strpos(array_to_string(proconfig,','),'vatra_scheduler')>0) or exists(select 1 from pg_db_role_setting where strpos(array_to_string(setconfig,','),'vatra_scheduler')>0) then raise exception 'Unexpected function dependency'; end if;
 select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into before_dep from pg_depend d where (d.classid='pg_namespace'::regclass and d.objid=n) or (d.refclassid='pg_namespace'::regclass and d.refobjid=n) or (d.classid='pg_proc'::regclass and d.objid=f) or (d.refclassid='pg_proc'::regclass and d.refobjid=f);
 select jobid,command,to_jsonb(c)-'command' into strict j,old_command,before_job from cron.job c where jobname='vatra-publish-scheduled-feed' and username=current_user and active and schedule='* * * * *';
 if not has_function_privilege(current_user,'cron.alter_job(bigint,text,text,text,text,boolean)','execute') or md5(old_command)<>'01f162024c0d4b2b37ed23edf478d23b' or (length(old_command)-length(replace(old_command,'vatra_scheduler.publish_due_posts','')))/length('vatra_scheduler.publish_due_posts')<>1 then raise exception 'Cron job or permission changed'; end if;
 if exists(select 1 from cron.job where jobid<>j and strpos(command,'vatra_scheduler.')>0) then raise exception 'Unexpected additional job dependency'; end if;
 new_command:=replace(old_command,'vatra_scheduler.publish_due_posts','scheduler."publish_due-posts"');
 execute format('alter schema %I rename to %I','vatra_scheduler','scheduler');
 execute format('alter function %I.%I() rename to %I','scheduler','publish_due_posts','publish_due-posts');
 perform cron.alter_job(j,command=>new_command);
 select to_jsonb(s)-'nspname' into strict after_schema from pg_namespace s where oid=n and nspname='scheduler';
 select to_jsonb(p)-'proname' into strict after_fn from pg_proc p where oid=f and proname='publish_due-posts';
 select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into after_dep from pg_depend d where (d.classid='pg_namespace'::regclass and d.objid=n) or (d.refclassid='pg_namespace'::regclass and d.refobjid=n) or (d.classid='pg_proc'::regclass and d.objid=f) or (d.refclassid='pg_proc'::regclass and d.refobjid=f);
 select command,to_jsonb(c)-'command' into strict checked_command,after_job from cron.job c where jobid=j;
 if before_schema is distinct from after_schema or before_fn is distinct from after_fn or before_dep is distinct from after_dep or before_job is distinct from after_job or checked_command is distinct from new_command then raise exception 'Unexpected metadata change'; end if;
end
$migration$;
notify pgrst,'reload schema';
