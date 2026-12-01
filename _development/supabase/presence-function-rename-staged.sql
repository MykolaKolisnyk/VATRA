-- Trigger-only function: no alias needed; preserve the original object and ACL.
set local lock_timeout='3s';
set local statement_timeout='45s';
set local search_path=pg_catalog;
do $migration$
declare f oid; before_meta jsonb; after_meta jsonb; before_deps jsonb; after_deps jsonb; before_trigger jsonb; after_trigger jsonb;
begin
 f:=to_regprocedure('private.stamp_profile_presence()');
 if f is null or to_regprocedure('private."stamp_profile-presence"()') is not null then raise exception 'Missing original or name collision'; end if;
 select to_jsonb(p)-'proname' into strict before_meta from pg_proc p where oid=f and proowner=current_user::regrole and prorettype='trigger'::regtype and md5(prosrc)='31f07dd5bfbacc45d2658f0c3d902ac7';
 if has_schema_privilege('authenticated','private','USAGE') or has_schema_privilege('anon','private','USAGE')
 or exists(select 1 from pg_proc q where q.oid<>f and (strpos(q.prosrc,'stamp_profile_presence')>0 or strpos(array_to_string(q.proconfig,','),'stamp_profile_presence')>0))
 or exists(select 1 from pg_db_role_setting where strpos(array_to_string(setconfig,','),'stamp_profile_presence')>0)
 or exists(select 1 from cron.job where strpos(command,'stamp_profile_presence')>0)
 or exists(select 1 from pg_depend where classid='pg_proc'::regclass and objid=f and deptype='e')
 or exists(select 1 from pg_event_trigger where evtfoid=f)
 or (select count(*) from pg_depend where refclassid='pg_proc'::regclass and refobjid=f)<>1
 then raise exception 'Unexpected caller or dependency'; end if;
 select to_jsonb(t) into strict before_trigger from pg_trigger t where tgfoid=f and tgrelid='public.profile_presence'::regclass and tgname='stamp_profile-presence' and tgtype=23 and tgenabled='O' and not tgisinternal;
 select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into before_deps from pg_depend d where (classid='pg_proc'::regclass and objid=f) or (refclassid='pg_proc'::regclass and refobjid=f);
 alter function private.stamp_profile_presence() rename to "stamp_profile-presence";
 select to_jsonb(p)-'proname' into strict after_meta from pg_proc p where oid=f and proname='stamp_profile-presence';
 select to_jsonb(t) into strict after_trigger from pg_trigger t where tgfoid=f and tgrelid='public.profile_presence'::regclass and tgname='stamp_profile-presence';
 select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into after_deps from pg_depend d where (classid='pg_proc'::regclass and objid=f) or (refclassid='pg_proc'::regclass and refobjid=f);
 if before_meta is distinct from after_meta or before_deps is distinct from after_deps or before_trigger is distinct from after_trigger then raise exception 'Metadata or trigger changed'; end if;
end
$migration$;
notify pgrst,'reload schema';
