-- VATRA final cutover: read-only catalog verification. Never run a repair automatically.
-- No user rows, passwords, keys, session identifiers, or stored file contents are returned.
with app as (
 select oid,nspname from pg_namespace where nspname in
 ('public','admin_private','private','guest_private','internal','market_private','restriction_private','scheduler','security_private','session_api')
), objects as (
 select 'schema' kind,nspname schema,'' parent,nspname name from app
 union all select 'relation',n.nspname,'',c.relname from pg_class c join app n on n.oid=c.relnamespace where c.relkind in ('r','p','v','m','i','I','S')
 union all select 'column',n.nspname,c.relname,a.attname from pg_attribute a join pg_class c on c.oid=a.attrelid join app n on n.oid=c.relnamespace where a.attnum>0 and not a.attisdropped and c.relkind in ('r','p','v','m')
 union all select 'routine',n.nspname,'',p.proname from pg_proc p join app n on n.oid=p.pronamespace
 union all select 'constraint',n.nspname,'',c.conname from pg_constraint c join app n on n.oid=c.connamespace
 union all select 'policy',n.nspname,c.relname,p.polname from pg_policy p join pg_class c on c.oid=p.polrelid join app n on n.oid=c.relnamespace
 union all select 'trigger',n.nspname,c.relname,t.tgname from pg_trigger t join pg_class c on c.oid=t.tgrelid join app n on n.oid=c.relnamespace where not t.tgisinternal
 union all select 'type',n.nspname,'',t.typname from pg_type t join app n on n.oid=t.typnamespace where t.typtype in ('e','d')
), naming as (
 select * from objects where name ~ '(^vatra_|_.*_)' and not
 (kind='routine' and schema='public' and name in ('rls_auto_enable','vatra_restriction_notice'))
), views(old_name,new_name) as (values
 ('album_photo_likes','album_photo-likes'),
 ('avatar_comment_likes','avatar_comment-likes'),
 ('avatar_photo_descriptions','avatar_photo-descriptions'),
 ('avatar_photo_tags','avatar_photo-tags'),
 ('photo_album_comments','photo_album-comments'),
 ('photo_album_summaries','photo_album-summaries'),
 ('post_comment_likes','post_comment-likes'),
 ('post_poll_counts','post_poll-counts'),
 ('post_poll_voters','post_poll-voters'),
 ('post_poll_votes','post_poll-votes'),
 ('scheduled_feed_posts','scheduled_feed-posts')
), rpcs(old_signature,new_signature) as (values
 ('public.vatra_avatar_comment_page(bigint,text,text,integer,integer)','public."avatar_comment-page"(bigint,text,text,integer,integer)'),
 ('public.vatra_comment_thread_page(text,uuid,text,integer,integer,uuid)','public."comment_thread-page"(text,uuid,text,integer,integer,uuid)'),
 ('public.vatra_my_sessions_v3()','public.my_sessions()'),
 ('public.vatra_register_browser_session(uuid,uuid)','public."register_browser-session"(uuid,uuid)'),
 ('public."my_sessions-v3"()','public.my_sessions()'),
 ('public.comment_reply_counts(text,uuid,uuid[])','public."comment_reply-counts"(text,uuid,uuid[])'),
 ('public.post_engagement_page(jsonb)','public."post_engagement-page"(jsonb)')
), closed as (
 select c.oid,n.nspname,c.relname from pg_class c join app n on n.oid=c.relnamespace
 where c.relkind in ('r','p') and c.relrowsecurity and not exists(select 1 from pg_policy p where p.polrelid=c.oid)
), checks as (
 select 'unexpected application names' check_name,count(*)::bigint violations,coalesce(jsonb_agg(to_jsonb(naming)),'[]'::jsonb) details from naming
 union all select 'legacy compatibility APIs remain',
 (select count(*) from views where to_regclass(format('public.%I',old_name)) is not null)+(select count(*) from rpcs where to_regprocedure(old_signature) is not null),'[]'::jsonb
 union all select 'canonical API targets missing',
 (select count(*) from views where to_regclass(format('public.%I',new_name)) is null)+(select count(*) from rpcs where to_regprocedure(new_signature) is null),'[]'::jsonb
 union all select 'public tables without RLS',count(*),'[]'::jsonb from pg_class c where c.relnamespace='public'::regnamespace and c.relkind in ('r','p') and not c.relrowsecurity
 union all select 'public views without security invoker',count(*),'[]'::jsonb from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='v' and not coalesce(c.reloptions @> array['security_invoker=true'],false)
 union all select 'closed tables directly accessible by ordinary API roles',count(*),'[]'::jsonb from closed where has_table_privilege('anon',oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') or has_table_privilege('authenticated',oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
 union all select 'public definer routines executable by ordinary API roles',count(*),'[]'::jsonb from pg_proc p where p.pronamespace='public'::regnamespace and p.prosecdef and (has_function_privilege('anon',p.oid,'EXECUTE') or has_function_privilege('authenticated',p.oid,'EXECUTE'))
 union all select 'invalid application indexes',count(*),'[]'::jsonb from pg_index i join pg_class c on c.oid=i.indrelid join app n on n.oid=c.relnamespace where not i.indisvalid
 union all select 'unvalidated application foreign keys',count(*),'[]'::jsonb from pg_constraint c join app n on n.oid=c.connamespace where c.contype='f' and not c.convalidated
)
select jsonb_build_object(
 'checks',(select jsonb_agg(jsonb_build_object('check',check_name,'violations',violations,'details',details) order by check_name) from checks),
 'closed_tables',(select count(*) from closed),
 'storage_legacy_policies',(select count(*) from pg_policies where schemaname='storage' and policyname ~ '(^vatra_|_.*_)'),
 'storage_owner_role_available',(select pg_has_role(current_user,c.relowner,'USAGE') from pg_class c where c.oid=to_regclass('storage.objects')),
 'excluded_routines',(select coalesce(jsonb_agg(p.proname order by p.proname),'[]'::jsonb) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in ('rls_auto_enable','vatra_restriction_notice'))
) as cutover_audit;
