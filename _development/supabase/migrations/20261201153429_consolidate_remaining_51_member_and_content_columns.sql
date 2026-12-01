begin;
-- CANDIDATE ONLY: coordinated client release required.
-- Eight fields, six tables, eleven routines. No changes to permissions or predicates.
set local lock_timeout='3s';
set local statement_timeout='45s';
set local search_path=pg_catalog;
do $batch$
declare r record; m record; t oid; a smallint; f oid; before_meta jsonb; after_meta jsonb; before_deps jsonb; after_deps jsonb; before_objects jsonb; after_objects jsonb; src text; target text; definition text; acl text; cron_ref boolean; changed int:=0;
begin
 lock table public.marketplace_cases,public.marketplace_listings,public."marketplace_moderation-history",public.marketplace_suspensions,public.member_blocks,public.profile_presence in access exclusive mode;
 if (select count(*) from pg_proc where prosrc ~ '(seller_vatra_id|rules_accepted_at|blocked_vatra_id|blocker_vatra_id|last_seen_at)')<>11 then raise exception 'Unexpected routine inventory'; end if;
 for r in select * from (values
 ('marketplace_cases','seller_vatra_id','seller_member-id','bigint',true,false,'',0),
 ('marketplace_listings','rules_accepted_at','rules_accepted-at','timestamp with time zone',false,false,'authenticated:SELECT:false',0),
 ('marketplace_listings','seller_vatra_id','seller_member-id','bigint',true,false,'authenticated:INSERT:false,authenticated:SELECT:false',10),
 ('marketplace_moderation-history','seller_vatra_id','seller_member-id','bigint',true,false,'authenticated:SELECT:false',1),
 ('marketplace_suspensions','seller_vatra_id','seller_member-id','bigint',true,false,'',4),
 ('member_blocks','blocked_vatra_id','blocked_member-id','bigint',true,false,'',8),
 ('member_blocks','blocker_vatra_id','blocker_member-id','bigint',true,false,'',9),
 ('profile_presence','last_seen_at','last_seen-at','timestamp with time zone',true,true,'authenticated:UPDATE:false',2)
 ) as m(rel,old_name,new_name,type_name,required,has_default,expected_acl,deps)
 loop
  t:=to_regclass(format('public.%I',r.rel));
  if not exists(select 1 from pg_class where oid=t and relkind='r' and relrowsecurity and relowner=current_user::regrole)
   or exists(select 1 from pg_publication_rel where prrelid=t)
   or has_table_privilege('anon',t,'SELECT,INSERT,UPDATE,DELETE')
  then raise exception 'Unexpected relation exposure: %',r.rel; end if;
  select attnum,to_jsonb(x)-'attname' into strict a,before_meta from pg_attribute x where attrelid=t and attname=r.old_name and not attisdropped and format_type(atttypid,atttypmod)=r.type_name and attnotnull=r.required and atthasdef=r.has_default and attidentity='' and attgenerated='';
  select coalesce(string_agg(pr.rolname||':'||x.privilege_type||':'||x.is_grantable::text,',' order by pr.rolname,x.privilege_type),'') into acl from pg_attribute y cross join lateral aclexplode(y.attacl) x join pg_roles pr on pr.oid=x.grantee where y.attrelid=t and y.attnum=a;
  if acl<>r.expected_acl or exists(select 1 from pg_attribute where attrelid=t and attname=r.new_name and not attisdropped)
   or (select count(*) from pg_depend where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=a)<>r.deps
   or exists(select 1 from pg_depend d where d.refclassid='pg_class'::regclass and d.refobjid=t and d.refobjsubid=a and d.classid not in ('pg_class'::regclass,'pg_constraint'::regclass,'pg_attrdef'::regclass,'pg_policy'::regclass))
   or exists(select 1 from pg_proc where strpos(array_to_string(proconfig,','),r.old_name)>0)
   or exists(select 1 from pg_db_role_setting where strpos(array_to_string(setconfig,','),r.old_name)>0)
  then raise exception 'Unexpected column dependency or ACL: %.%',r.rel,r.old_name; end if;
  if to_regclass('cron.job') is not null then
   execute 'select exists(select 1 from cron.job where strpos(command,$1)>0)' into cron_ref using r.old_name;
   if cron_ref then raise exception 'Unexpected Cron reference'; end if;
  end if;
  select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into before_deps from pg_depend d where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=a;
  select coalesce(jsonb_agg(jsonb_build_object('class',d.classid,'id',d.objid,'metadata',case d.classid when 'pg_class'::regclass then (select to_jsonb(i) from pg_index i where i.indexrelid=d.objid) when 'pg_constraint'::regclass then (select to_jsonb(c) from pg_constraint c where c.oid=d.objid) when 'pg_policy'::regclass then (select to_jsonb(p) from pg_policy p where p.oid=d.objid) when 'pg_attrdef'::regclass then (select to_jsonb(ad) from pg_attrdef ad where ad.oid=d.objid) end) order by d.classid,d.objid,d.deptype),'[]'::jsonb) into before_objects from pg_depend d where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=a;
  execute format('alter table public.%I rename column %I to %I',r.rel,r.old_name,r.new_name);
  select to_jsonb(x)-'attname' into strict after_meta from pg_attribute x where attrelid=t and attnum=a and attname=r.new_name;
  select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into after_deps from pg_depend d where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=a;
  select coalesce(jsonb_agg(jsonb_build_object('class',d.classid,'id',d.objid,'metadata',case d.classid when 'pg_class'::regclass then (select to_jsonb(i) from pg_index i where i.indexrelid=d.objid) when 'pg_constraint'::regclass then (select to_jsonb(c) from pg_constraint c where c.oid=d.objid) when 'pg_policy'::regclass then (select to_jsonb(p) from pg_policy p where p.oid=d.objid) when 'pg_attrdef'::regclass then (select to_jsonb(ad) from pg_attrdef ad where ad.oid=d.objid) end) order by d.classid,d.objid,d.deptype),'[]'::jsonb) into after_objects from pg_depend d where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=a;
  if before_meta is distinct from after_meta or before_deps is distinct from after_deps or before_objects is distinct from after_objects then raise exception 'Column or dependent object changed'; end if;
  changed:=changed+1;
 end loop;
 for r in select * from (values
 ('public."has_block-between"(bigint)','4796e0ff36ff9a353f34df25ce6f1c42',0,0,2,2,0),
 ('admin_private.mutate(text,text,text,text)','d6bbb707360b28b6372abd68bf67f02b',2,0,0,0,0),
 ('admin_private.read_data(text,text,text,integer)','833d5738081adb3663a2278b8423dabb',5,0,0,0,0),
 ('market_private."log_case-resolution"()','ee6afee7e39a53fbb4fd6fe6171696bc',4,0,0,0,0),
 ('market_private."set_case-seller"()','14ea261c2abfb8604ba9db49a39f5e72',3,0,0,0,0),
 ('market_private.guard_listing()','0f05f2e3266478380f21656ff3aadb27',2,1,0,0,0),
 ('market_private.is_suspended(bigint)','a4e65b3f5ff5cc18146b881c260faf83',1,0,0,0,0),
 ('market_private.log_listing()','cfd01c5fb2b377a677355e0492e76d26',4,0,0,0,0),
 ('market_private.log_suspension()','c921d4574bfc7e4244f6ddedd6d5acf0',4,0,0,0,0),
 ('private."stamp_profile-presence"()','31f07dd5bfbacc45d2658f0c3d902ac7',0,0,0,0,1),
 ('public.search_site(text,integer)','5a2b676e70f1230e086d53ad2a058bf7',2,0,0,0,0)
 ) as m(signature,source_hash,seller_refs,rules_refs,blocked_refs,blocker_refs,presence_refs)
 loop
  f:=to_regprocedure(r.signature);
  select to_jsonb(p)-'prosrc',p.prosrc into strict before_meta,src from pg_proc p where oid=f and proowner=current_user::regrole and md5(prosrc)=r.source_hash;
  target:=src;definition:=pg_get_functiondef(f);
  for m in select * from (values ('seller_vatra_id','seller_member-id',r.seller_refs),('rules_accepted_at','rules_accepted-at',r.rules_refs),('blocked_vatra_id','blocked_member-id',r.blocked_refs),('blocker_vatra_id','blocker_member-id',r.blocker_refs),('last_seen_at','last_seen-at',r.presence_refs)) x(old_name,new_name,refs)
  loop
   if (length(src)-length(replace(src,m.old_name,'')))/length(m.old_name)<>m.refs then raise exception 'Unexpected routine reference count'; end if;
   target:=replace(target,m.old_name,quote_ident(m.new_name));
   definition:=replace(definition,m.old_name,quote_ident(m.new_name));
  end loop;
  execute definition;
  select to_jsonb(p)-'prosrc',p.prosrc into strict after_meta,src from pg_proc p where oid=f;
  if before_meta is distinct from after_meta or target is distinct from src then raise exception 'Unexpected routine change'; end if;
 end loop;
 if changed<>8 or exists(select 1 from pg_proc where prosrc ~ '(seller_vatra_id|rules_accepted_at|blocked_vatra_id|blocker_vatra_id|last_seen_at)') then raise exception 'Incomplete batch'; end if;
