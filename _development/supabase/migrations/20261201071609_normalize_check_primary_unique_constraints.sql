-- Rename CHECK, PRIMARY KEY and UNIQUE constraints, and their backing indexes.
-- Foreign keys are deliberately deferred until all PostgREST relationship hints are audited.
set local lock_timeout='3s';
set local statement_timeout='45s';
do $migration$
declare r record; clean text; target text; renamed integer:=0; backed integer:=0;
begin
 for r in
  select k.oid,k.conname,k.conrelid,k.conindid,k.contype,k.conparentid,k.coninhcount,k.conislocal,
   n.nspname,c.relname,c.relkind,to_jsonb(k)-'conname' as metadata,
   case when k.contype in ('p','u','x') then (select to_jsonb(i) from pg_index i where i.indexrelid=k.conindid) end as index_metadata
  from pg_constraint k join pg_namespace n on n.oid=k.connamespace join pg_class c on c.oid=k.conrelid
  where (n.nspname in ('public','private','admin_private') or n.nspname like 'vatra\_%' escape '\')
  and k.contype in ('c','p','u')
  and (strpos(k.conname,'vatra_')>0 or length(k.conname)-length(replace(k.conname,'_',''))>1)
  order by n.nspname,c.relname,k.conname
 loop
  clean:=replace(regexp_replace(r.conname,'^vatra_',''),'vatra_id','member_id');
  target:=split_part(clean,'_',1)||case when strpos(clean,'_')>0 then '_'||replace(substr(clean,strpos(clean,'_')+1),'_','-') else '' end;
  if target=r.conname or strpos(target,'vatra_')>0 or octet_length(target)>63 or r.relkind<>'r'
   or r.conparentid<>0 or r.coninhcount<>0 or not r.conislocal
   or exists(select 1 from pg_depend d where d.classid='pg_constraint'::regclass and d.objid=r.oid and d.deptype='e')
   or exists(select 1 from pg_constraint k where k.conrelid=r.conrelid and k.conname=target and k.oid<>r.oid)
   or (r.contype in ('p','u') and (r.index_metadata is null or to_regclass(format('%I.%I',r.nspname,target)) is not null))
   or exists(select 1 from pg_proc p where strpos(p.prosrc,r.conname)>0)
   or exists(select 1 from cron.job j where strpos(j.command,r.conname)>0)
  then raise exception 'Unsafe constraint rename: %.%.% -> %',r.nspname,r.relname,r.conname,target; end if;
  execute format('alter table %I.%I rename constraint %I to %I',r.nspname,r.relname,r.conname,target);
  if not exists(select 1 from pg_constraint k where k.oid=r.oid and k.conname=target and to_jsonb(k)-'conname'=r.metadata)
  then raise exception 'Constraint identity or definition changed: %',target; end if;
  if r.contype in ('p','u') then
   if to_regclass(format('%I.%I',r.nspname,target))::oid is distinct from r.conindid
     or not exists(select 1 from pg_index i where i.indexrelid=r.conindid and to_jsonb(i)=r.index_metadata)
   then raise exception 'Backing index identity or attributes changed: %',target; end if;
   backed:=backed+1;
  end if;
  renamed:=renamed+1;
 end loop;
 if renamed<>176 or backed<>60 then raise exception 'Inventory changed: expected 176 constraints and 60 indexes, got % and %',renamed,backed; end if;
end
$migration$;
notify pgrst,'reload schema';
