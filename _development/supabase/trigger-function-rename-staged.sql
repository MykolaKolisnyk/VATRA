-- Internal trigger functions only; keep public RPC and session API stable.
-- Already deployed databases must not replay this file.
set local lock_timeout='3s';
set local statement_timeout='45s';
do $migration$
declare r record; f oid; a jsonb; b jsonb; ta jsonb; tb jsonb; da jsonb; db jsonb; count_renamed int:=0;
begin
 for r in select * from (values
    ('private','assign_vatra_id','assign_member-id',1),
    ('private','emit_member_notification','emit_member-notification',5),
    ('private','notify_friend_declined','notify_friend-declined',1),
    ('private','publish_registered_vatra_name','publish_registered-vatra-name',1),
    ('private','sync_public_post_liker','sync_public-post-liker',1),
    ('private','vatra_on_person_post_delete','on_person-post-delete',1),
    ('private','vatra_on_post_comment_delete','on_post-comment-delete',1),
    ('private','vatra_record_deleted_account','record_deleted-account',1),
    ('private','vatra_validate_comment_reply','validate_comment-reply',1),
    ('vatra_internal','award_beta_member_gift','award_beta-member-gift',1),
    ('vatra_internal','award_welcome_gift','award_welcome-gift',1),
    ('vatra_market_private','log_case_resolution','log_case-resolution',1),
    ('vatra_market_private','set_case_seller','set_case-seller',1),
    ('vatra_market_private','verify_listing_images','verify_listing-images',1),
    ('vatra_scheduler','refresh_vote_counts','refresh_vote-counts',1),
    ('vatra_scheduler','sync_visible_poll_choices','sync_visible-poll-choices',1)
 ) as m(schema_name,old_name,new_name,trigger_count)
 loop
   select p.oid,to_jsonb(p)-'proname' into strict f,a
   from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname=r.schema_name and p.proname=r.old_name
     and p.prokind='f' and p.pronargs=0 and p.prorettype='trigger'::regtype;
   if r.old_name=r.new_name or octet_length(r.new_name)>63
     or has_function_privilege('anon',f,'execute') or has_function_privilege('authenticated',f,'execute')
     or exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname=r.schema_name and p.proname=r.new_name)
     or exists(select 1 from pg_proc p where strpos(p.prosrc,r.old_name)>0)
     or exists(select 1 from cron.job j where strpos(j.command,r.old_name)>0)
     or exists(select 1 from pg_event_trigger e where e.evtfoid=f)
     or exists(select 1 from pg_depend d where d.classid='pg_proc'::regclass and d.objid=f and d.deptype='e')
     or (select count(*) from pg_trigger t where t.tgfoid=f)<>r.trigger_count
   then raise exception 'Unsafe trigger function rename: %.%',r.schema_name,r.old_name; end if;
   select coalesce(jsonb_agg(to_jsonb(t) order by t.oid),'[]'::jsonb) into ta from pg_trigger t where t.tgfoid=f;
   select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into da from pg_depend d where (d.classid='pg_proc'::regclass and d.objid=f) or (d.refclassid='pg_proc'::regclass and d.refobjid=f);
   execute format('alter function %I.%I() rename to %I',r.schema_name,r.old_name,r.new_name);
   select to_jsonb(p)-'proname' into strict b from pg_proc p where p.oid=f and p.proname=r.new_name;
   select coalesce(jsonb_agg(to_jsonb(t) order by t.oid),'[]'::jsonb) into tb from pg_trigger t where t.tgfoid=f;
   select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into db from pg_depend d where (d.classid='pg_proc'::regclass and d.objid=f) or (d.refclassid='pg_proc'::regclass and d.refobjid=f);
   if a is distinct from b or ta is distinct from tb or da is distinct from db then raise exception 'Function, ACL, trigger or dependency metadata changed: %',r.old_name; end if;
   count_renamed:=count_renamed+1;
 end loop;
 if count_renamed<>16 then raise exception 'Expected 16 renamed functions, got %',count_renamed; end if;
end
$migration$;
notify pgrst,'reload schema';
