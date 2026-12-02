begin;
-- Rename the remaining browser session implementations, preserving public RPCs and ACLs.
set local lock_timeout='3s';
set local statement_timeout='45s';
set local search_path=pg_catalog;
do $migration$
declare r record; f oid; w oid; bm jsonb; am jsonb; wm jsonb; wa jsonb; bd jsonb; ad jsonb; src text; target text; wrapper_source text; new_wrapper text; changed integer:=0; cron_refs boolean;
begin
 for r in select * from (values
 ('register_browser_session','register_browser-session','uuid,uuid','b8521672f111a713b6de95cd066deac7','3b5122f23b4c254eca7accd0148a6471'),
 ('revoke_browser_sessions','revoke_browser-sessions','uuid','28684b4aa8ca6a3d073410246c437973','86151333399fcc28fb7d521354fd5a8c')
 ) as m(old_name,new_name,args,source_hash,wrapper_hash)
 loop
  f:=to_regprocedure(format('session_api.%I(%s)',r.old_name,r.args));
  w:=to_regprocedure(format('public.%I(%s)',r.new_name,r.args));
  if f is null or w is null or to_regprocedure(format('session_api.%I(%s)',r.new_name,r.args)) is not null then raise exception 'Unexpected inventory: %',r.old_name; end if;
  select to_jsonb(p)-'proname'-'prosrc',p.prosrc into strict bm,src from pg_proc p where oid=f and proowner=current_user::regrole and prosecdef and md5(prosrc)=r.source_hash;
  select to_jsonb(p)-'prosrc',p.prosrc into strict wm,wrapper_source from pg_proc p where oid=w and proowner=current_user::regrole and not prosecdef and md5(prosrc)=r.wrapper_hash;
  if has_function_privilege('anon',f,'EXECUTE') or not has_function_privilege('authenticated',f,'EXECUTE')
    or exists(select 1 from pg_proc p where p.oid=f and (p.proacl is null or exists(select 1 from aclexplode(p.proacl) a where a.grantee not in (current_user::regrole,'authenticated'::regrole) or a.grantor<>current_user::regrole or a.is_grantable)))
    or exists(select 1 from pg_depend d where (d.refclassid='pg_proc'::regclass and d.refobjid=f) or (d.classid='pg_proc'::regclass and d.objid=f and d.deptype='e'))
    or exists(select 1 from pg_proc p where p.oid not in (f,w) and strpos(p.prosrc,'session_api.'||r.old_name||'(')>0)
    or exists(select 1 from pg_proc p where strpos(array_to_string(p.proconfig,','),r.old_name)>0)
    or exists(select 1 from pg_db_role_setting where strpos(array_to_string(setconfig,','),r.old_name)>0)
  then raise exception 'Unexpected function dependencies or grants: %',r.old_name; end if;
  if to_regclass('cron.job') is not null then
   execute 'select exists(select 1 from cron.job where strpos(command,$1)>0)' into cron_refs using r.old_name;
   if cron_refs then raise exception 'Unexpected Cron dependency'; end if;
  end if;
  select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into bd from pg_depend d where (d.classid='pg_proc'::regclass and d.objid in (f,w)) or (d.refclassid='pg_proc'::regclass and d.refobjid in (f,w));
  if (length(wrapper_source)-length(replace(wrapper_source,'session_api.'||r.old_name||'(','')))/length('session_api.'||r.old_name||'(')<>1 then raise exception 'Unexpected wrapper body'; end if;
  new_wrapper:=replace(wrapper_source,'session_api.'||r.old_name||'(',format('session_api.%I(',r.new_name));
  target:=src;
  execute format('alter function session_api.%I(%s) rename to %I',r.old_name,r.args,r.new_name);
  if r.old_name='register_browser_session' then
   -- Function-qualified parameter references use the implicit PL/pgSQL function label.
   if (length(src)-length(replace(src,'register_browser_session.browser_key','')))/length('register_browser_session.browser_key')<>2 then raise exception 'Unexpected self reference'; end if;
   target:=replace(src,'register_browser_session.browser_key','"register_browser-session".browser_key');
   execute replace(pg_get_functiondef(f),'register_browser_session.browser_key','"register_browser-session".browser_key');
  end if;
  execute replace(pg_get_functiondef(w),'session_api.'||r.old_name||'(',format('session_api.%I(',r.new_name));
  select to_jsonb(p)-'proname'-'prosrc',p.prosrc into strict am,src from pg_proc p where oid=f and proname=r.new_name;
  select to_jsonb(p)-'prosrc',p.prosrc into strict wa,wrapper_source from pg_proc p where oid=w;
  select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into ad from pg_depend d where (d.classid='pg_proc'::regclass and d.objid in (f,w)) or (d.refclassid='pg_proc'::regclass and d.refobjid in (f,w));
  if bm is distinct from am or wm is distinct from wa or bd is distinct from ad or src is distinct from target or wrapper_source is distinct from new_wrapper then raise exception 'Unexpected metadata/body change: %',r.old_name; end if;
  changed:=changed+1;
 end loop;
 if changed<>2 or exists(select 1 from pg_proc where prosrc ~ 'session_api[.](register_browser_session|revoke_browser_sessions)[(]') then raise exception 'Unresolved session function references'; end if;
end
$migration$;

do $retire$
declare r record; f oid;
begin
 for r in select * from (values
 ('public."revoke_session"(uuid)','1aca0be5af725359ad8c1f98e45b9770','{postgres=X/postgres,service_role=X/postgres,authenticated=X/postgres}',false),
 ('public."vatra_revoke_session"(uuid)','974a35f39d398b32b45befad5d702425','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}',false),
 ('session_api."revoke_session"(uuid)','741e25cc5c808ace779a349c646ae6f1','{postgres=X/postgres,authenticated=X/postgres}',true)
 ) v(signature,hash,acl,definer)
 loop
 f:=to_regprocedure(r.signature);
 if not exists(select 1 from pg_proc p where p.oid=f and p.proowner=current_user::regrole and md5(p.prosrc)=r.hash and p.proacl::text=r.acl and p.prosecdef=r.definer) or exists(select 1 from pg_depend d where d.refclassid='pg_proc'::regclass and d.refobjid=f) then raise exception 'Unexpected routine %',r.signature; end if;
 end loop;
 if exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.prosrc ~ '(session_api[.]revoke_session|public[.]revoke_session)' and not(n.nspname='public' and p.proname in ('revoke_session','vatra_revoke_session'))) then raise exception 'Unreviewed single-session caller'; end if;
 if exists(select 1 from cron.job where command ~ '\m(vatra_)?revoke_session\M') then raise exception 'Unexpected Cron reference'; end if;
end
$retire$;
drop function public.vatra_revoke_session(uuid) restrict;
drop function public.revoke_session(uuid) restrict;
drop function session_api.revoke_session(uuid) restrict;
notify pgrst,'reload schema';
commit;