end
$batch$;
notify pgrst,'reload schema';


-- STAGED CANDIDATE ONLY. 30 fields in 20 relations, 19 routine bodies.
-- Requires the eight-column migration, independent synthetic regression, and coordinated client/Realtime release.
-- No production execution; preserve original public RPC return keys and legacy compatibility views.
set local lock_timeout='3s';
set local statement_timeout='60s';
set local search_path=pg_catalog;
do $batch$
declare r record; e jsonb; t oid; f oid; before_meta jsonb; after_meta jsonb; before_deps jsonb; after_deps jsonb; src text; target text; def text; acl text; changed int:=0; routines_changed int:=0; cron_ref boolean;
begin
 if exists(select 1 from pg_attribute a join pg_class c on c.oid=a.attrelid where c.relnamespace='public'::regnamespace and c.relname in ('marketplace_cases','marketplace_listings','marketplace_moderation-history','marketplace_suspensions','member_blocks','profile_presence') and a.attname in ('seller_vatra_id','rules_accepted_at','blocked_vatra_id','blocker_vatra_id','last_seen_at') and not a.attisdropped) then raise exception 'Preceding batch not applied'; end if;
 lock table public."album_photos",public."avatar_comments",public."avatar_likes",public."avatar_photo-descriptions",public."avatar_photo-tags",public."community_follows",public."community_posts",public."feed_posts",public."member_notifications",public."photo_album-comments",public."photo_albums",public."post_comments",public."post_saves",public."profile_gifts",public."profile_reports",public."scheduled_feed-posts",public."stories",public."story_reactions",public."story_views" in access exclusive mode;
 if (select count(*) from pg_proc where prosrc ~ '\m(owner_vatra_id|author_vatra_id|tagged_vatra_id|show_in_photos|member_vatra_id|shared_post_id|shared_post_kind|parent_comment_id|actor_vatra_id|avatar_owner_vatra_id|recipient_vatra_id|album_photo_id|target_vatra_id|reactor_vatra_id|viewer_vatra_id)\M')<>19 then raise exception 'Routine inventory drift'; end if;
 for r in select * from (values
 ('album_photos','r','owner_vatra_id','owner_member-id','bigint',3,true,false,'','',12,'',false),
 ('avatar_comments','r','owner_vatra_id','owner_member-id','bigint',2,true,false,'','',7,'',false),
 ('avatar_comments','r','author_vatra_id','author_member-id','bigint',7,true,false,'','',4,'',false),
 ('avatar_likes','r','owner_vatra_id','owner_member-id','bigint',1,true,false,'','',7,'',false),
 ('avatar_photo-descriptions','r','owner_vatra_id','owner_member-id','bigint',1,true,false,'','',10,'',false),
 ('avatar_photo-tags','r','owner_vatra_id','owner_member-id','bigint',2,true,false,'','',9,'',false),
 ('avatar_photo-tags','r','tagged_vatra_id','tagged_member-id','bigint',4,true,false,'','',7,'',false),
 ('community_follows','r','member_vatra_id','member_id','bigint',2,true,false,'','',8,'',false),
 ('community_posts','r','author_vatra_id','author_member-id','bigint',3,true,false,'','',12,'',false),
 ('feed_posts','r','author_vatra_id','author_member-id','bigint',3,true,false,'','',18,'authenticated:INSERT:false,authenticated:SELECT:false',false),
 ('feed_posts','r','shared_post_kind','shared_post-kind','text',8,false,false,'','',3,'authenticated:INSERT:false,authenticated:SELECT:false',false),
 ('feed_posts','r','shared_post_id','shared_post-id','uuid',9,false,false,'','',8,'authenticated:INSERT:false,authenticated:SELECT:false',false),
 ('member_notifications','r','recipient_vatra_id','recipient_member-id','bigint',2,true,false,'','',8,'',true),
 ('member_notifications','r','actor_vatra_id','actor_member-id','bigint',3,true,false,'','',3,'',true),
 ('member_notifications','r','avatar_owner_vatra_id','avatar_owner-member-id','bigint',8,false,false,'','',0,'',true),
 ('photo_album-comments','r','author_vatra_id','author_member-id','bigint',4,true,false,'','',4,'',false),
 ('photo_album-summaries','v','owner_vatra_id','owner_member-id','bigint',2,false,false,'','',1,'',false),
 ('photo_album-summaries','v','show_in_photos','show_in-photos','boolean',7,false,false,'','',1,'',false),
 ('photo_albums','r','owner_vatra_id','owner_member-id','bigint',2,true,false,'','',16,'',false),
 ('photo_albums','r','show_in_photos','show_in-photos','boolean',7,true,true,'','',2,'',false),
 ('post_comments','r','author_vatra_id','author_member-id','bigint',5,true,false,'','',5,'',false),
 ('post_comments','r','parent_comment_id','parent_comment-id','uuid',9,false,false,'','',5,'',false),
 ('post_saves','r','owner_vatra_id','owner_member-id','bigint',1,true,false,'','',6,'',false),
 ('profile_gifts','r','recipient_vatra_id','recipient_member-id','bigint',2,true,false,'','',4,'',false),
 ('profile_reports','r','target_vatra_id','target_member-id','bigint',3,true,false,'','',8,'',false),
 ('profile_reports','r','album_photo_id','album_photo-id','uuid',13,false,false,'','',3,'',false),
 ('scheduled_feed-posts','r','author_vatra_id','author_member-id','bigint',3,true,false,'','',4,'',false),
 ('stories','r','author_vatra_id','author_member-id','bigint',2,true,false,'','',17,'',false),
 ('story_reactions','r','reactor_vatra_id','reactor_member-id','bigint',2,true,false,'','',8,'authenticated:INSERT:false',false),
 ('story_views','r','viewer_vatra_id','viewer_member-id','bigint',2,true,false,'','',6,'authenticated:INSERT:false',false)
 ) m(rel,kind,old_name,new_name,type_name,att_num,required,has_default,generated,identity,deps,expected_acl,realtime)
 loop
  t:=to_regclass(format('public.%I',r.rel));
  if not exists(select 1 from pg_class where oid=t and relkind::text=r.kind and relowner=current_user::regrole and (relkind='v' or relrowsecurity)) or (exists(select 1 from pg_publication_rel where prrelid=t)) is distinct from r.realtime or has_table_privilege('anon',t,'SELECT,INSERT,UPDATE,DELETE') then raise exception 'Unexpected exposure: %',r.rel; end if;
  select to_jsonb(a)-'attname' into strict before_meta from pg_attribute a where attrelid=t and attnum=r.att_num and attname=r.old_name and not attisdropped and format_type(atttypid,atttypmod)=r.type_name and attnotnull=r.required and atthasdef=r.has_default and attgenerated::text=r.generated and attidentity::text=r.identity;
  select coalesce(string_agg(pr.rolname||':'||x.privilege_type||':'||x.is_grantable::text,',' order by pr.rolname,x.privilege_type),'') into acl from pg_attribute a cross join lateral aclexplode(a.attacl) x join pg_roles pr on pr.oid=x.grantee where a.attrelid=t and a.attnum=r.att_num;
  if acl<>r.expected_acl or exists(select 1 from pg_attribute where attrelid=t and attname=r.new_name and not attisdropped) or (select count(*) from pg_depend where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=r.att_num)<>r.deps or exists(select 1 from pg_depend d where d.refclassid='pg_class'::regclass and d.refobjid=t and d.refobjsubid=r.att_num and d.classid not in ('pg_class'::regclass,'pg_constraint'::regclass,'pg_attrdef'::regclass,'pg_policy'::regclass,'pg_rewrite'::regclass,'pg_trigger'::regclass)) then raise exception 'Column drift: %.%',r.rel,r.old_name; end if;
  if to_regclass('cron.job') is not null then execute 'select exists(select 1 from cron.job where strpos(command,$1)>0)' into cron_ref using r.old_name; if cron_ref then raise exception 'Cron reference'; end if; end if;
  select coalesce(jsonb_agg(jsonb_build_object('dep',to_jsonb(d),'metadata',case d.classid when 'pg_class'::regclass then (select to_jsonb(i) from pg_index i where i.indexrelid=d.objid) when 'pg_constraint'::regclass then (select to_jsonb(c) from pg_constraint c where c.oid=d.objid) when 'pg_policy'::regclass then (select to_jsonb(p) from pg_policy p where p.oid=d.objid) when 'pg_attrdef'::regclass then (select to_jsonb(ad) from pg_attrdef ad where ad.oid=d.objid) when 'pg_rewrite'::regclass then (select to_jsonb(w) from pg_rewrite w where w.oid=d.objid) when 'pg_trigger'::regclass then (select to_jsonb(g) from pg_trigger g where g.oid=d.objid) end) order by d.classid,d.objid,d.objsubid,d.deptype),'[]'::jsonb) into before_deps from pg_depend d where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=r.att_num;
  execute format('alter %s public.%I rename column %I to %I',case when r.kind='v' then 'view' else 'table' end,r.rel,r.old_name,r.new_name);
  select to_jsonb(a)-'attname' into strict after_meta from pg_attribute a where attrelid=t and attnum=r.att_num and attname=r.new_name;
  select coalesce(jsonb_agg(jsonb_build_object('dep',to_jsonb(d),'metadata',case d.classid when 'pg_class'::regclass then (select to_jsonb(i) from pg_index i where i.indexrelid=d.objid) when 'pg_constraint'::regclass then (select to_jsonb(c) from pg_constraint c where c.oid=d.objid) when 'pg_policy'::regclass then (select to_jsonb(p) from pg_policy p where p.oid=d.objid) when 'pg_attrdef'::regclass then (select to_jsonb(ad) from pg_attrdef ad where ad.oid=d.objid) when 'pg_rewrite'::regclass then (select to_jsonb(w) from pg_rewrite w where w.oid=d.objid) when 'pg_trigger'::regclass then (select to_jsonb(g) from pg_trigger g where g.oid=d.objid) end) order by d.classid,d.objid,d.objsubid,d.deptype),'[]'::jsonb) into after_deps from pg_depend d where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=r.att_num;
  if before_meta is distinct from after_meta or before_deps is distinct from after_deps then raise exception 'Metadata changed: %.%',r.rel,r.old_name; end if;
  changed:=changed+1;
 end loop;
 for r in select * from (values
 ('admin_private."can_read-report-photo"(text,text)','9a0fb2aa9b0b448068f040784f1fed19','48c6bb70c1e706f3cb1edbaaa7f2f647','[["    (p_bucket=''post-images'' and to_jsonb(r)->>''post_id'' is not null and to_jsonb(r)->>''album_id'' is null and to_jsonb(r)->>''album_photo_id'' is null","    (p_bucket=''post-images'' and to_jsonb(r)->>''post_id'' is not null and to_jsonb(r)->>''album_id'' is null and to_jsonb(r)->>''album_photo-id'' is null",1],["     and p_path ~ (''^''||r.target_vatra_id::text||''/posts/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|png|webp)$''))","     and p_path ~ (''^''||r.\"target_member-id\"::text||''/posts/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|png|webp)$''))",1],["    (p_bucket=''album-photos'' and to_jsonb(r)->>''album_id'' is not null and to_jsonb(r)->>''album_photo_id'' is not null and to_jsonb(r)->>''post_id'' is null","    (p_bucket=''album-photos'' and to_jsonb(r)->>''album_id'' is not null and to_jsonb(r)->>''album_photo-id'' is not null and to_jsonb(r)->>''post_id'' is null",1],["     and p_path ~ (''^''||r.target_vatra_id::text||''/albums/''||(to_jsonb(r)->>''album_id'')||''/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|jpeg|png|webp)$''))","     and p_path ~ (''^''||r.\"target_member-id\"::text||''/albums/''||(to_jsonb(r)->>''album_id'')||''/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|jpeg|png|webp)$''))",1]]'::jsonb),
 ('admin_private.read_data(text,text,text,integer)','51a31008e44c9cb064da3ee6b71c2732','cb38395ef5fad30f9f7dc2e16ad94f9c','[["  select ''profile''::text source, pr.id::text id, pr.target_vatra_id target, a.vatra_id reporter,","  select ''profile''::text source, pr.id::text id, pr.\"target_member-id\" target, a.vatra_id reporter,",1],["   to_jsonb(pr)->>''post_id'' post_id,to_jsonb(pr)->>''album_id'' album_id,to_jsonb(pr)->>''album_photo_id'' album_photo_id,","   to_jsonb(pr)->>''post_id'' post_id,to_jsonb(pr)->>''album_id'' album_id,to_jsonb(pr)->>''album_photo-id'' album_photo_id,",1],["  left join public.photo_albums al on al.id::text=c.album_id and al.owner_vatra_id=c.target","  left join public.photo_albums al on al.id::text=c.album_id and al.\"owner_member-id\"=c.target",1],["  left join public.album_photos ap on ap.id::text=c.album_photo_id and ap.album_id=al.id and ap.owner_vatra_id=c.target and ap.media_path=c.photo_path","  left join public.album_photos ap on ap.id::text=c.album_photo_id and ap.album_id=al.id and ap.\"owner_member-id\"=c.target and ap.media_path=c.photo_path",1],[" select p.id::text,p.author_vatra_id::text target,"," select p.id::text,p.\"author_member-id\"::text target,",1],[" case when m.avatar_path ~ (''^''||p.author_vatra_id::text||''/avatar/[A-Za-z0-9_-]+[.](jpg|jpeg|png|webp)$'') then m.avatar_path end author_avatar_path,"," case when m.avatar_path ~ (''^''||p.\"author_member-id\"::text||''/avatar/[A-Za-z0-9_-]+[.](jpg|jpeg|png|webp)$'') then m.avatar_path end author_avatar_path,",1],[" p.media_kind,p.media_path,p.media_items,p.is_clip,p.shared_post_id::text,p.poll"," p.media_kind,p.media_path,p.media_items,p.is_clip,p.\"shared_post-id\"::text as shared_post_id,p.poll",1],[" from public.feed_posts p left join public.accounts a on a.vatra_id=p.author_vatra_id left join auth.users u on u.id=a.user_id left join public.public_profiles pr on pr.vatra_id=p.author_vatra_id left join public.profile_media m on m.vatra_id=p.author_vatra_id"," from public.feed_posts p left join public.accounts a on a.vatra_id=p.\"author_member-id\" left join auth.users u on u.id=a.user_id left join public.public_profiles pr on pr.vatra_id=p.\"author_member-id\" left join public.profile_media m on m.vatra_id=p.\"author_member-id\"",1],[" where p.visibility=''public''  and (q='''' or p.id::text=q or p.author_vatra_id::text=q or strpos(lower(concat_ws('' '',p.body,pr.display_name,u.raw_user_meta_data->>''first_name'',u.raw_user_meta_data->>''last_name'')),lower(q))>0)"," where p.visibility=''public''  and (q='''' or p.id::text=q or p.\"author_member-id\"::text=q or strpos(lower(concat_ws('' '',p.body,pr.display_name,u.raw_user_meta_data->>''first_name'',u.raw_user_meta_data->>''last_name'')),lower(q))>0)",1],[" select c.id::text,c.author_vatra_id::text target,"," select c.id::text,c.\"author_member-id\"::text target,",1],[" case when m.avatar_path ~ (''^''||c.author_vatra_id::text||''/avatar/[A-Za-z0-9_-]+[.](jpg|jpeg|png|webp)$'') then m.avatar_path end author_avatar_path,"," case when m.avatar_path ~ (''^''||c.\"author_member-id\"::text||''/avatar/[A-Za-z0-9_-]+[.](jpg|jpeg|png|webp)$'') then m.avatar_path end author_avatar_path,",1],[" from public.post_comments c join public.feed_posts p on p.id=c.\"person_post-id\" left join public.accounts a on a.vatra_id=c.author_vatra_id left join auth.users u on u.id=a.user_id left join public.public_profiles pr on pr.vatra_id=c.author_vatra_id left join public.profile_media m on m.vatra_id=c.author_vatra_id"," from public.post_comments c join public.feed_posts p on p.id=c.\"person_post-id\" left join public.accounts a on a.vatra_id=c.\"author_member-id\" left join auth.users u on u.id=a.user_id left join public.public_profiles pr on pr.vatra_id=c.\"author_member-id\" left join public.profile_media m on m.vatra_id=c.\"author_member-id\"",1],[" where p.visibility=''public'' and p.archived_at is null and (q='''' or c.id::text=q or c.author_vatra_id::text=q or strpos(lower(concat_ws('' '',c.body,pr.display_name,u.raw_user_meta_data->>''first_name'',u.raw_user_meta_data->>''last_name'')),lower(q))>0)"," where p.visibility=''public'' and p.archived_at is null and (q='''' or c.id::text=q or c.\"author_member-id\"::text=q or strpos(lower(concat_ws('' '',c.body,pr.display_name,u.raw_user_meta_data->>''first_name'',u.raw_user_meta_data->>''last_name'')),lower(q))>0)",1],[" when ''stories'' then select jsonb_agg(to_jsonb(x)) into result from (select id::text,author_vatra_id::text target,left(body,500) body,created_at,expires_at,case when expires_at>now() then ''active'' else ''expired'' end status from public.stories where visibility=''public'' and (q='''' or id::text=q or author_vatra_id::text=q) and (f='''' or f=''active'' and expires_at>now() or f=''expired'' and expires_at<=now()) order by created_at desc,id desc limit 51 offset o) x;"," when ''stories'' then select jsonb_agg(to_jsonb(x)) into result from (select id::text,\"author_member-id\"::text target,left(body,500) body,created_at,expires_at,case when expires_at>now() then ''active'' else ''expired'' end status from public.stories where visibility=''public'' and (q='''' or id::text=q or \"author_member-id\"::text=q) and (f='''' or f=''active'' and expires_at>now() or f=''expired'' and expires_at<=now()) order by created_at desc,id desc limit 51 offset o) x;",1]]'::jsonb),
 ('admin_private.verification_state()','80982b63d7fa93c99e79e1985d6756b5','73c789ace62451093f35e74803ba4534','[[" ''post'',exists(select 1 from public.feed_posts where author_id=a.user_id and author_vatra_id=a.vatra_id and visibility=''public'' and archived_at is null and shared_post_id is null and created_at>=now()-interval ''30 days'' and not is_clip),"," ''post'',exists(select 1 from public.feed_posts where author_id=a.user_id and \"author_member-id\"=a.vatra_id and visibility=''public'' and archived_at is null and \"shared_post-id\" is null and created_at>=now()-interval ''30 days'' and not is_clip),",1]]'::jsonb),
 ('internal."award_beta-member-gift"()','f70ef01a3f30bc399157ae24b61f47b9','7966189786c2d64720b942bc38ebba15','[["  insert into public.profile_gifts(recipient_vatra_id,gift_code,created_at)","  insert into public.profile_gifts(\"recipient_member-id\",gift_code,created_at)",1],["  on conflict(recipient_vatra_id,gift_code) do nothing;","  on conflict(\"recipient_member-id\",gift_code) do nothing;",1]]'::jsonb),
 ('internal."award_welcome-gift"()','09c35998ad1bae74921b2c7cc9c664e5','254e123ae7a312a22fc9bbc2552a0158','[[" insert into public.profile_gifts(recipient_vatra_id,gift_code,created_at)"," insert into public.profile_gifts(\"recipient_member-id\",gift_code,created_at)",1],[" on conflict (recipient_vatra_id,gift_code) do nothing;"," on conflict (\"recipient_member-id\",gift_code) do nothing;",1]]'::jsonb),
 ('private."emit_member-notification"()','8bac7efe8b62aa79dab5e0bf52abf34f','317346b2a53cd4f65437d7725fbba48b','[["   select p.author_vatra_id into v_recipient from public.feed_posts p where p.id=new.post_id;","   select p.\"author_member-id\" into v_recipient from public.feed_posts p where p.id=new.post_id;",1],["   select p.author_vatra_id into v_recipient from public.community_posts p where p.id=new.post_id;","   select p.\"author_member-id\" into v_recipient from public.community_posts p where p.id=new.post_id;",1],["  select c.author_vatra_id,c.id,c.post_id","  select c.\"author_member-id\",c.id,c.post_id",1],["  v_recipient:=new.owner_vatra_id;v_avatar_owner:=new.owner_vatra_id;","  v_recipient:=new.\"owner_member-id\";v_avatar_owner:=new.\"owner_member-id\";",1],["  v_event_key:=''avatar_like:''||new.owner_vatra_id||'':''||new.avatar_path||'':''||new.liker_id;","  v_event_key:=''avatar_like:''||new.\"owner_member-id\"||'':''||new.avatar_path||'':''||new.liker_id;",1],["  select c.author_vatra_id,c.id,c.owner_vatra_id","  select c.\"author_member-id\",c.id,c.\"owner_member-id\"",1],["  (recipient_vatra_id,actor_vatra_id,kind,target_kind,target_id,context_id,avatar_owner_vatra_id,event_key)","  (\"recipient_member-id\",\"actor_member-id\",kind,target_kind,target_id,context_id,\"avatar_owner-member-id\",event_key)",1],[" on conflict(recipient_vatra_id,event_key) do nothing;"," on conflict(\"recipient_member-id\",event_key) do nothing;",1]]'::jsonb),
 ('private."notify_friend-declined"()','7294aa6347dfb96bb2ff740c5ef98185','642edfcb7f76ef2f4da461243c5e4a1b','[["       WHERE recipient_vatra_id = OLD.recipient_id","       WHERE \"recipient_member-id\" = OLD.recipient_id",1],["         WHERE recipient_vatra_id = OLD.recipient_id","         WHERE \"recipient_member-id\" = OLD.recipient_id",1],["      (recipient_vatra_id, actor_vatra_id, kind, target_kind, target_id, event_key)","      (\"recipient_member-id\", \"actor_member-id\", kind, target_kind, target_id, event_key)",1],["    ON CONFLICT (recipient_vatra_id, event_key) DO NOTHING;","    ON CONFLICT (\"recipient_member-id\", event_key) DO NOTHING;",1]]'::jsonb),
 ('private."on_person-post-delete"()','7b2d74b792b4f06fc153dd665db6a01f','e7eb77262426471302006664ff577b99','[[" perform private.\"queue_post-media\"(old.author_vatra_id,''posts'',old.media_kind,old.media_path);"," perform private.\"queue_post-media\"(old.\"author_member-id\",''posts'',old.media_kind,old.media_path);",1],["  perform private.\"queue_post-media\"(old.author_vatra_id,''posts'',item->>''media_kind'',item->>''media_path'');","  perform private.\"queue_post-media\"(old.\"author_member-id\",''posts'',item->>''media_kind'',item->>''media_path'');",1],["   perform private.\"queue_post-media\"(old.author_vatra_id,''posts'',''image'',item->>''preview_path'');","   perform private.\"queue_post-media\"(old.\"author_member-id\",''posts'',''image'',item->>''preview_path'');",1]]'::jsonb),
 ('private."on_post-comment-delete"()','508a9eca93b772504edecd59d2a4d807','5b565af257e8e91c0b21e344c5a9d173','[["  perform private.\"queue_post-media\"(old.author_vatra_id,''comments'',old.media_kind,old.media_path);","  perform private.\"queue_post-media\"(old.\"author_member-id\",''comments'',old.media_kind,old.media_path);",1]]'::jsonb),
 ('private."validate_comment-reply"()','a13bed39a2a7ade2b7e601de6b0da090','934a2e48763dfcf1a2208151ac261d6c','[["  if new.parent_comment_id is not null then","  if new.\"parent_comment-id\" is not null then",1],["    if new.parent_comment_id=new.id or not exists (","    if new.\"parent_comment-id\"=new.id or not exists (",1],["      where parent.id=new.parent_comment_id","      where parent.id=new.\"parent_comment-id\"",1],["        and parent.parent_comment_id is null","        and parent.\"parent_comment-id\" is null",1]]'::jsonb),
 ('public."album_photo-preserve-source"()','a669e3c46b9e106bdcfe1f987126cde7','262644d628af716ad350dfdeb7a3de6c','[[" if (new.id,new.owner_vatra_id,new.media_path,new.created_at)"," if (new.id,new.\"owner_member-id\",new.media_path,new.created_at)",1],["    is distinct from (old.id,old.owner_vatra_id,old.media_path,old.created_at) then","    is distinct from (old.id,old.\"owner_member-id\",old.media_path,old.created_at) then",1],["   where a.id=old.album_id and a.owner_vatra_id=old.owner_vatra_id;","   where a.id=old.album_id and a.\"owner_member-id\"=old.\"owner_member-id\";",1],["   where a.id=new.album_id and a.owner_vatra_id=new.owner_vatra_id;","   where a.id=new.album_id and a.\"owner_member-id\"=new.\"owner_member-id\";",1]]'::jsonb),
 ('public."avatar_comment-page"(bigint,text,text,integer,integer)','1d24a60d2c74ef239013dcef62b1e3b2','404d8f77e7368e81de21bd6bfa3b022a','[[" SELECT c.id,c.author_vatra_id,c.body,c.created_at,c.moderation_status,"," SELECT c.id,c.\"author_member-id\",c.body,c.created_at,c.moderation_status,",1],[" WHERE c.owner_vatra_id=p_owner AND c.avatar_path=p_avatar_path"," WHERE c.\"owner_member-id\"=p_owner AND c.avatar_path=p_avatar_path",1],["    AND ((f.requester_id=a.vatra_id AND f.recipient_id=c.author_vatra_id)","    AND ((f.requester_id=a.vatra_id AND f.recipient_id=c.\"author_member-id\")",1],["     OR (f.recipient_id=a.vatra_id AND f.requester_id=c.author_vatra_id))","     OR (f.recipient_id=a.vatra_id AND f.requester_id=c.\"author_member-id\"))",1]]'::jsonb),
 ('public."avatar_description-preserve-source"()','0920f3184cce53407d87cbd85a7589c6','59ec6d5b53fc72002a02f963530f3af1','[[" if (new.owner_vatra_id,new.avatar_path) is distinct from (old.owner_vatra_id,old.avatar_path) then"," if (new.\"owner_member-id\",new.avatar_path) is distinct from (old.\"owner_member-id\",old.avatar_path) then",1]]'::jsonb),
 ('public.comment_page(text,uuid,text,integer,integer)','c9215768265ac76d0b1837aa93aaeab3','98a6fa4317d74ff550a60380cf032acb','[[" select c.id,c.author_vatra_id,c.body,c.created_at,c.moderation_status,"," select c.id,c.\"author_member-id\",c.body,c.created_at,c.moderation_status,",1],["  and c.parent_comment_id is null","  and c.\"parent_comment-id\" is null",1],["    and ((f.requester_id=a.vatra_id and f.recipient_id=c.author_vatra_id)","    and ((f.requester_id=a.vatra_id and f.recipient_id=c.\"author_member-id\")",1],["     or (f.recipient_id=a.vatra_id and f.requester_id=c.author_vatra_id))","     or (f.recipient_id=a.vatra_id and f.requester_id=c.\"author_member-id\"))",1]]'::jsonb),
 ('public."comment_reply-counts"(text,uuid,uuid[])','5bc22cad7c1d06743403dcfc18816620','bbce47f39320200bd39715112e556f78','[["  SELECT c.parent_comment_id AS parent_id, count(*)::bigint AS reply_count","  SELECT c.\"parent_comment-id\" AS parent_id, count(*)::bigint AS reply_count",1],["    AND c.parent_comment_id = ANY(p_parents)","    AND c.\"parent_comment-id\" = ANY(p_parents)",1],["  GROUP BY c.parent_comment_id","  GROUP BY c.\"parent_comment-id\"",1]]'::jsonb),
 ('public."comment_thread-page"(text,uuid,text,integer,integer,uuid)','c4c21f1c77e8625c3a6dcbaab798269b','0c4f576cb3d0cd9126ad9ef4ff4defd0','[[" SELECT c.id,c.author_vatra_id,c.body,c.created_at,c.moderation_status,"," SELECT c.id,c.\"author_member-id\",c.body,c.created_at,c.moderation_status,",1],["  comment_likes.likes,c.parent_comment_id,c.media_kind,c.media_path","  comment_likes.likes,c.\"parent_comment-id\",c.media_kind,c.media_path",1],["  AND ((p_parent IS NULL AND c.parent_comment_id IS NULL)","  AND ((p_parent IS NULL AND c.\"parent_comment-id\" IS NULL)",1],["    OR (p_parent IS NOT NULL AND c.parent_comment_id = p_parent))","    OR (p_parent IS NOT NULL AND c.\"parent_comment-id\" = p_parent))",1],["    AND c.author_vatra_id IN (SELECT friend_id FROM friend_ids)","    AND c.\"author_member-id\" IN (SELECT friend_id FROM friend_ids)",1]]'::jsonb),
 ('public."post_engagement-page"(jsonb)','cf3fa2b3b7788fd0333283ae33c0746f','f97ae7d76a454c9752e137ca1ce92463','[["  select f.shared_post_kind as post_kind,f.shared_post_id as post_id,count(*)::bigint as n","  select f.\"shared_post-kind\" as post_kind,f.\"shared_post-id\" as post_id,count(*)::bigint as n",1],["  join visible p on p.post_kind=f.shared_post_kind and p.post_id=f.shared_post_id","  join visible p on p.post_kind=f.\"shared_post-kind\" and p.post_id=f.\"shared_post-id\"",1],["  group by f.shared_post_kind,f.shared_post_id","  group by f.\"shared_post-kind\",f.\"shared_post-id\"",1],["  where s.owner_vatra_id in (","  where s.\"owner_member-id\" in (",1]]'::jsonb),
 ('public."scheduled_post-guard"()','4e44fb97c074d3c7e3894ca168d6b17b','3f2c755c356553ce1e7da1f4e99b3f5e','[["    OR NEW.author_vatra_id IS DISTINCT FROM OLD.author_vatra_id","    OR NEW.\"author_member-id\" IS DISTINCT FROM OLD.\"author_member-id\"",1]]'::jsonb),
 ('scheduler."publish_due-posts"()','286e305640d6e15940a97a6707bf9bff','e9383f79a3370ab265d249c756faf02e','[["     WHERE a.user_id=queued.author_id AND a.vatra_id=queued.author_vatra_id","     WHERE a.user_id=queued.author_id AND a.vatra_id=queued.\"author_member-id\"",1],["    SELECT 1 FROM public.account_states s WHERE s.vatra_id=queued.author_vatra_id","    SELECT 1 FROM public.account_states s WHERE s.vatra_id=queued.\"author_member-id\"",1],["   INSERT INTO public.feed_posts(author_id,author_vatra_id,body,visibility,media_items,poll)","   INSERT INTO public.feed_posts(author_id,\"author_member-id\",body,visibility,media_items,poll)",1],["    VALUES(queued.author_id,queued.author_vatra_id,queued.body,queued.visibility,queued.media_items,queued.poll)","    VALUES(queued.author_id,queued.\"author_member-id\",queued.body,queued.visibility,queued.media_items,queued.poll)",1]]'::jsonb)
 ) m(signature,source_hash,target_hash,edits)
 loop
  f:=to_regprocedure(r.signature);
  select to_jsonb(p)-'prosrc',p.prosrc into strict before_meta,src from pg_proc p where oid=f and proowner=current_user::regrole and md5(prosrc)=r.source_hash;
  target:=src;def:=pg_get_functiondef(f);
  for e in select value from jsonb_array_elements(r.edits) loop
   if (select count(*) from unnest(string_to_array(target,E'\n')) x(line) where line=e->>0)<>(e->>2)::int then raise exception 'Unexpected source line: %',r.signature; end if;
   target:=array_to_string(array(select case when line=e->>0 then e->>1 else line end from unnest(string_to_array(target,E'\n')) with ordinality x(line,position) order by position),E'\n');
  end loop;
  if md5(target)<>r.target_hash or (length(def)-length(replace(def,src,'')))/length(src)<>1 then raise exception 'Unexpected function definition: %',r.signature; end if;
  execute replace(def,src,target);
  select to_jsonb(p)-'prosrc',p.prosrc into strict after_meta,src from pg_proc p where oid=f;
  if before_meta is distinct from after_meta or target is distinct from src then raise exception 'Unexpected routine change: %',r.signature; end if;
  routines_changed:=routines_changed+1;
 end loop;
 if changed<>30 or routines_changed<>19 then raise exception 'Incomplete batch'; end if;
