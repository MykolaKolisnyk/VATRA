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
