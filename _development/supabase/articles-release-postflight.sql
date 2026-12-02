-- Read-only metadata checks after articles-staged.sql and before frontend release.
-- All rows must pass. Does not publish posts, access user content or invoke cleanup.
-- The same checks run against the disposable CI database.
with expected_policies(table_name,policy_name,permissive,command) as (
 values ('articles','articles_read-parent',true,'r'),
 ('articles','articles_insert-own-parent',true,'a'),
 ('articles','articles_active-account',false,'*'),
 ('articles','articles_draft-receipt',false,'a'),
 ('article_drafts','article_drafts-own',true,'*'),
 ('article_drafts','article_drafts-active',false,'*')
), expected_triggers(table_name,trigger_name,function_name) as (
 values ('article_drafts','article_drafts-revision','public."article_draft-revision"()'),
 ('article_drafts','article_drafts-media-guard','private."guard_article-media"()'),
 ('articles','articles_media-guard','private."guard_article-media"()'),
 ('article_drafts','article_drafts-media-cleanup','private."queue_article-media"()')
), expected_rpcs(signature,definer,allowed_role) as (
 values ('public."publish-article"(text,jsonb,text,boolean,jsonb,uuid,bigint)',false,'authenticated'),
 ('public."publish_article-draft"(uuid,bigint)',false,'authenticated'),
 ('public."claim_post-media-cleanup"(text)',true,'service_role')
), checks(name,ok) as (
 select 'RLS: '||t.name,coalesce((select relrowsecurity from pg_class where oid=to_regclass('public.'||t.name)),false)
 from (values ('articles'),('article_drafts'),('feed_posts')) t(name)
 union all
 select 'policy: '||e.policy_name,exists(select 1 from pg_policy p where p.polrelid=to_regclass('public.'||e.table_name)
 and p.polname=e.policy_name and p.polpermissive=e.permissive and p.polcmd::text=e.command
 and p.polroles=array[(select oid from pg_roles where rolname='authenticated')])
 from expected_policies e
 union all
 select 'trigger: '||e.trigger_name,exists(select 1 from pg_trigger t where t.tgrelid=to_regclass('public.'||e.table_name)
 and t.tgname=e.trigger_name and not t.tgisinternal and t.tgenabled in ('O','A') and t.tgfoid=to_regprocedure(e.function_name))
 from expected_triggers e
 union all
 select 'RPC: '||e.signature,coalesce((select p.prosecdef=e.definer
 and has_function_privilege(e.allowed_role,p.oid,'execute') and not has_function_privilege('anon',p.oid,'execute')
 and (e.allowed_role<>'service_role' or not has_function_privilege('authenticated',p.oid,'execute'))
 from pg_proc p where p.oid=to_regprocedure(e.signature)),false)
 from expected_rpcs e
 union all
 select 'article parent FK cascade',exists(select 1 from pg_constraint c where c.conrelid=to_regclass('public.articles')
 and c.confrelid=to_regclass('public.feed_posts') and c.contype='f' and c.confdeltype='c' and c.convalidated
 and c.conkey=array[(select attnum from pg_attribute where attrelid=c.conrelid and attname='post_id')]
 and c.confkey=array[(select attnum from pg_attribute where attrelid=c.confrelid and attname='id')])
 union all
 select 'draft owner FK cascade',exists(select 1 from pg_constraint c where c.conrelid=to_regclass('public.article_drafts')
 and c.confrelid=to_regclass('public.accounts') and c.contype='f' and c.confdeltype='c' and c.convalidated
 and c.conkey=array[(select attnum from pg_attribute where attrelid=c.conrelid and attname='user_id')]
 and c.confkey=array[(select attnum from pg_attribute where attrelid=c.confrelid and attname='user_id')])
 union all
 select 'article authenticated grants',coalesce(has_table_privilege('authenticated',to_regclass('public.articles'),'SELECT')
 and has_table_privilege('authenticated',to_regclass('public.articles'),'INSERT')
 and not has_any_column_privilege('authenticated',to_regclass('public.articles'),'UPDATE')
 and not has_table_privilege('authenticated',to_regclass('public.articles'),'DELETE'),false)
 union all
 select 'anonymous article and draft grants denied',coalesce(not has_any_column_privilege('anon',to_regclass('public.articles'),'SELECT,INSERT,UPDATE,REFERENCES')
 and not has_table_privilege('anon',to_regclass('public.articles'),'DELETE,TRUNCATE,TRIGGER')
 and not has_any_column_privilege('anon',to_regclass('public.article_drafts'),'SELECT,INSERT,UPDATE,REFERENCES')
 and not has_table_privilege('anon',to_regclass('public.article_drafts'),'DELETE,TRUNCATE,TRIGGER'),false)
 union all
 select 'draft authenticated grants',coalesce(has_table_privilege('authenticated',to_regclass('public.article_drafts'),'SELECT')
 and has_table_privilege('authenticated',to_regclass('public.article_drafts'),'INSERT')
 and has_table_privilege('authenticated',to_regclass('public.article_drafts'),'DELETE')
 and not has_table_privilege('authenticated',to_regclass('public.article_drafts'),'UPDATE'),false)
 union all
 select 'draft update column: '||a.attname,has_column_privilege('authenticated',a.attrelid,a.attnum,'UPDATE')=
 (a.attname in ('title','blocks','cover','visibility','comments_enabled'))
 from pg_attribute a where a.attrelid=to_regclass('public.article_drafts') and a.attnum>0 and not a.attisdropped
 union all
 select 'index: '||i.name,exists(select 1 from pg_index x join pg_class c on c.oid=x.indexrelid
 where c.relname=i.name and x.indrelid=to_regclass('public.article_drafts') and x.indisvalid and x.indisready)
 from (values ('article_drafts-owner-updated-idx'),('article_drafts-block-media-idx'),('article_drafts-cover-media-idx')) i(name)
 union all
 select 'cleanup worker protects article drafts',coalesce((select position('article_media-referenced' in pg_get_functiondef(p.oid))>0
 from pg_proc p where p.oid=to_regprocedure('public."claim_post-media-cleanup"(text)')),false)
 union all
 select 'private media helper execution denied: '||f.signature,coalesce((select not has_function_privilege('anon',p.oid,'execute')
 and not has_function_privilege('authenticated',p.oid,'execute') and not has_function_privilege('service_role',p.oid,'execute')
 from pg_proc p where p.oid=to_regprocedure(f.signature)),false)
 from (values ('private."guard_article-media"()'),('private."queue_article-media"()'),('private."article_media-referenced"(text)')) f(signature)
)
select name,coalesce(ok,false) as ok from checks order by ok,name;
