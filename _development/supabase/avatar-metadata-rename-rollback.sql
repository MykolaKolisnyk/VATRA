-- Emergency rollback: coordinate with clients using canonical names first.
set local lock_timeout='3s';
set local statement_timeout='45s';
set local search_path=pg_catalog;
do $rollback$
declare r record; a oid; b oid;
begin
 for r in select * from (values ('avatar_photo_descriptions','avatar_photo-descriptions'),('avatar_photo_tags','avatar_photo-tags')) as m(old_name,new_name)
 loop
  a:=to_regclass(format('public.%I',r.old_name)); b:=to_regclass(format('public.%I',r.new_name));
  if a is null or b is null or not exists(select 1 from pg_class where oid=a and relkind='v' and reloptions=array['security_invoker=true']::text[] and obj_description(oid,'pg_class')='Temporary writable compatibility alias for '||r.new_name||'; requires REST validation before deployment.') or not exists(select 1 from pg_class where oid=b and relkind='r' and relrowsecurity) or not exists(select 1 from pg_rewrite w join pg_depend d on d.classid='pg_rewrite'::regclass and d.objid=w.oid where w.ev_class=a and d.refclassid='pg_class'::regclass and d.refobjid=b) then raise exception 'Compatibility alias changed'; end if;
  execute format('lock table public.%I in access exclusive mode',r.new_name);
  execute format('drop view public.%I restrict',r.old_name);
  execute format('alter table public.%I rename to %I',r.new_name,r.old_name);
  if to_regclass(format('public.%I',r.old_name))::oid is distinct from b then raise exception 'Original identity changed'; end if;
 end loop;
end
$rollback$;
notify pgrst,'reload schema';
