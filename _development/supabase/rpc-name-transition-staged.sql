-- Phase 1: canonical RPC names without legacy prefix; old names are temporary
-- SECURITY INVOKER compatibility endpoints until all deployed clients migrate.
-- Preserve the original function OID, owner, definition and access grants.
-- Never replay on a database where this migration has already run.
set local lock_timeout='3s';
set local statement_timeout='45s';
do $migration$
declare r record; f record; original_oid oid; alias_oid oid; before_meta jsonb; after_meta jsonb; original_acl jsonb; alias_acl jsonb; role_name text; grant_roles text; args text; result_type text; call_expr text; body text; signature text; volatility text; renamed int:=0;
begin
 for r in select * from (values
    ('vatra_avatar_comment_page','avatar_comment-page'),
    ('vatra_claim_post_media_cleanup','claim_post-media-cleanup'),
    ('vatra_comment_page','comment_page'),
    ('vatra_comment_thread_page','comment_thread-page'),
    ('vatra_finish_post_media_cleanup','finish_post-media-cleanup'),
    ('vatra_has_block_between','has_block-between'),
    ('vatra_maintenance_access','maintenance_access'),
    ('vatra_my_restriction','my_restriction'),
    ('vatra_my_sessions','my_sessions'),
    ('vatra_my_sessions_v2','my_sessions-v2'),
    ('vatra_my_sessions_v3','my_sessions-v3'),
    ('vatra_poll_valid','poll_valid'),
    ('vatra_register_browser_session','register_browser-session'),
    ('vatra_restriction_notice','restriction_notice'),
    ('vatra_revoke_browser_sessions','revoke_browser-sessions'),
    ('vatra_revoke_session','revoke_session'),
    ('vatra_set_post_pin','set_post-pin')
 ) as m(old_name,new_name)
 loop
  select p.* into strict f from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=r.old_name;
  original_oid:=f.oid;
  if f.proowner<>'postgres'::regrole or f.prokind<>'f' or f.provariadic<>0 or f.proisstrict or f.proparallel<>'u'
    or f.proacl is null or has_function_privilege('anon',original_oid,'execute')
    or not has_function_privilege('service_role',original_oid,'execute')
    or exists(select 1 from pg_proc p where p.pronamespace=f.pronamespace and p.proname=r.new_name)
    or exists(select 1 from aclexplode(f.proacl) a where a.grantee not in ('postgres'::regrole,'authenticated'::regrole,'service_role'::regrole) or a.is_grantable or a.privilege_type<>'EXECUTE' or a.grantor<>'postgres'::regrole)
    or exists(select 1 from pg_depend d where d.classid='pg_proc'::regclass and d.objid=original_oid and d.deptype='e')
  then raise exception 'RPC inventory or grants changed: %',r.old_name; end if;
  select to_jsonb(p)-'proname' into before_meta from pg_proc p where p.oid=original_oid;
  select jsonb_agg(to_jsonb(a) order by a.grantee,a.grantor,a.privilege_type,a.is_grantable) into original_acl from aclexplode(f.proacl) a;
  args:=pg_get_function_arguments(original_oid);
  result_type:=pg_get_function_result(original_oid);
  signature:=oidvectortypes(f.proargtypes);
  volatility:=case f.provolatile when 'i' then 'immutable' when 's' then 'stable' else 'volatile' end;
  select coalesce(string_agg('$'||i::text,', ' order by i),'') into call_expr from generate_series(1,f.pronargs) i;
  body:=case when f.proretset then 'select * from ' else 'select ' end||format('public.%I(%s)',r.new_name,call_expr);
  execute format('alter function public.%I(%s) rename to %I',r.old_name,signature,r.new_name);
  select to_jsonb(p)-'proname' into strict after_meta from pg_proc p where p.oid=original_oid and p.proname=r.new_name;
  if before_meta is distinct from after_meta then raise exception 'Original metadata changed: %',r.old_name; end if;
  execute format('create function public.%I(%s) returns %s language sql %s security invoker set search_path to %L as %L',r.old_name,args,result_type,volatility,'',body);
  alias_oid:=to_regprocedure(format('public.%I(%s)',r.old_name,signature));
  -- Remove all inherited default grants on the newly created alias.
  for role_name in select distinct case when a.grantee=0 then 'PUBLIC' else quote_ident(pg_get_userbyid(a.grantee)) end from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where p.oid=alias_oid and a.grantee<>p.proowner
  loop
    execute format('revoke all on function public.%I(%s) from %s',r.old_name,signature,role_name);
  end loop;
  execute format('revoke all on function public.%I(%s) from public, anon, authenticated, service_role',r.old_name,signature);
  select string_agg(quote_ident(pg_get_userbyid(a.grantee)),', ' order by a.grantee) into grant_roles from aclexplode(f.proacl) a where a.grantee<>f.proowner;
  if grant_roles is not null then execute format('grant execute on function public.%I(%s) to %s',r.old_name,signature,grant_roles); end if;
  select jsonb_agg(to_jsonb(a) order by a.grantee,a.grantor,a.privilege_type,a.is_grantable) into alias_acl from pg_proc p cross join lateral aclexplode(p.proacl) a where p.oid=alias_oid;
  if original_acl is distinct from alias_acl
    or pg_get_function_arguments(alias_oid) is distinct from args
    or pg_get_function_result(alias_oid) is distinct from result_type
    or exists(select 1 from pg_proc p where p.oid=alias_oid and (p.prosecdef or p.proowner<>f.proowner or p.provolatile<>f.provolatile or p.proretset<>f.proretset))
    or has_function_privilege('anon',alias_oid,'execute')
    or has_function_privilege('authenticated',alias_oid,'execute') is distinct from has_function_privilege('authenticated',original_oid,'execute')
    or has_function_privilege('service_role',alias_oid,'execute') is distinct from has_function_privilege('service_role',original_oid,'execute')
  then raise exception 'Compatibility endpoint does not match grants or signature: %',r.old_name; end if;
  execute format('comment on function public.%I(%s) is %L',r.old_name,signature,'Temporary compatibility endpoint; migrate clients to '||r.new_name||' then remove after deployment verification.');
  renamed:=renamed+1;
 end loop;
 if renamed<>17 then raise exception 'Expected 17 RPCs, got %',renamed; end if;
end
$migration$;
notify pgrst,'reload schema';
