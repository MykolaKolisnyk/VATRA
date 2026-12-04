-- Read-only release preflight for articles-staged.sql.
-- Run against the intended VATRA database immediately before the migration.
-- Every row must have ok = true. This is NOT a database backup.
-- Expected cleanup RPC fingerprint is from the reviewed production definition on 2026-12-02.
-- Stop on any mismatch; review drift rather than updating the fingerprint blindly.
-- Before deployment, verify an off-site database backup and separate Storage protection.
-- Save the existing cleanup function definition and ACL in the private recovery record:
-- SELECT pg_get_functiondef(oid), proacl FROM pg_proc
-- WHERE oid=to_regprocedure('public."claim_post-media-cleanup"(text)');
-- Never restore the pre-article cleanup worker while article drafts reference media.
-- Do not deploy frontend queries that embed articles until the relation is available.
with expected_columns(table_schema,table_name,column_name,data_type) as (
 values
 ('public','accounts','user_id','uuid'),
 ('public','accounts','member_id','bigint'),
 ('public','feed_posts','id','uuid'),
 ('public','feed_posts','author_id','uuid'),
 ('public','feed_posts','author_member-id','bigint'),
 ('public','feed_posts','body','text'),
 ('public','feed_posts','visibility','text'),
 ('public','feed_posts','comments_enabled','boolean'),
 ('public','feed_posts','media_items','jsonb'),
 ('public','feed_posts','media_path','text'),
 ('public','feed_posts','archived_at','timestamp with time zone'),
 ('public','feed_posts','is_clip','boolean'),
 ('public','feed_posts','shared_post-id','uuid'),
 ('public','feed_posts','poll','jsonb'),
 ('public','community_posts','media_items','jsonb'),
 ('public','community_posts','media_path','text'),
 ('public','post_comments','media_path','text'),
 ('private','post_media-cleanup-queue','bucket','text'),
 ('private','post_media-cleanup-queue','object_path','text'),
 ('private','post_media-cleanup-queue','lease_id','uuid'),
 ('private','post_media-cleanup-queue','run_after','timestamp with time zone'),
 ('private','post_media-cleanup-queue','attempts','integer')
), checks(name,ok) as (
 select 'required column: '||e.table_schema||'.'||e.table_name||'.'||e.column_name,
 exists(select 1 from information_schema.columns c where c.table_schema=e.table_schema
 and c.table_name=e.table_name and c.column_name=e.column_name and c.data_type=e.data_type)
 from expected_columns e
 union all select 'article tables not already installed', to_regclass('public.articles') is null and to_regclass('public.article_drafts') is null
 union all select 'account restriction guard exists', to_regprocedure('security_private.allowed()') is not null
 union all select 'media queue RPC exists', to_regprocedure('private."queue_post-media"(bigint,text,text,text)') is not null
 union all select 'cleanup worker definition unchanged', coalesce((select md5(pg_get_functiondef(p.oid))='777fa98ed9164e92c9b18ff03741eb18' from pg_proc p where p.oid=to_regprocedure('public."claim_post-media-cleanup"(text)')),false)
 union all select 'cleanup worker service-only', coalesce(
 has_function_privilege('service_role',to_regprocedure('public."claim_post-media-cleanup"(text)'),'execute')
 and not has_function_privilege('authenticated',to_regprocedure('public."claim_post-media-cleanup"(text)'),'execute')
 and not has_function_privilege('anon',to_regprocedure('public."claim_post-media-cleanup"(text)'),'execute'),false)
 union all select 'private media buckets', (select count(*)=2 and bool_and(not public) from storage.buckets where id in ('post-images','videos'))
 union all select 'parent tables have RLS', (select count(*)=4 and bool_and(c.relrowsecurity) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname in ('accounts','feed_posts','community_posts','post_comments'))
)
select name,coalesce(ok,false) as ok from checks order by ok,name;
