-- Read-only preflight for vatra-official-notifications-staged.sql.
-- Passing checks are not permission to deploy or broadcast.
-- Require verified backup, capacity review and coordinated client/admin deployment.
with required(schema_name,table_name,column_name) as (
 values ('public','member_notifications','recipient_member-id'),('public','member_notifications','actor_member-id'),
 ('public','member_notifications','kind'),('public','member_notifications','target_kind'),('public','member_notifications','event_key'),
 ('public','member_notifications','read_at'),('public','accounts','user_id'),('public','accounts','member_id'),
 ('public','member_directory','member_id'),('public','verified_accounts','member_id'),
 ('auth','users','id'),('auth','users','email_confirmed_at'),('auth','users','deleted_at'),
 ('admin_private','admin_audit','actor'),('admin_private','admin_audit','action'),('admin_private','admin_audit','target'),
 ('admin_private','admin_audit','reason'),('admin_private','admin_audit','after_data')
), checks(name,ok) as (
 select 'column: '||r.schema_name||'.'||r.table_name||'.'||r.column_name,
 exists(select 1 from information_schema.columns c where c.table_schema=r.schema_name and c.table_name=r.table_name and c.column_name=r.column_name) from required r
 union all select 'kind and target-kind checks present',(select count(*)=2 from pg_constraint where conrelid=to_regclass('public.member_notifications') and contype='c' and conname in ('member_notifications-kind-check','member_notifications-target-kind-check'))
 union all select 'recipient/event idempotency unique constraint',exists(select 1 from pg_constraint where conrelid=to_regclass('public.member_notifications') and contype='u' and pg_get_constraintdef(oid)='UNIQUE ("recipient_member-id", event_key)')
 union all select 'notification table RLS',coalesce((select relrowsecurity from pg_class where oid=to_regclass('public.member_notifications')),false)
 union all select 'recipient and restriction policies exist',(select count(*)=5 from pg_policies where schemaname='public' and tablename='member_notifications' and policyname in ('active_account','block_hide-member-notifications','member_notifications-delete-self','member_notifications-read-self','member_notifications-update-self'))
 union all select 'owner guard and block function present',to_regprocedure('admin_private.require_staff()') is not null and to_regprocedure('public."has_block-between"(bigint)') is not null
 union all select 'dispatch table not installed',to_regclass('admin_private.official_notification_dispatches') is null
 union all select 'new notification columns absent',not exists(select 1 from information_schema.columns where table_schema='public' and table_name='member_notifications' and column_name in ('official_title','official_body'))
 union all select 'new RPC and trigger function names unused',not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','admin_private') and p.proname in ('send_official_notification','verified_notification'))
 union all select 'verification trigger absent',not exists(select 1 from pg_trigger where tgrelid=to_regclass('public.verified_accounts') and tgname='verified_account_notification')
 union all select 'admin schema available to authenticated wrapper',has_schema_privilege('authenticated','admin_private','usage')
)
select name,coalesce(ok,false) as ok from checks order by ok,name;
