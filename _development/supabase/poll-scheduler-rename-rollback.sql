-- Emergency rollback: coordinate with clients using canonical names first.
set local lock_timeout='3s';
set local statement_timeout='45s';
set local search_path=pg_catalog;
do $rollback$
declare r record; a oid; b oid; f oid; src text; restored text; bm jsonb; am jsonb;
begin
 for r in select * from (values ('post_poll_votes','post_poll-votes'),('scheduled_feed_posts','scheduled_feed-posts')) as m(old_name,new_name)
 loop
  a:=to_regclass(format('public.%I',r.old_name)); b:=to_regclass(format('public.%I',r.new_name));
  if a is null or b is null or not exists(select 1 from pg_class where oid=a and relkind='v' and reloptions=array['security_invoker=true']::text[] and obj_description(oid,'pg_class')='Temporary writable compatibility alias for '||r.new_name||'; requires REST validation before deployment.') or not exists(select 1 from pg_class where oid=b and relkind='r' and relrowsecurity) or not exists(select 1 from pg_rewrite w join pg_depend d on d.classid='pg_rewrite'::regclass and d.objid=w.oid where w.ev_class=a and d.refclassid='pg_class'::regclass and d.refobjid=b) then raise exception 'Compatibility alias changed'; end if;
  execute format('lock table public.%I in access exclusive mode',r.new_name);
  execute format('drop view public.%I restrict',r.old_name);
  execute format('alter table public.%I rename to %I',r.new_name,r.old_name);
  if to_regclass(format('public.%I',r.old_name))::oid is distinct from b then raise exception 'Original identity changed'; end if;
 end loop;
 f:=to_regprocedure('scheduler."publish_due-posts"()');
 select prosrc,to_jsonb(p)-'prosrc' into strict src,bm from pg_proc p where oid=f;
 restored:=replace(src,'public."scheduled_feed-posts"','public.scheduled_feed_posts');
 if md5(restored)<>'331f7a6de94bd2b6f18a40c068d2a1bb' then raise exception 'Publishing routine changed'; end if;
 execute replace(pg_get_functiondef(f),'public."scheduled_feed-posts"','public.scheduled_feed_posts');
 select prosrc,to_jsonb(p)-'prosrc' into strict src,am from pg_proc p where oid=f;
 if src is distinct from restored or bm is distinct from am then raise exception 'Publishing metadata changed'; end if;
end
$rollback$;
notify pgrst,'reload schema';
