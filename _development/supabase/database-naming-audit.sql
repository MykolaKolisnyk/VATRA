-- Read-only inventory. Run in SQL Editor; never renames or drops objects.
with objects as (
 select 'schema' as kind,nspname as schema,'' as parent,nspname as name from pg_namespace
 union all select case c.relkind when 'r' then 'table' when 'p' then 'table' when 'v' then 'view' when 'm' then 'materialized view' when 'i' then 'index' when 'I' then 'index' when 'S' then 'sequence' else 'other relation' end,n.nspname,'',c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
 union all select 'function',n.nspname,pg_get_function_identity_arguments(p.oid),p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 union all select 'column',n.nspname,c.relname,a.attname from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace where a.attnum>0 and not a.attisdropped and c.relkind in ('r','p','v','m')
 union all select 'trigger',n.nspname,c.relname,t.tgname from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal
 union all select 'policy',n.nspname,c.relname,p.polname from pg_policy p join pg_class c on c.oid=p.polrelid join pg_namespace n on n.oid=c.relnamespace
 union all select 'constraint',n.nspname,coalesce(r.relname,''),c.conname from pg_constraint c join pg_namespace n on n.oid=c.connamespace left join pg_class r on r.oid=c.conrelid
 union all select 'type',n.nspname,'',t.typname from pg_type t join pg_namespace n on n.oid=t.typnamespace where t.typtype in ('e','d')
 union all select 'cron job','cron','',jobname from cron.job
 union all select 'bucket','storage','',id from storage.buckets
)
select kind,schema,parent,name from objects
where position('vatra_' in lower(name))>0 and schema not like 'pg_%'
order by kind,schema,parent,name;

-- Schema rename preflight: text references do not automatically follow a rename.
select n.nspname as current_schema,substring(n.nspname from 7) as candidate,
 exists(select 1 from pg_namespace q where q.nspname=substring(n.nspname from 7)) as collision,
 (select count(*) from pg_proc p where p.prosrc like '%'||n.nspname||'%' or array_to_string(p.proconfig,',') like '%'||n.nspname||'%') as routine_references,
 (select count(*) from cron.job j where j.command like '%'||n.nspname||'%') as scheduled_references
from pg_namespace n where n.nspname ~ '^vatra_' order by n.nspname;
