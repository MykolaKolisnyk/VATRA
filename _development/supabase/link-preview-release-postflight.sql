-- Read-only verification after link-preview-staged.sql, before enabling any client flags.
-- All rows must be true. Does not replace REST/RLS, backup or recovery tests.
with targets(name) as (values ('feed_posts'),('community_posts'),('scheduled_feed-posts')),
tables as (
 select t.name,c.oid,c.relkind,c.relrowsecurity
 from targets t left join pg_namespace n on n.nspname='public'
 left join pg_class c on c.relnamespace=n.oid and c.relname=t.name
), scheduler_state as (
 select p.oid,p.prosecdef,pg_get_functiondef(p.oid) as definition
 from pg_proc p where p.oid=to_regprocedure('scheduler."publish_due-posts"()')
), cleanup as (
 select p.oid,p.prosecdef,p.proconfig,p.prorettype
 from pg_proc p where p.oid=to_regprocedure('private.clear_stale_link_preview()')
), checks(name,ok) as (
 select 'RLS and table: '||t.name,coalesce(t.relkind='r' and t.relrowsecurity and exists(select 1 from pg_policy p where p.polrelid=t.oid),false) from tables t
 union all select 'nullable JSONB preview: '||t.name,exists(
 select 1 from pg_attribute a where a.attrelid=t.oid and a.attname='link_preview'
 and a.attnum>0 and not a.attisdropped and not a.attnotnull
 and a.atttypid='jsonb'::regtype and not a.atthasdef) from tables t
 union all select 'validated preview constraint: '||t.name,exists(
 select 1 from pg_constraint k join pg_attribute a on a.attrelid=t.oid and a.attname='link_preview' and not a.attisdropped
 where k.conrelid=t.oid and k.conname='link_preview_shape' and k.contype='c'
 and k.convalidated and a.attnum=any(k.conkey)) from tables t
 union all select 'enabled stale-preview trigger: '||t.name,exists(
 select 1 from pg_trigger g join pg_attribute a on a.attrelid=t.oid and a.attname='body' and not a.attisdropped
 where g.tgrelid=t.oid and g.tgname='clear_stale_link_preview' and not g.tgisinternal
 and g.tgfoid=(select oid from cleanup) and g.tgenabled in ('O','A')
 and g.tgtype=19 and g.tgattr::text=a.attnum::text) from tables t
 union all select 'authenticated preview read and insert: '||t.name,coalesce((
 select has_column_privilege('authenticated',t.oid,a.attnum,'SELECT')
 and has_column_privilege('authenticated',t.oid,a.attnum,'INSERT')
 from pg_attribute a where a.attrelid=t.oid and a.attname='link_preview' and not a.attisdropped),false) from tables t
 union all select 'authenticated preview update: '||t.name,coalesce((
 select has_column_privilege('authenticated',t.oid,a.attnum,'UPDATE')
 from pg_attribute a where a.attrelid=t.oid and a.attname='link_preview' and not a.attisdropped),false) from tables t where t.name<>'community_posts'
 union all select 'community update remains restricted',coalesce(not has_table_privilege('authenticated',t.oid,'UPDATE') and not has_any_column_privilege('authenticated',t.oid,'UPDATE'),false) from tables t where t.name='community_posts'
 union all select 'cleanup function invoker, fixed search path, no direct client execute',coalesce((
 select not prosecdef and prorettype='trigger'::regtype and 'search_path=pg_catalog'=any(proconfig)
 and not has_function_privilege('anon',oid,'EXECUTE') and not has_function_privilege('authenticated',oid,'EXECUTE') from cleanup),false)
 union all select 'scheduler exact additive patch and execute isolation',coalesce((
 select prosecdef and not has_function_privilege('anon',oid,'EXECUTE') and not has_function_privilege('authenticated',oid,'EXECUTE')
 and strpos(definition,'poll,link_preview)')>0 and strpos(definition,'queued.poll,queued.link_preview)')>0
 and md5(replace(replace(definition,
 'INSERT INTO public.feed_posts(author_id,"author_member-id",body,visibility,media_items,poll,link_preview)',
 'INSERT INTO public.feed_posts(author_id,"author_member-id",body,visibility,media_items,poll)'),
 'VALUES(queued.author_id,queued."author_member-id",queued.body,queued.visibility,queued.media_items,queued.poll,queued.link_preview)',
 'VALUES(queued.author_id,queued."author_member-id",queued.body,queued.visibility,queued.media_items,queued.poll)'))='b90beb7413bf3c271ccb755564f02f2e' from scheduler_state),false)
)
select name,coalesce(ok,false) as ok from checks order by ok,name;
