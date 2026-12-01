-- SQL/REST tested at 1d3158f39a4c228e2e527bc4595c26813a8e3b3c; apply once.
-- Keep legacy view output names and existing RLS/FK/trigger behavior.
set local lock_timeout='3s';
set local statement_timeout='45s';
set local search_path=pg_catalog;
do $batch$
declare r record; m record; t oid; a smallint; f oid; bm jsonb; am jsonb; bd jsonb; ad jsonb; vd jsonb; va jsonb; fm jsonb; fn jsonb; src text; target text; definition text; changed int:=0; cron_ref boolean;
begin
 lock table public."post_like-members",public."post_poll-visible-choices",public."post_poll-votes",public."scheduled_feed-posts" in access exclusive mode;
 -- Verify all stored source changes before editing the tables.
 if (select count(*) from pg_proc where prosrc ~ '(liker_vatra_id|voter_vatra_id|next_attempt_at|published_post_id)')<>5 then raise exception 'Unexpected routine inventory'; end if;
 for r in select * from (values
 ('post_like-members','liker_vatra_id','liker_member-id','bigint',true,'post_like_members'),
 ('post_poll-visible-choices','voter_vatra_id','voter_member-id','bigint',true,'post_poll_visible_choices'),
 ('post_poll-votes','voter_vatra_id','voter_member-id','bigint',true,'post_poll_votes'),
 ('scheduled_feed-posts','next_attempt_at','next_attempt-at','timestamp with time zone',false,'scheduled_feed_posts'),
 ('scheduled_feed-posts','published_post_id','published_post-id','uuid',false,'scheduled_feed_posts')
 ) as m(rel,old_name,new_name,type_name,required,legacy_view)
 loop
  t:=to_regclass(format('public.%I',r.rel));
  if not exists(select 1 from pg_class where oid=t and relkind='r' and relrowsecurity and relowner=current_user::regrole)
   or exists(select 1 from pg_publication_rel where prrelid=t)
   or has_table_privilege('anon',t,'SELECT,INSERT,UPDATE,DELETE')
   or not exists(select 1 from pg_class v join pg_attribute x on x.attrelid=v.oid where v.oid=to_regclass(format('public.%I',r.legacy_view)) and v.relkind='v' and 'security_invoker=true'=any(v.reloptions) and x.attname=r.old_name and not x.attisdropped)
   then raise exception 'Unexpected table or compatibility endpoint: %',r.rel; end if;
  select attnum,to_jsonb(x)-'attname' into strict a,bm from pg_attribute x where attrelid=t and attname=r.old_name and not attisdropped and format_type(atttypid,atttypmod)=r.type_name and attnotnull=r.required and attacl is null and not atthasdef and attgenerated='' and attidentity='';
  if exists(select 1 from pg_attribute where attrelid=t and attname=r.new_name and not attisdropped)
   or exists(select 1 from pg_depend d where d.refclassid='pg_class'::regclass and d.refobjid=t and d.refobjsubid=a and d.classid not in ('pg_class'::regclass,'pg_constraint'::regclass,'pg_rewrite'::regclass,'pg_policy'::regclass))
   or exists(select 1 from pg_depend d join pg_rewrite rw on d.classid='pg_rewrite'::regclass and rw.oid=d.objid join pg_class v on v.oid=rw.ev_class where d.refclassid='pg_class'::regclass and d.refobjid=t and d.refobjsubid=a and v.relname not in (r.legacy_view,'post_poll-voters','post_poll_voters'))
   or exists(select 1 from pg_proc where strpos(array_to_string(proconfig,','),r.old_name)>0)
   or exists(select 1 from pg_db_role_setting where strpos(array_to_string(setconfig,','),r.old_name)>0)
  then raise exception 'Unexpected column dependency: %.%',r.rel,r.old_name; end if;
  if to_regclass('cron.job') is not null then
   execute 'select exists(select 1 from cron.job where strpos(command,$1)>0)' into cron_ref using r.old_name;
   if cron_ref then raise exception 'Unexpected Cron reference'; end if;
  end if;
  select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into bd from pg_depend d where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=a;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.attrelid,x.attnum),'[]'::jsonb) into vd from pg_attribute x where x.attnum>0 and not x.attisdropped and x.attrelid in (select rw.ev_class from pg_depend d join pg_rewrite rw on d.classid='pg_rewrite'::regclass and rw.oid=d.objid where d.refclassid='pg_class'::regclass and d.refobjid=t and d.refobjsubid=a);
  execute format('alter table public.%I rename column %I to %I',r.rel,r.old_name,r.new_name);
  select to_jsonb(x)-'attname' into strict am from pg_attribute x where attrelid=t and attnum=a and attname=r.new_name;
  select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into ad from pg_depend d where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=a;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.attrelid,x.attnum),'[]'::jsonb) into va from pg_attribute x where x.attnum>0 and not x.attisdropped and x.attrelid in (select rw.ev_class from pg_depend d join pg_rewrite rw on d.classid='pg_rewrite'::regclass and rw.oid=d.objid where d.refclassid='pg_class'::regclass and d.refobjid=t and d.refobjsubid=a);
  if bm is distinct from am or bd is distinct from ad or vd is distinct from va then raise exception 'Column identity, dependency or view contract changed'; end if;
  changed:=changed+1;
 end loop;
 for r in select * from (values
 ('public."scheduled_post-guard"()','1abe72d5e27764b4beddc8bcbe5d5fd5',0,0,3,3),
 ('private."sync_public-post-liker"()','5a21d7e57d4eddfd63516d26484536c7',3,0,0,0),
 ('scheduler."publish_due-posts"()','e5bbbac16ec7fc4e60a06fafce81ffbd',0,0,3,1),
 ('scheduler."sync_visible-poll-choices"()','ede238aee9ff4098da62f5eb9e6127d8',0,5,0,0),
 ('public.validate_vote()','0d0fba7a64212cffc83c7b0aac6ddac6',0,4,0,0)
 ) as m(signature,source_hash,liker_refs,voter_refs,retry_refs,published_refs)
 loop
  f:=to_regprocedure(r.signature);
  select to_jsonb(p)-'prosrc',p.prosrc into strict fm,src from pg_proc p where oid=f and proowner=current_user::regrole and md5(prosrc)=r.source_hash;
  target:=src; definition:=pg_get_functiondef(f);
  for m in select * from (values ('liker_vatra_id','liker_member-id',r.liker_refs),('voter_vatra_id','voter_member-id',r.voter_refs),('next_attempt_at','next_attempt-at',r.retry_refs),('published_post_id','published_post-id',r.published_refs)) as x(old_name,new_name,refs)
  loop
   if (length(src)-length(replace(src,m.old_name,'')))/length(m.old_name)<>m.refs then raise exception 'Unexpected routine reference count'; end if;
   target:=replace(target,m.old_name,quote_ident(m.new_name));definition:=replace(definition,m.old_name,quote_ident(m.new_name));
  end loop;
  execute definition;
  select to_jsonb(p)-'prosrc',p.prosrc into strict fn,src from pg_proc p where oid=f;
  if fm is distinct from fn or target is distinct from src then raise exception 'Unexpected routine change'; end if;
 end loop;
 if changed<>5 or exists(select 1 from pg_proc where prosrc ~ '(liker_vatra_id|voter_vatra_id|next_attempt_at|published_post_id)') then raise exception 'Incomplete batch'; end if;
end
$batch$;
notify pgrst,'reload schema';
