-- Read-only preflight for both staged restriction appeal migrations.
-- A passing result checks schema dependencies only, not Auth behavior or gateway security.
-- Never read password hashes, capability tokens or account records during this check.
-- Require verified backup, isolated Auth/gateway tests and private attachment contract before deployment.
with required(schema_name,table_name,column_name) as (
 values ('auth','users','id'),('auth','users','email'),('auth','users','email_confirmed_at'),
 ('auth','users','deleted_at'),('auth','users','banned_until'),('auth','users','encrypted_password'),
 ('auth','users','is_sso_user'),('auth','users','is_anonymous'),('auth','mfa_factors','user_id'),
 ('auth','mfa_factors','status'),('public','accounts','user_id'),('public','accounts','member_id'),
 ('public','account_states','member_id'),('public','account_states','state'),('public','account_states','blocked_until'),
 ('admin_private','account_restrictions','member_id'),('admin_private','account_restrictions','blocked_at'),
 ('admin_private','account_restrictions','blocked_until'),('admin_private','account_restrictions','reason'),
 ('admin_private','account_restrictions','description'),('admin_private','admin_audit','actor'),
 ('admin_private','admin_audit','action'),('admin_private','admin_audit','target'),
 ('admin_private','admin_audit','reason'),('admin_private','admin_audit','after_data')
), checks(name,ok) as (
 select 'column: '||r.schema_name||'.'||r.table_name||'.'||r.column_name,
 exists(select 1 from information_schema.columns c where c.table_schema=r.schema_name and c.table_name=r.table_name and c.column_name=r.column_name) from required r
 union all select 'owner staff guard returns text',coalesce((select prorettype='text'::regtype from pg_proc where oid=to_regprocedure('admin_private.require_staff()')),false)
 union all select 'crypt and digest available',to_regprocedure('extensions.crypt(text,text)') is not null and to_regprocedure('extensions.digest(text,text)') is not null and to_regprocedure('extensions.gen_random_bytes(integer)') is not null
 union all select 'appeal tables not installed',not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='admin_private' and c.relname in ('restriction_appeals','restriction_password_budget','restriction_password_attempts','restriction_capabilities'))
 union all select 'new RPC names unused',not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','admin_private') and p.proname in ('restriction_appeal_owner','restriction_appeal_list','restriction_appeal_review','restriction_password_proof','restriction_capability_action'))
 union all select 'admin schema available to authenticated wrappers',has_schema_privilege('authenticated','admin_private','usage')
 union all select 'account state RLS enabled',coalesce((select relrowsecurity from pg_class where oid=to_regclass('public.account_states')),false)
)
select name,coalesce(ok,false) as ok from checks order by ok,name;
