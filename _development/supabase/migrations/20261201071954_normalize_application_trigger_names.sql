-- Rename application triggers while preserving execution order, enablement and function bindings.
set local lock_timeout='3s';
set local statement_timeout='45s';
create temporary table trigger_name_plan on commit drop as
with t as (
 select t.oid,t.tgname,t.tgrelid,t.tgtype,t.tgfoid,t.tgisinternal,n.nspname,c.relname,to_jsonb(t)-'tgname' metadata,
 replace(replace(regexp_replace(t.tgname,'^vatra_',''),'vatra_id','member_id'),'vatra_','') clean
 from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
 where n.nspname in ('public','private','admin_private') or n.nspname like 'vatra\_%' escape '\'
)
select *,case when tgisinternal then tgname::text when tgname='vatra_notify_friend_declined' then 'notify_friend-request-declined'
 else split_part(clean,'_',1)||case when strpos(clean,'_')>0 then '_'||replace(substr(clean,strpos(clean,'_')+1),'_','-') else '' end end target
from t;
do $migration$
declare r record; renamed integer:=0;
begin
 if (select count(*) from trigger_name_plan where tgname<>target)<>29
 or exists(select 1 from trigger_name_plan a join trigger_name_plan b on a.oid<>b.oid and a.tgrelid=b.tgrelid where a.target=b.target)
 or exists(select 1 from trigger_name_plan a join trigger_name_plan b on a.oid<>b.oid and a.tgrelid=b.tgrelid and (a.tgtype&3)=(b.tgtype&3) and (a.tgtype&60&b.tgtype)<>0 where (a.tgname::text collate "C"<b.tgname::text collate "C")<>(a.target collate "C"<b.target collate "C"))
 then raise exception 'Trigger inventory, collision or firing order changed'; end if;
 for r in select * from trigger_name_plan where tgname<>target order by nspname,relname,tgname loop
  if r.tgisinternal or octet_length(r.target)>63 or strpos(r.target,'vatra_')>0
   or exists(select 1 from pg_trigger t where t.tgrelid=r.tgrelid and t.tgname=r.target)
   or exists(select 1 from pg_depend d where d.classid='pg_trigger'::regclass and d.objid=r.oid and d.deptype='e')
   or exists(select 1 from pg_proc p where strpos(p.prosrc,r.tgname)>0 or (p.oid=r.tgfoid and p.prosrc ~* '\mTG_NAME\M'))
   or exists(select 1 from cron.job j where strpos(j.command,r.tgname)>0)
  then raise exception 'Unsafe trigger rename: %',r.tgname; end if;
  execute format('alter trigger %I on %I.%I rename to %I',r.tgname,r.nspname,r.relname,r.target);
  if not exists(select 1 from pg_trigger t where t.oid=r.oid and t.tgname=r.target and to_jsonb(t)-'tgname'=r.metadata)
  then raise exception 'Trigger definition changed: %',r.target; end if;
  renamed:=renamed+1;
 end loop;
 if renamed<>29 then raise exception 'Unexpected trigger count: %',renamed; end if;
end
$migration$;
