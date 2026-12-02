-- Read-only catalog checks. Run immediately before link-preview-staged.sql.
-- All rows must be true. This is not a backup, REST test or migration authorization.
with targets(name) as (values ('feed_posts'),('community_posts'),('scheduled_feed-posts')),
tables as (
 select t.name,c.oid,c.relrowsecurity,c.relkind
 from targets t left join pg_namespace n on n.nspname='public'
 left join pg_class c on c.relnamespace=n.oid and c.relname=t.name
), required_columns(relation,name,typ) as (
 values ('feed_posts','id','uuid'),('feed_posts','author_id','uuid'),('feed_posts','author_member-id','bigint'),
 ('feed_posts','body','text'),('feed_posts','visibility','text'),('feed_posts','media_items','jsonb'),('feed_posts','poll','jsonb'),
 ('community_posts','id','uuid'),('community_posts','author_member-id','bigint'),('community_posts','body','text'),('community_posts','media_items','jsonb'),
 ('scheduled_feed-posts','id','uuid'),('scheduled_feed-posts','author_id','uuid'),('scheduled_feed-posts','author_member-id','bigint'),
 ('scheduled_feed-posts','body','text'),('scheduled_feed-posts','visibility','text'),('scheduled_feed-posts','media_items','jsonb'),('scheduled_feed-posts','poll','jsonb')
), checks(name,ok) as (
 select 'column: '||e.relation||'.'||e.name,exists(
 select 1 from tables t join pg_attribute a on a.attrelid=t.oid
 where t.name=e.relation and a.attname=e.name and a.attnum>0 and not a.attisdropped
 and format_type(a.atttypid,a.atttypmod)=e.typ) from required_columns e
 union all select 'RLS and table: '||t.name,coalesce(t.relkind='r' and t.relrowsecurity and exists(select 1 from pg_policy p where p.polrelid=t.oid),false) from tables t
 union all select 'authenticated select and insert: '||t.name,coalesce(has_table_privilege('authenticated',t.oid,'SELECT') and has_table_privilege('authenticated',t.oid,'INSERT'),false) from tables t
 union all select 'personal/scheduled update: '||t.name,coalesce(has_table_privilege('authenticated',t.oid,'UPDATE'),false) from tables t where t.name<>'community_posts'
 union all select 'community update remains restricted',coalesce(not has_table_privilege('authenticated',t.oid,'UPDATE') and not has_any_column_privilege('authenticated',t.oid,'UPDATE'),false) from tables t where t.name='community_posts'
 union all select 'preview columns absent',not exists(select 1 from tables t join pg_attribute a on a.attrelid=t.oid where a.attname='link_preview' and not a.attisdropped)
 union all select 'private schema exists',to_regnamespace('private') is not null
 union all select 'cleanup trigger function absent',to_regprocedure('private.clear_stale_link_preview()') is null
 union all select 'scheduler definition and execute isolation',coalesce((select md5(pg_get_functiondef(p.oid))='b90beb7413bf3c271ccb755564f02f2e' and p.prosecdef and not has_function_privilege('anon',p.oid,'EXECUTE') and not has_function_privilege('authenticated',p.oid,'EXECUTE') from pg_proc p where p.oid=to_regprocedure('scheduler."publish_due-posts"()')),false)
)
select name,coalesce(ok,false) as ok from checks order by ok,name;
