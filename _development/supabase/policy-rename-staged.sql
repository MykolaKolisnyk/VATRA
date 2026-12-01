-- Rename VATRA-owned RLS policies only, including explicitly prefixed custom Storage policies.
-- Keep all roles, USING/WITH CHECK expressions, RLS flags and policy OIDs unchanged.
set local lock_timeout='3s';
set local statement_timeout='45s';
do $migration$
declare r record; clean text; target text; renamed integer:=0; storage_count integer:=0;
begin
 for r in
  select p.oid,p.polname,p.polrelid,n.nspname,c.relname,c.relrowsecurity,c.relforcerowsecurity,to_jsonb(p)-'polname' metadata
  from pg_policy p join pg_class c on c.oid=p.polrelid join pg_namespace n on n.oid=c.relnamespace
  where (n.nspname in ('public','private','admin_private') or n.nspname like 'vatra\_%' escape '\'
  or (n.nspname='storage' and p.polname like 'vatra\_%' escape '\'))
  and (strpos(p.polname,'vatra_')>0 or length(p.polname)-length(replace(p.polname,'_',''))>1)
  order by n.nspname,c.relname,p.polname
 loop
  clean:=replace(regexp_replace(r.polname,'^vatra_',''),'vatra_id','member_id');
  target:=split_part(clean,'_',1)||case when strpos(clean,'_')>0 then '_'||replace(substr(clean,strpos(clean,'_')+1),'_','-') else '' end;
  if target=r.polname or strpos(target,'vatra_')>0 or octet_length(target)>63
   or exists(select 1 from pg_depend d where d.classid='pg_policy'::regclass and d.objid=r.oid and d.deptype='e')
   or exists(select 1 from pg_policy p where p.polrelid=r.polrelid and p.polname=target)
   or exists(select 1 from pg_proc p where strpos(p.prosrc,r.polname)>0)
   or exists(select 1 from cron.job j where strpos(j.command,r.polname)>0)
  then raise exception 'Unsafe policy rename: %.%.%',r.nspname,r.relname,r.polname; end if;
  execute format('alter policy %I on %I.%I rename to %I',r.polname,r.nspname,r.relname,target);
  if not exists(select 1 from pg_policy p where p.oid=r.oid and p.polname=target and to_jsonb(p)-'polname'=r.metadata)
   or not exists(select 1 from pg_class c where c.oid=r.polrelid and c.relrowsecurity=r.relrowsecurity and c.relforcerowsecurity=r.relforcerowsecurity)
  then raise exception 'RLS metadata changed: %',target; end if;
  renamed:=renamed+1;
  if r.nspname='storage' then storage_count:=storage_count+1; end if;
 end loop;
 if renamed<>184 or storage_count<>14 then raise exception 'Unexpected policy inventory: %, storage %',renamed,storage_count; end if;
end
$migration$;
