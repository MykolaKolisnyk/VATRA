do $$ begin
 if (select object_id from public.test_identity where kind='counter')<>'private.id_counter'::regclass::oid or (select object_id from public.test_identity where kind='queue')<>'private.post_media_cleanup_queue'::regclass::oid or (select object_id from public.test_identity where kind='sequence')<>'public.marketplace_moderation_history_id_seq'::regclass::oid then raise exception 'Identity changed';end if;
 if private.test_assign()<>121 or public.test_queue()<>1 then raise exception 'Routine or data broken';end if;
 if has_function_privilege('authenticated','private.test_assign()','execute') then raise exception 'Grant widened';end if;
 if (select count(*) from pg_class where oid in ('private.id_counter'::regclass,'private.post_media_cleanup_queue'::regclass) and relrowsecurity)<>2 then raise exception 'RLS changed';end if;
 if (select command from cron.job where jobid=2) not like '%private.post_media_cleanup_queue%' or (select command from cron.job where jobid=2) not like '%vatra_post_media_cleanup_token%' then raise exception 'Cron reference or secret name changed';end if;
 insert into public.test_history default values;
 if (select max(id) from public.test_history)<>52 then raise exception 'Sequence continuity broken';end if;
end $$;
