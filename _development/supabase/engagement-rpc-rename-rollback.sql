-- Coordinate with deployed clients before rollback.
set local lock_timeout='3s';
set local statement_timeout='45s';
set local search_path=pg_catalog;
do $rollback$
declare r record; a oid; b oid; bm jsonb; am jsonb;
begin
 for r in select * from (values
 ('comment_reply_counts','comment_reply-counts','text,uuid,uuid[]','5bc22cad7c1d06743403dcfc18816620','select * from public."comment_reply-counts"($1, $2, $3)'),
 ('post_engagement_page','post_engagement-page','jsonb','cf3fa2b3b7788fd0333283ae33c0746f','select * from public."post_engagement-page"($1)')
 ) as m(old_name,new_name,args,source_hash,alias_body)
 loop
  a:=to_regprocedure(format('public.%I(%s)',r.old_name,r.args));
  b:=to_regprocedure(format('public.%I(%s)',r.new_name,r.args));
  if a is null or b is null or not exists(select 1 from pg_proc p where oid=a and not prosecdef and prosrc=r.alias_body and proowner=current_user::regrole) then raise exception 'Alias changed'; end if;
  select to_jsonb(p)-'proname' into strict bm from pg_proc p where oid=b and md5(prosrc)=r.source_hash and proowner=current_user::regrole;
  execute format('drop function public.%I(%s) restrict',r.old_name,r.args);
  execute format('alter function public.%I(%s) rename to %I',r.new_name,r.args,r.old_name);
  select to_jsonb(p)-'proname' into strict am from pg_proc p where oid=b and proname=r.old_name;
  if bm is distinct from am then raise exception 'Original metadata changed'; end if;
 end loop;
end
$rollback$;
notify pgrst,'reload schema';
