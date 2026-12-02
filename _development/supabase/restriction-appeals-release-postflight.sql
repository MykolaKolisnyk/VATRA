-- Read-only post-migration metadata checks. Run after both appeal migrations.
-- Never invoke password proof, inspect credentials, or mutate real accounts here.
with expected_rpcs(signature,definer,role_name) as (
 values ('public.restriction_appeal_owner(uuid,timestamptz,text)',false,'service_role'),
 ('admin_private.restriction_appeal_owner(uuid,timestamptz,text)',true,'service_role'),
 ('public.restriction_password_proof(text,text)',false,'service_role'),
 ('admin_private.restriction_password_proof(text,text)',true,'service_role'),
 ('public.restriction_capability_action(text,text,boolean)',false,'service_role'),
 ('admin_private.restriction_capability_action(text,text,boolean)',true,'service_role'),
 ('public.restriction_appeal_list(integer)',false,'authenticated'),
 ('admin_private.restriction_appeal_list(integer)',true,'authenticated'),
 ('public.restriction_appeal_review(uuid,text,text)',false,'authenticated'),
 ('admin_private.restriction_appeal_review(uuid,text,text)',true,'authenticated')
), private_tables(name) as (
 values ('restriction_appeals'),('restriction_password_budget'),('restriction_password_attempts'),('restriction_capabilities')
), checks(name,ok) as (
 select 'private table: '||t.name,coalesce((select c.relrowsecurity and
 not exists(select 1 from pg_policy p where p.polrelid=c.oid)
 and not has_any_column_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
 and not has_any_column_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
 and not has_table_privilege('anon',c.oid,'DELETE,TRUNCATE,TRIGGER')
 and not has_table_privilege('authenticated',c.oid,'DELETE,TRUNCATE,TRIGGER')
 from pg_class c where c.oid=to_regclass('admin_private.'||t.name)),false) from private_tables t
 union all
 select 'RPC: '||e.signature,coalesce((select p.prosecdef=e.definer
 and has_function_privilege(e.role_name,p.oid,'EXECUTE')
 and not has_function_privilege('anon',p.oid,'EXECUTE')
 and (e.role_name<>'service_role' or not has_function_privilege('authenticated',p.oid,'EXECUTE'))
 and p.proconfig @> array['search_path=""']::text[]
 from pg_proc p where p.oid=to_regprocedure(e.signature)),false) from expected_rpcs e
 union all select 'one appeal per restriction',exists(select 1 from pg_constraint c
 where c.conrelid=to_regclass('admin_private.restriction_appeals') and c.contype='u' and c.convalidated
 and pg_get_constraintdef(c.oid)='UNIQUE (user_id, blocked_at)')
 union all select 'unique capability digest',exists(select 1 from pg_constraint c
 where c.conrelid=to_regclass('admin_private.restriction_capabilities') and c.contype='u' and c.convalidated
 and pg_get_constraintdef(c.oid)='UNIQUE (token_digest)')
 union all select 'pending appeal index',exists(select 1 from pg_index i join pg_class c on c.oid=i.indexrelid
 where i.indrelid=to_regclass('admin_private.restriction_appeals') and c.relname='restriction_appeals_pending_idx'
 and i.indisvalid and i.indisready and i.indpred is not null)
)
select name,coalesce(ok,false) as ok from checks order by ok,name;
