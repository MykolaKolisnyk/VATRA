-- Rename independent VATRA indexes only; no table, column, RPC or policy changes.
-- The original OIDs and pg_index attributes must remain unchanged.
set local lock_timeout='3s';
set local statement_timeout='45s';
do $migration$
declare
 r record; clean text; target text; planned integer:=0; renamed integer:=0;
begin
 for r in
  select c.oid,c.relname,n.nspname,c.relkind,to_jsonb(i) as metadata
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid=c.relnamespace
  join pg_catalog.pg_index i on i.indexrelid=c.oid
  where (n.nspname in ('public','private','admin_private') or n.nspname like 'vatra\_%' escape '\')
  and (strpos(c.relname,'vatra_')>0 or length(c.relname)-length(replace(c.relname,'_',''))>1)
  and not exists(select 1 from pg_catalog.pg_constraint k where k.conindid=c.oid and k.contype in ('p','u','x'))
  order by n.nspname,c.relname
 loop
  planned:=planned+1;
  clean:=replace(regexp_replace(r.relname,'^vatra_',''),'vatra_id','member_id');
  target:=split_part(clean,'_',1)||case when strpos(clean,'_')>0 then '_'||replace(substr(clean,strpos(clean,'_')+1),'_','-') else '' end;
  if target=r.relname or strpos(target,'vatra_')>0 or octet_length(target)>63 or r.relkind<>'i'
   or (r.metadata->>'indisvalid')::boolean is distinct from true
   or (r.metadata->>'indisready')::boolean is distinct from true
   or exists(select 1 from pg_catalog.pg_depend d where d.classid='pg_class'::regclass and d.objid=r.oid and d.deptype='e')
   or to_regclass(format('%I.%I',r.nspname,target)) is not null
   or exists(select 1 from pg_catalog.pg_proc p where strpos(p.prosrc,r.relname)>0)
   or exists(select 1 from cron.job j where strpos(j.command,r.relname)>0)
  then raise exception 'Unsafe index rename: %.% -> %',r.nspname,r.relname,target; end if;
  execute format('alter index %I.%I rename to %I',r.nspname,r.relname,target);
  if to_regclass(format('%I.%I',r.nspname,target))::oid is distinct from r.oid
   or not exists(select 1 from pg_catalog.pg_index i where i.indexrelid=r.oid and to_jsonb(i)=r.metadata)
  then raise exception 'Index identity or attributes changed: %',target; end if;
  renamed:=renamed+1;
 end loop;
 if planned<>81 or renamed<>81 then raise exception 'Index inventory changed: expected 81, found %, renamed %',planned,renamed; end if;
end
$migration$;
