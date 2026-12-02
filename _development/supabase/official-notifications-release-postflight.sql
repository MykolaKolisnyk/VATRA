-- Read-only post-migration metadata checks. No real dispatch or verification mutation.
with checks(name,ok) as (
 select 'RLS: '||t.name,coalesce((select relrowsecurity from pg_class where oid=to_regclass(t.name)),false)
 from (values ('public.member_notifications'),('admin_private.official_notification_dispatches')) t(name)
 union all select 'dispatch ledger private',coalesce((select
 not exists(select 1 from pg_policy p where p.polrelid=c.oid)
 and not has_any_column_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
 and not has_any_column_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
 and not has_table_privilege('anon',c.oid,'DELETE,TRUNCATE,TRIGGER')
 and not has_table_privilege('authenticated',c.oid,'DELETE,TRUNCATE,TRIGGER')
 from pg_class c where c.oid=to_regclass('admin_private.official_notification_dispatches')),false)
 union all select 'notification shape: '||a.name,exists(select 1 from pg_attribute p where
 p.attrelid=to_regclass('public.member_notifications') and p.attname=a.name and not p.attisdropped and not p.attnotnull)
 from (values ('actor_member-id'),('official_title'),('official_body')) a(name)
 union all select 'validated constraint: '||e.name,exists(select 1 from pg_constraint c
 where c.conrelid=to_regclass('public.member_notifications') and c.conname=e.name and c.contype='c' and c.convalidated)
 from (values ('member_notifications-kind-check'),('member_notifications-target-kind-check'),('member_notifications-official-shape')) e(name)
 union all select 'recipient/event unique constraint',exists(select 1 from pg_constraint c
 where c.conrelid=to_regclass('public.member_notifications') and c.contype='u' and c.convalidated
 and pg_get_constraintdef(c.oid)='UNIQUE ("recipient_member-id", event_key)')
 union all select 'authenticated notification grants',coalesce(
 has_table_privilege('authenticated',to_regclass('public.member_notifications'),'SELECT')
 and has_table_privilege('authenticated',to_regclass('public.member_notifications'),'DELETE')
 and not has_any_column_privilege('authenticated',to_regclass('public.member_notifications'),'INSERT')
 and not has_table_privilege('authenticated',to_regclass('public.member_notifications'),'UPDATE'),false)
 union all select 'notification update column: '||a.attname,
 has_column_privilege('authenticated',a.attrelid,a.attnum,'UPDATE')=(a.attname='read_at')
 from pg_attribute a where a.attrelid=to_regclass('public.member_notifications') and a.attnum>0 and not a.attisdropped
 union all select 'anonymous notification grants denied',coalesce(
 not has_any_column_privilege('anon',to_regclass('public.member_notifications'),'SELECT,INSERT,UPDATE,REFERENCES')
 and not has_table_privilege('anon',to_regclass('public.member_notifications'),'DELETE,TRUNCATE,TRIGGER'),false)
 union all select 'RPC: '||e.signature,coalesce((select p.prosecdef=e.definer
 and has_function_privilege('authenticated',p.oid,'EXECUTE') and not has_function_privilege('anon',p.oid,'EXECUTE')
 and p.proconfig @> array['search_path=""']::text[]
 from pg_proc p where p.oid=to_regprocedure(e.signature)),false)
 from (values ('public.send_official_notification(uuid,text,text)',false),('admin_private.send_official_notification(uuid,text,text)',true)) e(signature,definer)
 union all select 'verification trigger',exists(select 1 from pg_trigger t
 where t.tgrelid=to_regclass('public.verified_accounts') and t.tgname='verified_account_notification'
 and not t.tgisinternal and t.tgenabled in ('O','A') and t.tgtype=5
 and t.tgfoid=to_regprocedure('admin_private.verified_notification()'))
 union all select 'verification trigger function private',coalesce((select p.prosecdef
 and not has_function_privilege('anon',p.oid,'EXECUTE') and not has_function_privilege('authenticated',p.oid,'EXECUTE')
 from pg_proc p where p.oid=to_regprocedure('admin_private.verified_notification()')),false)
 union all select 'system sender block policy',exists(select 1 from pg_policy p
 where p.polrelid=to_regclass('public.member_notifications') and p.polname='block_hide-member-notifications'
 and not p.polpermissive and p.polcmd='r' and position('official_announcement' in pg_get_expr(p.polqual,p.polrelid))>0
 and position('profile_verified' in pg_get_expr(p.polqual,p.polrelid))>0)
)
select name,coalesce(ok,false) as ok from checks order by ok,name;
