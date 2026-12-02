-- Read-only foreign-key naming preflight; no DDL is executed by this file.
-- 2026-12-01: production inventory returned 74 candidates and zero catalog blockers.
-- A catalog pass is NOT clearance to rename: PostgREST !constraint hints and
-- deployed client/error-handling dependencies must be audited in VATRA,
-- VATRA-ADMIN and VATRA-BETA (including cached clients) before execution.
-- Keep existing FK names in production until that deployment is coordinated.
with fk as (
  select k.oid,k.conname,k.conrelid,k.conparentid,k.coninhcount,k.conislocal,
         n.nspname,c.relname,c.relkind,k.convalidated,
         pg_get_constraintdef(k.oid) as definition,
         replace(regexp_replace(k.conname,'^vatra_',''),'vatra_id','member_id') as clean
  from pg_constraint k
  join pg_namespace n on n.oid=k.connamespace
  join pg_class c on c.oid=k.conrelid
  where k.contype='f'
    and (n.nspname in ('public','private','admin_private') or n.nspname like 'vatra\_%' escape '\')
), mapped as (
  select *,split_part(clean,'_',1)||
    case when strpos(clean,'_')>0 then '_'||replace(substr(clean,strpos(clean,'_')+1),'_','-') else '' end as target
  from fk
), checked as (
  select *,
    count(*) over(partition by conrelid,target) as same_target,
    exists(select 1 from pg_constraint k where k.conrelid=m.conrelid and k.conname=m.target and k.oid<>m.oid) as collision,
    exists(select 1 from pg_proc p where strpos(p.prosrc,m.conname)>0) as function_reference,
    exists(select 1 from cron.job j where strpos(j.command,m.conname)>0) as cron_reference,
    exists(select 1 from pg_depend d where d.classid='pg_constraint'::regclass and d.objid=m.oid and d.deptype='e') as extension_owned
  from mapped m
), assessed as (
  select *, (same_target>1 or collision or octet_length(target)>63 or strpos(target,'vatra_')>0
    or function_reference or cron_reference or extension_owned or relkind<>'r' or conparentid<>0
    or coninhcount<>0 or not conislocal) as database_blocker
  from checked
)
select nspname as schema_name,relname as table_name,oid as constraint_oid,
       conname as old_name,target as proposed_name,definition,convalidated,
       database_blocker,collision,same_target,function_reference,cron_reference,extension_owned,
       case when not database_blocker and target<>conname then
         format('alter table %I.%I rename constraint %I to %I;',nspname,relname,conname,target)
       end as proposed_ddl,
       case when not database_blocker and target<>conname then
         format('alter table %I.%I rename constraint %I to %I;',nspname,relname,target,conname)
       end as proposed_rollback
from assessed
order by nspname,relname,conname;

-- Cron diagnosis: retain failures and inspect the rolling window. Do not change
-- schedule or workers solely because historical jobs reported startup timeouts.
select j.jobid,j.jobname,j.schedule,j.active,
       (select max(d.start_time) from cron.job_run_details d where d.jobid=j.jobid and d.status='succeeded') as last_success,
       (select count(*) from cron.job_run_details d where d.jobid=j.jobid and d.status='failed' and d.start_time>now()-interval '24 hours') as failures_24h
from cron.job j order by j.jobid;
