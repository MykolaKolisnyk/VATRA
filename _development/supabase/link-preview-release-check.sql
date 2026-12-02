-- Read-only release phase check. All booleans in the intended phase must be true.
begin read only;
set local search_path=pg_catalog;
with expected(name) as (values ('feed_posts'),('community_posts'),('scheduled_feed-posts')),
relations as (
 select e.name,c.oid,c.relkind,c.relrowsecurity
 from expected e left join pg_namespace n on n.nspname='public'
 left join pg_class c on c.relnamespace=n.oid and c.relname=e.name
), table_checks as (
 select name,
 coalesce(relkind='r' and relrowsecurity,false) as protected_table,
 exists(select 1 from pg_attribute a where a.attrelid=r.oid and a.attname='body' and a.atttypid='text'::regtype and not a.attisdropped) as body_text,
 coalesce(has_table_privilege('authenticated',oid,'SELECT') and has_table_privilege('authenticated',oid,'INSERT'),false) as can_read_and_insert,
 case when name='community_posts' then true else coalesce(has_table_privilege('authenticated',oid,'UPDATE'),false) end as expected_update_access,
 not exists(select 1 from pg_attribute a where a.attrelid=r.oid and a.attname='link_preview' and not a.attisdropped) as column_absent,
 exists(select 1 from pg_attribute a where a.attrelid=r.oid and a.attname='link_preview' and a.atttypid='jsonb'::regtype and not a.attisdropped and not a.attnotnull) as column_ready,
 exists(select 1 from pg_constraint k where k.conrelid=r.oid and k.conname='link_preview_shape' and k.contype='c' and k.convalidated) as constraint_ready,
 exists(select 1 from pg_trigger t where t.tgrelid=r.oid and t.tgname='clear_stale_link_preview' and not t.tgisinternal and t.tgenabled in ('O','A') and t.tgfoid=to_regprocedure('private.clear_stale_link_preview()')) as trigger_ready
 from relations r
), common as (
 select coalesce(bool_and(protected_table and body_text and can_read_and_insert and expected_update_access),false) as tables_ready,
 coalesce(bool_and(column_absent and not constraint_ready and not trigger_ready),false) as before_columns,
 coalesce(bool_and(column_ready and constraint_ready and trigger_ready),false) as after_columns
 from table_checks
), functions as (
 select to_regnamespace('private') is not null as private_ready,
 to_regprocedure('scheduler."publish_due-posts"()') as scheduler,
 to_regprocedure('private.clear_stale_link_preview()') as cleanup
), checks as (
 select tables_ready,private_ready,
 coalesce(not has_function_privilege('anon',scheduler,'EXECUTE') and not has_function_privilege('authenticated',scheduler,'EXECUTE'),false) as scheduler_private,
 before_columns,after_columns,
 coalesce(md5(pg_get_functiondef(scheduler))='b90beb7413bf3c271ccb755564f02f2e',false) as scheduler_before,
 coalesce(strpos(pg_get_functiondef(scheduler),'poll,link_preview)')>0 and strpos(pg_get_functiondef(scheduler),'queued.poll,queued.link_preview)')>0,false) as scheduler_after,
 cleanup is null as cleanup_absent,
 coalesce(not has_function_privilege('anon',cleanup,'EXECUTE') and not has_function_privilege('authenticated',cleanup,'EXECUTE'),false) as cleanup_private
 from common cross join functions
)
select jsonb_build_object(
 'preflight',jsonb_build_object('tables_ready',tables_ready,'private_ready',private_ready,'scheduler_private',scheduler_private,'columns_absent',before_columns,'scheduler_unchanged',scheduler_before,'cleanup_absent',cleanup_absent),
 'postflight',jsonb_build_object('tables_ready',tables_ready,'private_ready',private_ready,'scheduler_private',scheduler_private,'columns_and_triggers_ready',after_columns,'scheduler_copies_preview',scheduler_after,'cleanup_private',cleanup_private),
 'tables',(select jsonb_agg(to_jsonb(t) order by name) from table_checks t)
) as link_preview_release_check from checks;
rollback;
