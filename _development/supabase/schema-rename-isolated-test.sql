do $$ begin
 if exists(select 1 from pg_namespace where nspname ~ '^vatra_') then raise exception 'Old schemas remain';end if;
 if (select count(*) from pg_namespace where nspname in ('guest_private','internal','market_private','restriction_private','scheduler','security_private','session_api'))<>7 then raise exception 'Missing renamed schema';end if;
 if (select object_id from public.test_identity where kind='schema')<>'security_private'::regnamespace::oid or (select object_id from public.test_identity where kind='function')<>'security_private.allowed()'::regprocedure::oid or (select object_id from public.test_identity where kind='table')<>'security_private.site_owner'::regclass::oid then raise exception 'Object identity changed';end if;
 if not (select relrowsecurity from pg_class where oid='security_private.site_owner'::regclass) then raise exception 'RLS changed';end if;
 if not has_schema_privilege('authenticated','security_private','usage') or not has_function_privilege('authenticated','security_private.allowed()','execute') or has_table_privilege('authenticated','security_private.site_owner','select') then raise exception 'Grants changed';end if;
 if (select command from cron.job where jobid=1)<>'select scheduler.publish_due_posts()' or not (select active from cron.job where jobid=1) then raise exception 'Cron changed incorrectly';end if;
 if scheduler.publish_due_posts()<>42 then raise exception 'Scheduler failed';end if;
end $$;
set role authenticated;
do $$ begin
 if not public.test_access() or (select count(*) from public.test_rows)<>1 then raise exception 'RLS or wrapper broken';end if;
end $$;
reset role;