end
$batch$;
notify pgrst,'reload schema';


-- STAGED CANDIDATE ONLY: 13 numeric member ID fields, 27 routine bodies.
-- Requires previous eight- and thirty-column migrations and isolated regression.
-- Preserve guest grants, original RPC result keys, legacy view and auth UUIDs.
set local lock_timeout='3s';
set local statement_timeout='60s';
set local search_path=pg_catalog;
do $identity$
declare r record; t oid; f oid; before_meta jsonb; after_meta jsonb; before_deps jsonb; after_deps jsonb; src text; target text; def text; acl text; changed int:=0; routines_changed int:=0; cron_ref boolean;
begin
 if exists(select 1 from (values ('album_photos','owner_member-id'),('avatar_comments','owner_member-id'),('avatar_comments','author_member-id'),('avatar_likes','owner_member-id'),('avatar_photo-descriptions','owner_member-id'),('avatar_photo-tags','owner_member-id'),('avatar_photo-tags','tagged_member-id'),('community_follows','member_id'),('community_posts','author_member-id'),('feed_posts','author_member-id'),('feed_posts','shared_post-kind'),('feed_posts','shared_post-id'),('member_notifications','recipient_member-id'),('member_notifications','actor_member-id'),('member_notifications','avatar_owner-member-id'),('photo_album-comments','author_member-id'),('photo_album-summaries','owner_member-id'),('photo_album-summaries','show_in-photos'),('photo_albums','owner_member-id'),('photo_albums','show_in-photos'),('post_comments','author_member-id'),('post_comments','parent_comment-id'),('post_saves','owner_member-id'),('profile_gifts','recipient_member-id'),('profile_reports','target_member-id'),('profile_reports','album_photo-id'),('scheduled_feed-posts','author_member-id'),('stories','author_member-id'),('story_reactions','reactor_member-id'),('story_views','viewer_member-id')) v(rel,col) where not exists(select 1 from pg_attribute a where a.attrelid=to_regclass(format('public.%I',v.rel)) and a.attname=v.col and not a.attisdropped)) then raise exception 'Preceding content batch not applied'; end if;
 lock table "admin_private"."account_restrictions","public"."account_states","public"."accounts","public"."member_directory","public"."onboarding_done","public"."profile_details","public"."profile_media","public"."profile_preferences","public"."profile_presence","public"."public_profiles","public"."verification_requests","public"."verified_accounts" in access exclusive mode;
 if (select count(*) from pg_proc where prosrc ~ '\mvatra_id\M')<>27 then raise exception 'Routine inventory drift'; end if;
 for r in select * from (values
 ('admin_private','account_restrictions','r','bigint',1,true,false,'','',2,'','','',''),
 ('public','account_states','r','bigint',1,true,false,'','',7,'','','',''),
 ('public','accounts','r','bigint',2,true,false,'','',128,'authenticated:SELECT:false','','',''),
 ('public','member_directory','r','bigint',1,true,false,'','',26,'anon:SELECT:false,authenticated:SELECT:false','','SELECT','SELECT'),
 ('public','onboarding_done','r','bigint',1,true,false,'','',4,'authenticated:INSERT:false,authenticated:SELECT:false','','',''),
 ('public','post_poll-voters','v','bigint',3,false,false,'','',1,'','{security_invoker=true}','',''),
 ('public','profile_details','r','bigint',1,true,false,'','',9,'','','',''),
 ('public','profile_media','r','bigint',1,true,false,'','',11,'','','',''),
 ('public','profile_preferences','r','bigint',1,true,false,'','',17,'','','',''),
 ('public','profile_presence','r','bigint',1,true,false,'','',8,'authenticated:INSERT:false','','',''),
 ('public','public_profiles','r','bigint',1,true,false,'','',7,'anon:SELECT:false','','','SELECT'),
 ('public','verification_requests','r','bigint',1,true,false,'','',2,'','','',''),
 ('public','verified_accounts','r','bigint',1,true,false,'','',2,'','','','')
 ) m(schema_name,rel,kind,type_name,att_num,required,has_default,generated,identity,deps,expected_acl,options,anon_table,anon_column)
 loop
  t:=to_regclass(format('%I.%I',r.schema_name,r.rel));
  if not exists(select 1 from pg_class where oid=t and relkind::text=r.kind and relowner=current_user::regrole and (relkind='v' or relrowsecurity) and coalesce(reloptions::text,'')=r.options) or exists(select 1 from pg_publication_rel where prrelid=t) then raise exception 'Unexpected relation: %',r.rel; end if;
  if coalesce(array_to_string(array(select x from unnest(array['SELECT','INSERT','UPDATE','DELETE']) x where has_table_privilege('anon',t,x)),','),'') is distinct from r.anon_table or coalesce(array_to_string(array(select x from unnest(array['SELECT','INSERT','UPDATE']) x where has_column_privilege('anon',t,r.att_num::smallint,x)),','),'') is distinct from r.anon_column then raise exception 'Guest access drift: %',r.rel; end if;
  select to_jsonb(a)-'attname' into strict before_meta from pg_attribute a where attrelid=t and attnum=r.att_num and attname='vatra_id' and not attisdropped and format_type(atttypid,atttypmod)=r.type_name and attnotnull=r.required and atthasdef=r.has_default and attgenerated::text=r.generated and attidentity::text=r.identity;
  select coalesce(string_agg(pr.rolname||':'||x.privilege_type||':'||x.is_grantable::text,',' order by pr.rolname,x.privilege_type),'') into acl from pg_attribute a cross join lateral aclexplode(a.attacl) x join pg_roles pr on pr.oid=x.grantee where a.attrelid=t and a.attnum=r.att_num;
  if acl<>r.expected_acl or exists(select 1 from pg_attribute where attrelid=t and attname='member_id' and not attisdropped) or (select count(*) from pg_depend where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=r.att_num)<>r.deps or exists(select 1 from pg_depend d where d.refclassid='pg_class'::regclass and d.refobjid=t and d.refobjsubid=r.att_num and d.classid not in ('pg_class'::regclass,'pg_constraint'::regclass,'pg_policy'::regclass,'pg_rewrite'::regclass)) then raise exception 'Column drift: %',r.rel; end if;
  if to_regclass('cron.job') is not null then execute 'select exists(select 1 from cron.job where command ~ ''\mvatra_id\M'')' into cron_ref; if cron_ref then raise exception 'Cron reference'; end if; end if;
  select coalesce(jsonb_agg(jsonb_build_object('dep',to_jsonb(d),'metadata',case d.classid when 'pg_class'::regclass then (select to_jsonb(i) from pg_index i where i.indexrelid=d.objid) when 'pg_constraint'::regclass then (select to_jsonb(c) from pg_constraint c where c.oid=d.objid) when 'pg_policy'::regclass then (select to_jsonb(p) from pg_policy p where p.oid=d.objid) when 'pg_attrdef'::regclass then (select to_jsonb(ad) from pg_attrdef ad where ad.oid=d.objid) when 'pg_rewrite'::regclass then (select to_jsonb(w) from pg_rewrite w where w.oid=d.objid) when 'pg_trigger'::regclass then (select to_jsonb(g) from pg_trigger g where g.oid=d.objid) end) order by d.classid,d.objid,d.objsubid,d.deptype),'[]'::jsonb) into before_deps from pg_depend d where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=r.att_num;
  execute format('alter %s %I.%I rename column vatra_id to member_id',case when r.kind='v' then 'view' else 'table' end,r.schema_name,r.rel);
  select to_jsonb(a)-'attname' into strict after_meta from pg_attribute a where attrelid=t and attnum=r.att_num and attname='member_id';
  select coalesce(jsonb_agg(jsonb_build_object('dep',to_jsonb(d),'metadata',case d.classid when 'pg_class'::regclass then (select to_jsonb(i) from pg_index i where i.indexrelid=d.objid) when 'pg_constraint'::regclass then (select to_jsonb(c) from pg_constraint c where c.oid=d.objid) when 'pg_policy'::regclass then (select to_jsonb(p) from pg_policy p where p.oid=d.objid) when 'pg_attrdef'::regclass then (select to_jsonb(ad) from pg_attrdef ad where ad.oid=d.objid) when 'pg_rewrite'::regclass then (select to_jsonb(w) from pg_rewrite w where w.oid=d.objid) when 'pg_trigger'::regclass then (select to_jsonb(g) from pg_trigger g where g.oid=d.objid) end) order by d.classid,d.objid,d.objsubid,d.deptype),'[]'::jsonb) into after_deps from pg_depend d where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=r.att_num;
  if before_meta is distinct from after_meta or before_deps is distinct from after_deps then raise exception 'Metadata changed: %',r.rel; end if;
  changed:=changed+1;
 end loop;
 for r in select * from (values
 ('admin_private.mutate(text,text,text,text)','0f9d1cd59572203a4933aba30c61607f','07bb50c8409add432bf5a0999f4652f8',13,'plain'),
 ('admin_private.my_restriction()','890474e48c415222068a4dcb55f3a707','d0ef2b1fab0f71d6027de9fee178fa54',2,'plain'),
 ('admin_private.read_data(text,text,text,integer)','cb38395ef5fad30f9f7dc2e16ad94f9c','8d23a3d509b9cb695588a84fe6f2aabe',36,'plain'),
 ('admin_private.verification_state()','73c789ace62451093f35e74803ba4534','2ed7a74f355ba489a19a6ad42ff8228b',12,'plain'),
 ('admin_private.verification_submit(text)','5aaa8693f8b27aee6a74365693ae526d','45124434884f0d593ae9c37d39e9917d',3,'plain'),
 ('guest_private.active_member(bigint)','8273c7c81f923dc459f54db74f1f5827','0adbbada531261406560f0bd51a1df49',2,'guest-active'),
 ('guest_private.public_name(bigint)','6378a9aa4595fe21dc3f0dcd56571c1d','ecef5a666e57a5d612e31d823746fa92',1,'guest-name'),
 ('internal."award_beta-member-gift"()','7966189786c2d64720b942bc38ebba15','d539acf8867489687c97fa55bb35aee0',1,'plain'),
 ('internal."award_welcome-gift"()','254e123ae7a312a22fc9bbc2552a0158','6ab2eb60c27a22804c1bc35e446df427',1,'plain'),
 ('private."assign_member-id"()','9014c6a85d34bcf1dfc7ef0fee1341ed','a1e5c2f6379bb7d878345fb0646c3644',2,'plain'),
 ('private."emit_member-notification"()','317346b2a53cd4f65437d7725fbba48b','f300475c22ee5e8f8fb6c8382ba95df4',4,'plain'),
 ('private."notify_friend-declined"()','642edfcb7f76ef2f4da461243c5e4a1b','9b8fbad24c593acea799fbac77ed10f0',1,'plain'),
 ('private."publish_registered-vatra-name"()','ed86f2e56da02765ea62f14c3e504e19','6289928711c3468877c687b2d83de05b',5,'plain'),
 ('private."record_deleted-account"()','d1a029116342f2eabb7973fffea26a6b','589d93c773fad5250a332425b513713a',3,'plain'),
 ('private."stamp_profile-presence"()','88b3c7ecec73d3ceb404682bf1bdaf1e','bb13d74d0db68f7d2753dd25a6669f61',2,'plain'),
 ('private."sync_account-state"()','c8e6f6bbd995ae8f5f914571be93d2e7','9407b5407ce770ba52813ff2beb80729',6,'plain'),
 ('private."sync_public-post-liker"()','bd13a1b5f6bfd69774bfc3a59fe2006f','0e02b863adaa045c53cc0e99cf57c98d',2,'plain'),
 ('public."avatar_comment-page"(bigint,text,text,integer,integer)','404d8f77e7368e81de21bd6bfa3b022a','7ab48308f0676b46755cb9a60b1bd52b',2,'plain'),
 ('public.comment_page(text,uuid,text,integer,integer)','98a6fa4317d74ff550a60380cf032acb','83cad6b077667fdec481560657808502',2,'plain'),
 ('public."comment_thread-page"(text,uuid,text,integer,integer,uuid)','0c4f576cb3d0cd9126ad9ef4ff4defd0','92e504b730d6aaed919059301957e1b5',3,'plain'),
 ('public."has_block-between"(bigint)','dab1c9369cacfbea2c0d587661a01250','23b6201a1cfec123106157a83d90de18',2,'plain'),
 ('public."post_engagement-page"(jsonb)','f97ae7d76a454c9752e137ca1ce92463','1bba3c2eddb2ad41ad152d1ab1f889bb',1,'plain'),
 ('public.search_site(text,integer)','cec861b5d186b965b050ebcb2b5c8975','02c1b14dd1453cd8b504617871aa50ce',8,'search'),
 ('public.validate_vote()','1ba67fbec233e4d3d4357d16a3ba815d','187172078210b0751200740141a456f1',1,'plain'),
 ('restriction_private.read_notice(text,text)','ecd4eaa63fdca4a61c45121d0cab23d7','1d37d127d19710aed1df218a599a4b90',11,'plain'),
 ('scheduler."publish_due-posts"()','e9383f79a3370ab265d249c756faf02e','824d54d699635f5fe44ef99642202e75',2,'plain'),
 ('security_private.allowed()','d6fe9a935ab148e0d85043e54fa7996c','f0cdee401a0ac00c3cc434dc8beb810d',2,'plain')
 ) m(signature,source_hash,target_hash,refs,mode)
 loop
  f:=to_regprocedure(r.signature);
  select to_jsonb(p)-'prosrc',p.prosrc into strict before_meta,src from pg_proc p where oid=f and proowner=current_user::regrole and md5(prosrc)=r.source_hash;
  if regexp_count(src,'\mvatra_id\M')<>r.refs then raise exception 'Reference count drift: %',r.signature; end if;
  target:=regexp_replace(src,'\mvatra_id\M','member_id','g');
  if r.mode='guest-active' then
   target:=replace(replace(target,'d.member_id=member_id','d.member_id=$1'),'s.member_id=member_id','s.member_id=$1');
  elsif r.mode='guest-name' then
   target:=replace(replace(target,'guest_private.active_member(member_id)','guest_private.active_member($1)'),'p.member_id=member_id','p.member_id=$1');
  elsif r.mode='search' then
   target:=replace(target,'p.member_id::text as member_id','p.member_id::text as vatra_id');
  end if;
  if regexp_count(target,'\mvatra_id\M')<>(case when r.mode='search' then 1 else 0 end) then raise exception 'Unexpected legacy reference: %',r.signature; end if;
  def:=pg_get_functiondef(f);
  if md5(target)<>r.target_hash or (length(def)-length(replace(def,src,'')))/length(src)<>1 then raise exception 'Unexpected definition: %',r.signature; end if;
  execute replace(def,src,target);
  select to_jsonb(p)-'prosrc',p.prosrc into strict after_meta,src from pg_proc p where oid=f;
  if before_meta is distinct from after_meta or target is distinct from src then raise exception 'Unexpected routine change: %',r.signature; end if;
  routines_changed:=routines_changed+1;
 end loop;
 if changed<>13 or routines_changed<>27 then raise exception 'Incomplete identity batch'; end if;
end
$identity$;
notify pgrst,'reload schema';

commit;