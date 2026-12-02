-- Rename the application-owned evidence helper, preserving the managed Storage policy OID and expression.
begin;
set local lock_timeout='3s';
set local statement_timeout='30s';
set local search_path=pg_catalog;
do $rename$
declare f oid; before_fn jsonb; after_fn jsonb; before_policy jsonb; after_policy jsonb; before_deps jsonb; after_deps jsonb;
begin
 if current_user<>'postgres' then raise exception 'Unexpected owner'; end if;
 f:=to_regprocedure('admin_private."can_read-report-photo"(text,text)');
 if f is null or to_regprocedure('admin_private."can_read_report_photo"(text,text)') is not null then raise exception 'Unexpected routine inventory'; end if;
 select to_jsonb(p)-'proname' into strict before_fn from pg_proc p where oid=f and proowner=current_user::regrole and prosecdef and proacl::text='{postgres=X/postgres,authenticated=X/postgres}' and md5(prosrc)='9a0fb2aa9b0b448068f040784f1fed19';
 select to_jsonb(p) into strict before_policy from pg_policy p where p.polrelid='storage.objects'::regclass and p.polname='vatra_admin_exact_report_photo';
 if not exists(select 1 from pg_depend d where d.refclassid='pg_proc'::regclass and d.refobjid=f and d.classid='pg_policy'::regclass and d.objid=(before_policy->>'oid')::oid)
 or (select count(*) from pg_depend d where d.refclassid='pg_proc'::regclass and d.refobjid=f)<>1
 or exists(select 1 from pg_proc p where p.oid<>f and p.prosrc ~ '\mcan_read-report-photo\M')
 or exists(select 1 from cron.job j where j.command ~ '\mcan_read-report-photo\M') then raise exception 'Unexpected dependencies'; end if;
 select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into before_deps from pg_depend d where (d.classid='pg_proc'::regclass and d.objid=f) or (d.refclassid='pg_proc'::regclass and d.refobjid=f);
 alter function admin_private."can_read-report-photo"(text,text) rename to "can_read_report_photo";
 select to_jsonb(p)-'proname' into strict after_fn from pg_proc p where oid=f and proname='can_read_report_photo';
 select to_jsonb(p) into strict after_policy from pg_policy p where p.oid=(before_policy->>'oid')::oid;
 select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into after_deps from pg_depend d where (d.classid='pg_proc'::regclass and d.objid=f) or (d.refclassid='pg_proc'::regclass and d.refobjid=f);
 if before_fn is distinct from after_fn or before_policy is distinct from after_policy or before_deps is distinct from after_deps or has_function_privilege('anon',f,'EXECUTE') or not has_function_privilege('authenticated',f,'EXECUTE') then raise exception 'Unexpected permission or dependency change'; end if;
end
$rename$;
notify pgrst,'reload schema';
commit;
