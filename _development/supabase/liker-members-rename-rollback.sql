-- Emergency rollback; coordinate with canonical-name clients first.
set local lock_timeout='3s';
set local statement_timeout='45s';
set local search_path=pg_catalog;
do $rollback$
declare r record; a oid; b oid; f oid; src text; bm jsonb; am jsonb;
begin
 a:=to_regclass('public.post_like_members'); b:=to_regclass('public."post_like-members"');
 if a is null or b is null or not exists(select 1 from pg_class where oid=a and relkind='v' and reloptions=array['security_invoker=true']::text[] and obj_description(oid,'pg_class')='Temporary read-only compatibility alias for post_like-members; retire after deployment.') or not exists(select 1 from pg_class where oid=b and relkind='r' and relrowsecurity) or not exists(select 1 from pg_rewrite w join pg_depend d on d.classid='pg_rewrite'::regclass and d.objid=w.oid where w.ev_class=a and d.refclassid='pg_class'::regclass and d.refobjid=b) then raise exception 'Compatibility alias changed'; end if;
 lock table public."post_like-members" in access exclusive mode;
 drop view public.post_like_members restrict;
 alter table public."post_like-members" rename to post_like_members;
 if to_regclass('public.post_like_members')::oid is distinct from b then raise exception 'Identity changed'; end if;
 for r in select * from (values
 ('private."on_person-post-delete"()','52e3a8b2b3de0d98f96d1586cdf82022'),
 ('private."sync_public-post-liker"()','09e83e11ef9551fbf86cfd3ad72eee4a')
 ) as m(signature,original_hash)
 loop
  f:=to_regprocedure(r.signature);
  select prosrc,to_jsonb(p)-'prosrc' into strict src,bm from pg_proc p where oid=f;
  if md5(replace(src,'public."post_like-members"','public.post_like_members'))<>r.original_hash then raise exception 'Routine changed'; end if;
  execute replace(pg_get_functiondef(f),'public."post_like-members"','public.post_like_members');
  select prosrc,to_jsonb(p)-'prosrc' into strict src,am from pg_proc p where oid=f;
  if md5(src)<>r.original_hash or bm is distinct from am then raise exception 'Rollback mismatch'; end if;
 end loop;
end
$rollback$;
notify pgrst,'reload schema';
