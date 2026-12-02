-- Read-only recovery inventory. Run on the source during a controlled write pause
-- and on an isolated restored database before enabling its external integrations.
-- Save the output privately, outside Git. No user content, secrets or object paths.
-- Counts and fingerprints are supplemental recovery evidence, NOT a backup.
select jsonb_build_object(
 'server_version',current_setting('server_version_num'),
 'counts',jsonb_build_object(
  'accounts',(select count(*) from public.accounts),
  'auth_users',(select count(*) from auth.users),
  'feed_posts',(select count(*) from public.feed_posts),
  'community_posts',(select count(*) from public.community_posts),
  'post_comments',(select count(*) from public.post_comments),
  'member_notifications',(select count(*) from public.member_notifications),
  'verified_accounts',(select count(*) from public.verified_accounts),
  'account_restrictions',(select count(*) from admin_private.account_restrictions),
  'admin_audit',(select count(*) from admin_private.admin_audit)),
 'storage',(select coalesce(jsonb_object_agg(id,jsonb_build_object('public',is_public,'objects',objects)),'{}'::jsonb)
  from (select b.id,b.public as is_public,count(o.bucket_id) as objects from storage.buckets b
  left join storage.objects o on o.bucket_id=b.id group by b.id,b.public) q),
 'rpc_fingerprints',(select coalesce(jsonb_object_agg(signature,fingerprint),'{}'::jsonb) from (
  select format('%I.%I(%s)',n.nspname,p.proname,oidvectortypes(p.proargtypes)) as signature,md5(pg_get_functiondef(p.oid)) as fingerprint from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where p.oid in (to_regprocedure('public."claim_post-media-cleanup"(text)'),to_regprocedure('private."queue_post-media"(bigint,text,text,text)'),to_regprocedure('admin_private.require_staff()'),to_regprocedure('security_private.allowed()'))
 ) q),
 'realtime_notifications',exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='member_notifications'),
 'release_tables',jsonb_build_object('articles',to_regclass('public.articles') is not null,
 'article_drafts',to_regclass('public.article_drafts') is not null,
 'restriction_appeals',to_regclass('admin_private.restriction_appeals') is not null,
 'dispatches',to_regclass('admin_private.official_notification_dispatches') is not null)
) as recovery_inventory;
