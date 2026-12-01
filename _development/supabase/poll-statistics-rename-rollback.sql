-- Emergency rollback of poll statistics naming transition. Coordinate client rollout first.
set local lock_timeout='3s';
set local statement_timeout='45s';
set local search_path=pg_catalog;
do $rollback$
declare r record; a oid; b oid; f oid; src text; bm jsonb; am jsonb;
begin
 for r in select * from (values ('post_poll_counts','post_poll-counts'),('post_poll_visible_choices','post_poll-visible-choices')) as m(old_name,new_name)
 loop
  a:=to_regclass(format('public.%I',r.old_name)); b:=to_regclass(format('public.%I',r.new_name));
  if a is null or b is null or not exists(select 1 from pg_class where oid=a and relkind='v' and reloptions=array['security_invoker=true']::text[] and obj_description(oid,'pg_class')='Temporary read-only compatibility alias for '||r.new_name||'; retire after deployment.') or not exists(select 1 from pg_class where oid=b and relkind='r' and relrowsecurity) or not exists(select 1 from pg_rewrite w join pg_depend d on d.classid='pg_rewrite'::regclass and d.objid=w.oid where w.ev_class=a and d.refclassid='pg_class'::regclass and d.refobjid=b) then raise exception 'Compatibility alias changed'; end if;
  execute format('lock table public.%I in access exclusive mode',r.new_name);
  execute format('drop view public.%I restrict',r.old_name);
  execute format('alter table public.%I rename to %I',r.new_name,r.old_name);
  if to_regclass(format('public.%I',r.old_name))::oid is distinct from b then raise exception 'Identity changed'; end if;
 end loop;
 for r in select * from (values
 ('scheduler.initialize_poll()','aaef41026f749dff5f690415168b1c54','public.post_poll_counts','public."post_poll-counts"'),
 ('scheduler."refresh_vote-counts"()','b8aeffd9f8299eece65dbdef0397c998','public.post_poll_counts','public."post_poll-counts"'),
 ('scheduler."sync_visible-poll-choices"()','6932ae6f4ba36fb2c1d1cf5e7a2451cd','public.post_poll_visible_choices','public."post_poll-visible-choices"')
 ) as m(signature,original_hash,old_ref,new_ref)
 loop
  f:=to_regprocedure(r.signature);
  select prosrc,to_jsonb(p)-'prosrc' into strict src,bm from pg_proc p where oid=f;
  if md5(replace(src,r.new_ref,r.old_ref))<>r.original_hash then raise exception 'Routine changed'; end if;
  execute replace(pg_get_functiondef(f),r.new_ref,r.old_ref);
  select prosrc,to_jsonb(p)-'prosrc' into strict src,am from pg_proc p where oid=f;
  if md5(src)<>r.original_hash or bm is distinct from am then raise exception 'Rollback mismatch'; end if;
 end loop;
end
$rollback$;
notify pgrst,'reload schema';
