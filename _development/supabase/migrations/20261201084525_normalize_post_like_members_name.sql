-- Normalize derived liker membership table. Keep old endpoint read-only.
-- Preserve original table identity, RLS, grants, rows and dependencies.
set local lock_timeout='3s';
set local statement_timeout='45s';
set local search_path=pg_catalog;
do $migration$
declare r record; g record; obj oid; alias_oid oid; f oid; bm jsonb; am jsonb; bd jsonb; ad jsonb; src text; updated text; cols_before jsonb; cols_after jsonb; rewritten int:=0;
begin
 obj:=to_regclass('public.post_like_members');
 if obj is null or to_regclass('public."post_like-members"') is not null then raise exception 'Missing table or collision'; end if;
 lock table public.post_like_members in access exclusive mode;
 select to_jsonb(c)-'relname' into strict bm from pg_class c where oid=obj and relkind='r' and relowner='postgres'::regrole and relrowsecurity and relacl is not null;
 if exists(select 1 from pg_class c cross join lateral aclexplode(c.relacl) a where c.oid=obj and (a.grantee not in ('postgres'::regrole,'anon'::regrole,'authenticated'::regrole,'service_role'::regrole) or a.grantor<>'postgres'::regrole or a.is_grantable or (a.grantee='anon'::regrole and a.privilege_type<>'MAINTAIN') or (a.grantee='authenticated'::regrole and a.privilege_type not in ('SELECT','MAINTAIN'))))
 or has_table_privilege('anon',obj,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
 or has_table_privilege('authenticated',obj,'INSERT,UPDATE,DELETE,TRUNCATE')
 or not has_table_privilege('authenticated',obj,'SELECT')
 or exists(select 1 from pg_attribute where attrelid=obj and attnum>0 and attacl is not null)
 or exists(select 1 from pg_publication_rel where prrelid=obj)
 or exists(select 1 from pg_depend where classid='pg_class'::regclass and objid=obj and deptype='e')
 or exists(select 1 from cron.job where strpos(command,'post_like_members')>0)
 or exists(select 1 from pg_proc where strpos(array_to_string(proconfig,','),'post_like_members')>0)
 or exists(select 1 from pg_db_role_setting where strpos(array_to_string(setconfig,','),'post_like_members')>0)
 then raise exception 'Unexpected dependency or grants'; end if;
 select jsonb_agg(jsonb_build_array(attname,atttypid,atttypmod,attcollation) order by attnum) into cols_before from pg_attribute where attrelid=obj and attnum>0 and not attisdropped;
 select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into bd from pg_depend d where (d.classid='pg_class'::regclass and d.objid=obj) or (d.refclassid='pg_class'::regclass and d.refobjid=obj);
 alter table public.post_like_members rename to "post_like-members";
 select to_jsonb(c)-'relname' into strict am from pg_class c where oid=obj and relname='post_like-members';
 select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into ad from pg_depend d where (d.classid='pg_class'::regclass and d.objid=obj) or (d.refclassid='pg_class'::regclass and d.refobjid=obj);
 if bm is distinct from am or bd is distinct from ad then raise exception 'Table metadata changed'; end if;
 create view public.post_like_members with (security_invoker=true) as select * from public."post_like-members";
 alias_oid:=to_regclass('public.post_like_members');
 for g in select distinct a.grantee from pg_class c cross join lateral aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a where c.oid=alias_oid and a.grantee<>c.relowner loop
  execute format('revoke all privileges on table public.post_like_members from %s',case when g.grantee=0 then 'PUBLIC' else quote_ident(pg_get_userbyid(g.grantee)) end);
 end loop;
 grant select on public.post_like_members to authenticated,service_role;
 select jsonb_agg(jsonb_build_array(attname,atttypid,atttypmod,attcollation) order by attnum) into cols_after from pg_attribute where attrelid=alias_oid and attnum>0 and not attisdropped;
 if cols_before is distinct from cols_after or not exists(select 1 from pg_class where oid=alias_oid and reloptions=array['security_invoker=true']::text[] and relowner='postgres'::regrole) or has_table_privilege('anon',alias_oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') or not has_table_privilege('authenticated',alias_oid,'SELECT') or not has_table_privilege('service_role',alias_oid,'SELECT') or has_table_privilege('authenticated',alias_oid,'INSERT,UPDATE,DELETE,TRUNCATE') or has_table_privilege('service_role',alias_oid,'INSERT,UPDATE,DELETE,TRUNCATE') then raise exception 'Compatibility view mismatch'; end if;
 comment on view public.post_like_members is 'Temporary read-only compatibility alias for post_like-members; retire after deployment.';
 for r in select * from (values
 ('private."on_person-post-delete"()','52e3a8b2b3de0d98f96d1586cdf82022',1),
 ('private."sync_public-post-liker"()','09e83e11ef9551fbf86cfd3ad72eee4a',2)
 ) as m(signature,original_hash,expected_refs)
 loop
  f:=to_regprocedure(r.signature);
  select prosrc,to_jsonb(p)-'prosrc' into strict src,bm from pg_proc p where oid=f and proowner='postgres'::regrole;
  if md5(src)<>r.original_hash or (length(src)-length(replace(src,'public.post_like_members','')))/length('public.post_like_members')<>r.expected_refs then raise exception 'Routine changed: %',r.signature; end if;
  updated:=replace(src,'public.post_like_members','public."post_like-members"');
  execute replace(pg_get_functiondef(f),'public.post_like_members','public."post_like-members"');
  select prosrc,to_jsonb(p)-'prosrc' into strict src,am from pg_proc p where oid=f;
  if updated is distinct from src or bm is distinct from am then raise exception 'Routine metadata changed'; end if;
  rewritten:=rewritten+1;
 end loop;
 if rewritten<>2 or exists(select 1 from pg_proc where strpos(prosrc,'post_like_members')>0) then raise exception 'Unresolved dependency'; end if;
end
$migration$;
notify pgrst,'reload schema';
