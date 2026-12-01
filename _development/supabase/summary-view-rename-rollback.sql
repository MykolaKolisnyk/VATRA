-- Emergency rollback only; coordinate with any clients using canonical names.
-- Do not run if new endpoints have been released without a compatible fallback.
begin;
set local lock_timeout='3s';
set local statement_timeout='45s';
do $rollback$
declare r record; old_oid oid; new_oid oid;
begin
 for r in select * from (values ('photo_album_summaries','photo_album-summaries'),('post_poll_voters','post_poll-voters')) as m(old_name,new_name)
 loop
  old_oid:=to_regclass(format('public.%I',r.old_name));
  new_oid:=to_regclass(format('public.%I',r.new_name));
  if old_oid is null or new_oid is null or not exists(select 1 from pg_class c where c.oid=old_oid and c.relkind='v' and c.reloptions=array['security_invoker=true']::text[] and obj_description(c.oid,'pg_class')='Temporary compatibility alias for '||r.new_name||'; security invoker, retire after client migration.') or not exists(select 1 from pg_rewrite w join pg_depend d on d.classid='pg_rewrite'::regclass and d.objid=w.oid where w.ev_class=old_oid and d.refclassid='pg_class'::regclass and d.refobjid=new_oid) then raise exception 'Compatibility view changed'; end if;
  execute format('drop view public.%I restrict',r.old_name);
  execute format('alter view public.%I rename to %I',r.new_name,r.old_name);
  if to_regclass(format('public.%I',r.old_name))::oid is distinct from new_oid then raise exception 'Original view identity changed'; end if;
 end loop;
end
$rollback$;
notify pgrst,'reload schema';
commit;
