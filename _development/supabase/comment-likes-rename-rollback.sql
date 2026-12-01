-- Emergency rollback; coordinate clients before use.
set local lock_timeout='3s';
set local statement_timeout='45s';
set local search_path=pg_catalog;
do $rollback$
declare r record; a oid; b oid; f oid; src text; restored text; definition text; bm jsonb; am jsonb;
begin
 for r in select * from (values ('avatar_comment_likes','avatar_comment-likes'),('post_comment_likes','post_comment-likes')) as m(old_name,new_name)
 loop
  a:=to_regclass(format('public.%I',r.old_name)); b:=to_regclass(format('public.%I',r.new_name));
  if a is null or b is null or not exists(select 1 from pg_class where oid=a and relkind='v' and reloptions=array['security_invoker=true']::text[] and obj_description(oid,'pg_class')='Temporary writable compatibility alias for '||r.new_name||'; requires REST validation before deployment.') or not exists(select 1 from pg_class where oid=b and relkind='r' and relrowsecurity) or not exists(select 1 from pg_rewrite w join pg_depend d on d.classid='pg_rewrite'::regclass and d.objid=w.oid where w.ev_class=a and d.refclassid='pg_class'::regclass and d.refobjid=b) then raise exception 'Compatibility alias changed'; end if;
  execute format('lock table public.%I in access exclusive mode',r.new_name);
  execute format('drop view public.%I restrict',r.old_name);
  execute format('alter table public.%I rename to %I',r.new_name,r.old_name);
  if to_regclass(format('public.%I',r.old_name))::oid is distinct from b then raise exception 'Original identity changed'; end if;
 end loop;
 for r in select * from (values
 ('private."emit_member-notification"()','d76b48ce8723d8700bb708fe3d63acb1'),
 ('public."avatar_comment-page"(bigint,text,text,integer,integer)','812c8e846c7d62dc0f95ab1a66f0a6c3'),
 ('public.comment_page(text,uuid,text,integer,integer)','f69adc1db922c2f8094a1d0f2ca199c9'),
 ('public."comment_thread-page"(text,uuid,text,integer,integer,uuid)','42ebfeedf73ec97753d8b72d517cce10')
 ) as m(signature,original_hash)
 loop
  f:=to_regprocedure(r.signature);
  select prosrc,to_jsonb(p)-'prosrc' into strict src,bm from pg_proc p where oid=f;
  definition:=pg_get_functiondef(f);
  if r.signature='private."emit_member-notification"()' then
   restored:=replace(replace(src,'tg_table_name=''avatar_comment-likes''','tg_table_name=''avatar_comment_likes'''),'tg_table_name=''post_comment-likes''','tg_table_name=''post_comment_likes''');
   definition:=replace(replace(definition,'tg_table_name=''avatar_comment-likes''','tg_table_name=''avatar_comment_likes'''),'tg_table_name=''post_comment-likes''','tg_table_name=''post_comment_likes''');
  else
   restored:=replace(replace(src,'public."avatar_comment-likes"','public.avatar_comment_likes'),'public."post_comment-likes"','public.post_comment_likes');
   definition:=replace(replace(definition,'public."avatar_comment-likes"','public.avatar_comment_likes'),'public."post_comment-likes"','public.post_comment_likes');
  end if;
  if md5(restored)<>r.original_hash then raise exception 'Routine changed: %',r.signature; end if;
  execute definition;
  select prosrc,to_jsonb(p)-'prosrc' into strict src,am from pg_proc p where oid=f;
  if src is distinct from restored or bm is distinct from am then raise exception 'Routine metadata changed'; end if;
 end loop;
end
$rollback$;
notify pgrst,'reload schema';
