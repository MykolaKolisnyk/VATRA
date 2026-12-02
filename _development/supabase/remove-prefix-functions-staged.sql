-- Remove legacy prefix from seven functions; keep public callable RPC names unchanged.
-- Transactional migration. Only exact reviewed source references are rewritten.
set local lock_timeout='3s';
set local statement_timeout='45s';
do $migration$
declare r record; f oid; a jsonb; b jsonb; ta jsonb; tb jsonb; da jsonb; db jsonb; source_before text; expected_source text; def text; changed int:=0; rewritten int:=0;
begin
 for r in select * from (values
    ('public','vatra_album_photo_preserve_source','album_photo-preserve-source','',1),
    ('public','vatra_avatar_description_preserve_source','avatar_description-preserve-source','',1),
    ('public','vatra_feed_poll_guard','feed_poll-guard','',1),
    ('public','vatra_scheduled_post_guard','scheduled_post-guard','',1),
    ('public','vatra_validate_vote','validate_vote','',1),
    ('private','vatra_queue_post_media','queue_post-media','bigint,text,text,text',0),
    ('private','vatra_sync_account_state','sync_account-state','',1)
 ) as m(schema_name,old_name,new_name,args,trigger_count)
 loop
   f:=to_regprocedure(format('%I.%I(%s)',r.schema_name,r.old_name,r.args));
   select to_jsonb(p)-'proname' into strict a from pg_proc p where p.oid=f and p.prokind='f';
   if r.old_name=r.new_name or octet_length(r.new_name)>63
     or exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname=r.schema_name and p.proname=r.new_name)
     or exists(select 1 from cron.job j where strpos(j.command,r.old_name)>0)
     or exists(select 1 from pg_event_trigger e where e.evtfoid=f)
     or exists(select 1 from pg_depend x where x.classid='pg_proc'::regclass and x.objid=f and x.deptype='e')
     or (select count(*) from pg_trigger t where t.tgfoid=f)<>r.trigger_count
     or (r.trigger_count>0 and (select prorettype from pg_proc where oid=f)<>'trigger'::regtype)
     or exists(select 1 from pg_proc p where strpos(p.prosrc,r.old_name)>0 and
       not ((r.old_name='vatra_queue_post_media' and p.oid in ('private."on_person-post-delete"()'::regprocedure,'private."on_post-comment-delete"()'::regprocedure))
        or (r.old_name='vatra_sync_account_state' and p.oid='admin_private.mutate(text,text,text,text)'::regprocedure)))
   then raise exception 'Unsafe rename: %.%',r.schema_name,r.old_name; end if;
   select coalesce(jsonb_agg(to_jsonb(t) order by t.oid),'[]'::jsonb) into ta from pg_trigger t where t.tgfoid=f;
   select coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text),'[]'::jsonb) into da from pg_depend x where (x.classid='pg_proc'::regclass and x.objid=f) or (x.refclassid='pg_proc'::regclass and x.refobjid=f);
   execute format('alter function %I.%I(%s) rename to %I',r.schema_name,r.old_name,r.args,r.new_name);
   select to_jsonb(p)-'proname' into strict b from pg_proc p where p.oid=f and p.proname=r.new_name;
   select coalesce(jsonb_agg(to_jsonb(t) order by t.oid),'[]'::jsonb) into tb from pg_trigger t where t.tgfoid=f;
   select coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text),'[]'::jsonb) into db from pg_depend x where (x.classid='pg_proc'::regclass and x.objid=f) or (x.refclassid='pg_proc'::regclass and x.refobjid=f);
   if a is distinct from b or ta is distinct from tb or da is distinct from db then raise exception 'Metadata changed: %',r.old_name; end if;
   changed:=changed+1;
 end loop;
 for r in select * from (values
    ('private."on_person-post-delete"()','85d4d92c2601df8696757953217858d2','private.vatra_queue_post_media','private."queue_post-media"',3),
    ('private."on_post-comment-delete"()','a3cc207a99841560db3d461935ce1263','private.vatra_queue_post_media','private."queue_post-media"',1),
    ('admin_private.mutate(text,text,text,text)','2dc832f03bffc98ed0a2e251b62ba4b5','private.vatra_sync_account_state','private."sync_account-state"',1)
 ) as m(signature,body_hash,old_reference,new_reference,expected_hits)
 loop
   f:=to_regprocedure(r.signature);
   select p.prosrc,to_jsonb(p)-'prosrc' into strict source_before,a from pg_proc p where p.oid=f;
   if md5(source_before)<>r.body_hash or (length(source_before)-length(replace(source_before,r.old_reference,'')))/length(r.old_reference)<>r.expected_hits then
     raise exception 'Dependent body changed: %',r.signature;
   end if;
   expected_source:=replace(source_before,r.old_reference,r.new_reference);
   def:=pg_get_functiondef(f);
   execute replace(def,r.old_reference,r.new_reference);
   select p.prosrc,to_jsonb(p)-'prosrc' into strict source_before,b from pg_proc p where p.oid=f;
   if source_before is distinct from expected_source or a is distinct from b then raise exception 'Unexpected dependent function change: %',r.signature; end if;
   rewritten:=rewritten+1;
 end loop;
 if changed<>7 or rewritten<>3 then raise exception 'Unexpected counts: %, %',changed,rewritten; end if;
end
$migration$;
notify pgrst,'reload schema';
