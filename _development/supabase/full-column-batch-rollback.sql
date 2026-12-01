-- CANDIDATE ONLY: all 51 column changes, all 41 distinct routine bodies.
-- Run in ONE explicit transaction, only after all three forward batches committed.
-- Exact captured original bodies and expected canonical hashes; no row changes.
-- Any schema or source drift aborts the entire rollback. No CASCADE or grants.
set local lock_timeout='3s';
set local statement_timeout='60s';
set local search_path=pg_catalog;
do $rollback_all$
declare r record; t oid; f oid; a smallint; kind "char"; before_meta jsonb; after_meta jsonb; deps_before jsonb; deps_after jsonb; src text; definition text; changed int:=0; routines_changed int:=0;
begin
 create temporary table vatra_rollback_columns(schema_name text, relation_name text, old_name text, new_name text, primary key(schema_name,relation_name,old_name)) on commit drop;
 insert into vatra_rollback_columns values
 ('admin_private','account_restrictions','vatra_id','member_id'),
 ('public','account_states','vatra_id','member_id'),
 ('public','accounts','vatra_id','member_id'),
 ('public','member_directory','vatra_id','member_id'),
 ('public','onboarding_done','vatra_id','member_id'),
 ('public','post_poll-voters','vatra_id','member_id'),
 ('public','profile_details','vatra_id','member_id'),
 ('public','profile_media','vatra_id','member_id'),
 ('public','profile_preferences','vatra_id','member_id'),
 ('public','profile_presence','vatra_id','member_id'),
 ('public','public_profiles','vatra_id','member_id'),
 ('public','verification_requests','vatra_id','member_id'),
 ('public','verified_accounts','vatra_id','member_id'),
 ('public','album_photos','owner_vatra_id','owner_member-id'),
 ('public','avatar_comments','author_vatra_id','author_member-id'),
 ('public','avatar_comments','owner_vatra_id','owner_member-id'),
 ('public','avatar_likes','owner_vatra_id','owner_member-id'),
 ('public','avatar_photo-descriptions','owner_vatra_id','owner_member-id'),
 ('public','avatar_photo-tags','owner_vatra_id','owner_member-id'),
 ('public','avatar_photo-tags','tagged_vatra_id','tagged_member-id'),
 ('public','photo_album-comments','author_vatra_id','author_member-id'),
 ('public','photo_album-summaries','owner_vatra_id','owner_member-id'),
 ('public','photo_album-summaries','show_in_photos','show_in-photos'),
 ('public','photo_albums','owner_vatra_id','owner_member-id'),
 ('public','photo_albums','show_in_photos','show_in-photos'),
 ('public','community_follows','member_vatra_id','member_id'),
 ('public','community_posts','author_vatra_id','author_member-id'),
 ('public','feed_posts','author_vatra_id','author_member-id'),
 ('public','feed_posts','shared_post_id','shared_post-id'),
 ('public','feed_posts','shared_post_kind','shared_post-kind'),
 ('public','post_comments','author_vatra_id','author_member-id'),
 ('public','post_comments','parent_comment_id','parent_comment-id'),
 ('public','post_saves','owner_vatra_id','owner_member-id'),
 ('public','scheduled_feed-posts','author_vatra_id','author_member-id'),
 ('public','marketplace_cases','seller_vatra_id','seller_member-id'),
 ('public','marketplace_listings','rules_accepted_at','rules_accepted-at'),
 ('public','marketplace_listings','seller_vatra_id','seller_member-id'),
 ('public','marketplace_moderation-history','seller_vatra_id','seller_member-id'),
 ('public','marketplace_suspensions','seller_vatra_id','seller_member-id'),
 ('public','member_blocks','blocked_vatra_id','blocked_member-id'),
 ('public','member_blocks','blocker_vatra_id','blocker_member-id'),
 ('public','member_notifications','actor_vatra_id','actor_member-id'),
 ('public','member_notifications','avatar_owner_vatra_id','avatar_owner-member-id'),
 ('public','member_notifications','recipient_vatra_id','recipient_member-id'),
 ('public','profile_gifts','recipient_vatra_id','recipient_member-id'),
 ('public','profile_presence','last_seen_at','last_seen-at'),
 ('public','profile_reports','album_photo_id','album_photo-id'),
 ('public','profile_reports','target_vatra_id','target_member-id'),
 ('public','stories','author_vatra_id','author_member-id'),
 ('public','story_reactions','reactor_vatra_id','reactor_member-id'),
 ('public','story_views','viewer_vatra_id','viewer_member-id');
 create temporary table vatra_rollback_routines(signature text primary key, original_hash text, canonical_hash text, original_body text) on commit drop;
 insert into vatra_rollback_routines values
 ('public."has_block-between"(bigint)','4796e0ff36ff9a353f34df25ce6f1c42','23b6201a1cfec123106157a83d90de18',$vatra_original$
  select exists(
   select 1 from public.member_blocks b
    join public.accounts a on a.user_id=(select auth.uid())
   where (b.blocker_vatra_id=a.vatra_id and b.blocked_vatra_id=other_vatra_id)
      or (b.blocker_vatra_id=other_vatra_id and b.blocked_vatra_id=a.vatra_id)
  );
 $vatra_original$),
 ('admin_private.mutate(text,text,text,text)','d6bbb707360b28b6372abd68bf67f02b','07bb50c8409add432bf5a0999f4652f8',$vatra_original$
declare r text; target_user uuid; vid bigint; uid uuid; old_data jsonb; new_data jsonb; n integer; until_at timestamptz; ban_reason text; ban_description text; why text:=btrim(coalesce(p_reason,''));
begin
 r:=admin_private.require_staff();
 if r='analyst' or length(why)>1000 then raise exception 'Action denied or invalid reason' using errcode='42501'; end if;
 if p_action='ban' then
  ban_reason:=btrim(split_part(why,E'\n',1));
  ban_description:=btrim(substr(why,strpos(why,E'\n')+1));
  if strpos(why,E'\n')=0 or char_length(ban_reason) not between 3 and 150 or char_length(ban_description) not between 3 and 800 then raise exception 'Вкажіть причину та опис блокування'; end if;
 end if;
 if length(why)<3 then
  why:=case p_action
   when 'maintenance' then case p_value when 'true' then 'Технічний режим увімкнено' else 'Технічний режим вимкнено' end
   when 'ban' then 'Блокування адміністратором'
   when 'unban' then 'Розблокування адміністратором'
   when 'verify' then 'Верифікацію надано'
   when 'unverify' then 'Верифікацію відкликано'
   when 'report_resolve' then case p_value when 'accepted' then 'Скаргу прийнято адміністратором' else 'Скаргу відхилено адміністратором' end
   when 'post_archive' then 'Допис архівовано'
   when 'post_restore' then 'Допис відновлено'
   when 'comment_moderate' then 'Рішення адміністратора щодо коментаря'
   when 'market_moderate' then 'Рішення адміністратора щодо оголошення'
   when 'case_resolve' then 'Звернення розглянуто адміністратором'
   else 'Адміністративна дія' end;
 end if;
 if p_action in ('ban','unban','verify','unverify','staff_set') then
  if p_target !~ '^[1-9][0-9]{0,18}$' then raise exception 'Invalid VATRA ID'; end if;
  vid:=p_target::bigint;
  select a.user_id into target_user from public.accounts a where a.vatra_id=vid for update;
  if target_user is null then raise exception 'Account not found'; end if;
  if target_user=auth.uid() or exists(select 1 from admin_private.admin_staff where user_id=target_user) then raise exception 'Protected administrator account'; end if;
  if exists(select 1 from public.account_states where vatra_id=vid and state='deleted') then raise exception 'Deleted account'; end if;
  if p_action in ('ban','unban') then
   if r<>'owner' then raise exception 'Owner only' using errcode='42501'; end if;
   if p_action='ban' then
    until_at:=case p_value when '1' then now()+interval '1 day' when '7' then now()+interval '7 days' when '30' then now()+interval '30 days' when '365' then now()+interval '365 days' when 'permanent' then 'infinity'::timestamptz else null end;
    if until_at is null then raise exception 'Invalid duration'; end if;
   else until_at:=null; end if;
   -- Existing VATRA trigger private."sync_account-state" mirrors auth.users.banned_until.
   select jsonb_build_object('banned_until',u.banned_until) into old_data from auth.users u where id=target_user and deleted_at is null for update;
   if not found then raise exception 'Auth account unavailable'; end if;
   -- Use finite date for Auth compatibility instead of PostgreSQL infinity.
   if until_at='infinity'::timestamptz then until_at:=now()+interval '100 years'; end if;
   update auth.users set banned_until=until_at,updated_at=now() where id=target_user and deleted_at is null;
   if p_action='ban' then
    insert into admin_private.account_restrictions(vatra_id,reason,description,blocked_at,blocked_until) values(vid,ban_reason,ban_description,now(),until_at)
    on conflict(vatra_id) do update set reason=excluded.reason,description=excluded.description,blocked_at=excluded.blocked_at,blocked_until=excluded.blocked_until;
   else delete from admin_private.account_restrictions where vatra_id=vid; end if;
   new_data:=jsonb_build_object('banned_until',until_at);
  elsif p_action in ('verify','unverify') then
   old_data:=jsonb_build_object('verified',exists(select 1 from public.verified_accounts where vatra_id=vid));
   if p_action='verify' then insert into public.verified_accounts(vatra_id) values(vid) on conflict do nothing; else delete from public.verified_accounts where vatra_id=vid; end if;
   if p_action='verify' then update public.verification_requests set status='approved',decided_at=now() where vatra_id=vid and status='pending'; end if;
   new_data:=jsonb_build_object('verified',p_action='verify');
  else
   if r<>'owner' or p_value not in ('moderator','analyst') then raise exception 'Owner only / invalid role'; end if;
   insert into admin_private.admin_staff(user_id,role) values(target_user,p_value); new_data:=jsonb_build_object('role',p_value);
  end if;
 elsif p_action in ('verification_approve','verification_reject') then
  if r<>'owner' or p_target !~ '^[1-9][0-9]{0,18}$' then raise exception 'Owner only / invalid target' using errcode='42501'; end if;
  vid:=p_target::bigint;
  select a.user_id into target_user from public.accounts a where a.vatra_id=vid for update;
  if not found or exists(select 1 from admin_private.admin_staff where user_id=target_user) then raise exception 'Invalid member'; end if;
  if p_action='verification_approve' and (exists(select 1 from public.account_states where vatra_id=vid and (state='deleted' or state='blocked' and (blocked_until is null or blocked_until>now()))) or not exists(select 1 from auth.users where id=target_user and deleted_at is null and email_confirmed_at is not null and (banned_until is null or banned_until<=now()))) then raise exception 'Member unavailable'; end if;
  update public.verification_requests set status=case when p_action='verification_approve' then 'approved' else 'rejected' end,decided_at=now()
  where vatra_id=vid and request_id::text=p_value and status='pending' returning jsonb_build_object('status',status) into new_data;
  if not found then raise exception 'Application already reviewed or changed'; end if;
  if p_action='verification_approve' then insert into public.verified_accounts(vatra_id) values(vid) on conflict do nothing; end if;
  why:=case when p_action='verification_approve' then 'Заявку схвалено' else 'Заявку відхилено' end;
 elsif p_action='staff_remove' then
  if r<>'owner' then raise exception 'Owner only'; end if; uid:=p_target::uuid;
  delete from admin_private.admin_staff where user_id=uid and role<>'owner' and user_id<>auth.uid() returning jsonb_build_object('role',role) into old_data;
  if not found then raise exception 'Protected or missing staff'; end if;
 elsif p_action='report_resolve' then
  if p_value not in ('accepted','dismissed') then raise exception 'Invalid resolution'; end if;
  update public.profile_reports set resolution=left(p_value||': '||why,1000),resolved_at=now() where id=p_target::uuid and resolved_at is null returning jsonb_build_object('resolution',resolution) into new_data;
  if not found then raise exception 'Report already resolved or missing'; end if;
 elsif p_action='post_archive' or p_action='post_restore' then
  select jsonb_build_object('archived_at',archived_at) into old_data from public.feed_posts where id=p_target::uuid and visibility='public' for update;
  if not found then raise exception 'Public post not found'; end if;
  update public.feed_posts set archived_at=case when p_action='post_archive' then now() else null end where id=p_target::uuid returning jsonb_build_object('archived_at',archived_at) into new_data;
 elsif p_action='comment_moderate' then
  if p_value not in ('visible','hidden','possible_spam') then raise exception 'Invalid moderation state'; end if;
  select jsonb_build_object('status',c.moderation_status) into old_data from public.post_comments c join public.feed_posts p on p.id=c."person_post-id" where c.id=p_target::uuid and p.visibility='public' and p.archived_at is null for update of c;
  if not found then raise exception 'Comment not found'; end if;
  update public.post_comments set moderation_status=p_value where id=p_target::uuid returning jsonb_build_object('status',moderation_status) into new_data;
 elsif p_action='market_moderate' then
  if p_value not in ('approved','rejected','pending') then raise exception 'Invalid moderation state'; end if;
  select jsonb_build_object('status',moderation_status) into old_data from public.marketplace_listings where id=p_target::uuid for update;
  if not found then raise exception 'Listing not found'; end if;
  update public.marketplace_listings set moderation_status=p_value,moderation_reason=why where id=p_target::uuid returning jsonb_build_object('status',moderation_status) into new_data;
  insert into public."marketplace_moderation-history"(listing_id,seller_vatra_id,actor_id,event,reason) select id,seller_vatra_id,auth.uid(),p_value,why from public.marketplace_listings where id=p_target::uuid;
 elsif p_action='case_resolve' then
  if p_value not in ('resolved','dismissed') then raise exception 'Invalid state'; end if;
  update public.marketplace_cases set state=p_value,resolution=why where id=p_target::uuid and state='open' returning jsonb_build_object('status',state) into new_data;
  if not found then raise exception 'Case already resolved or missing'; end if;
 elsif p_action='audit_clear' then
  if r<>'owner' or p_target<>'all' or p_value<>'confirm' then raise exception 'Owner only / confirmation required' using errcode='42501'; end if;
  -- Only this application's history. Never touch Auth or database security logs.
  delete from admin_private.admin_audit where action<>'audit_clear';
  get diagnostics n=row_count;
  new_data:=jsonb_build_object('removed',n);
  why:='Очищено журнал адміністративних дій';
 elsif p_action='maintenance' then
  if r<>'owner' or p_value not in ('true','false') or p_target<>'1' then raise exception 'Owner only / invalid state'; end if;
  select jsonb_build_object('enabled',enabled) into old_data from public.site_maintenance where id=1 for update;
  insert into public.site_maintenance(id,enabled) values(1,p_value::boolean) on conflict(id) do update set enabled=excluded.enabled;
  new_data:=jsonb_build_object('enabled',p_value::boolean);
 else raise exception 'Unknown action'; end if;
 insert into admin_private.admin_audit(actor,action,target,reason,before_data,after_data) values(auth.uid(),p_action,p_target,why,old_data,new_data);
 return jsonb_build_object('ok',true);
end; $vatra_original$),
 ('admin_private.read_data(text,text,text,integer)','833d5738081adb3663a2278b8423dabb','8d23a3d509b9cb695588a84fe6f2aabe',$vatra_original$
declare r text; result jsonb; q text:=left(coalesce(p_search,''),200); f text:=coalesce(p_filter,''); o integer:=greatest(0,least(coalesce(p_offset,0),100000));
begin
 r:=admin_private.require_staff();
 if p_section='session' then return jsonb_build_object('role',r); end if;
 if p_section='dashboard' then
  return jsonb_build_object('users',(select count(*) from public.accounts),'new_users',(select count(*) from public.accounts where created_at>=now()-interval '7 days'),
   'blocked',(select count(*) from public.account_states where state='blocked' and (blocked_until is null or blocked_until>now())),
   'verified',(select count(*) from public.verified_accounts),'verification_pending',(select count(*) from public.verification_requests where status='pending'),'reports',(select count(*) from public.profile_reports where resolved_at is null),
   'market_pending',(select count(*) from public.marketplace_listings where moderation_status='pending'),
   'posts',(select count(*) from public.feed_posts where archived_at is null),'communities',(select count(*) from public.communities),
   'stories',(select count(*) from public.stories where expires_at>now()),'albums',(select count(*) from public.photo_albums),
   'market_cases',(select count(*) from public.marketplace_cases where state='open'),
   'maintenance',coalesce((select enabled from public.site_maintenance where id=1),false),
   'growth',(select coalesce(jsonb_agg(jsonb_build_object('day',d.registration_day::date,'count',coalesce(a.n,0)) order by d.registration_day),'[]'::jsonb) from generate_series(current_date-13,current_date,interval '1 day') as d(registration_day) left join (select created_at::date as registration_day,count(*) as n from public.accounts where created_at>=current_date-13 group by 1) a on a.registration_day=d.registration_day::date));
 end if;
 if r='analyst' then raise exception 'Analyst has aggregate access only' using errcode='42501'; end if;
 case p_section
 when 'users' then select jsonb_agg(to_jsonb(x)) into result from (select a.vatra_id::text id,coalesce(nullif(btrim(p.display_name),''),nullif(btrim(concat_ws(' ',au.raw_user_meta_data->>'first_name',au.raw_user_meta_data->>'last_name')),''),'Без імені') name,
  case when r='owner' then left(nullif(btrim(au.raw_user_meta_data->>'first_name'),''),120) end first_name,
  case when r='owner' then left(nullif(btrim(au.raw_user_meta_data->>'last_name'),''),120) end last_name,a.created_at,
  case when m.avatar_path ~ ('^'||a.vatra_id::text||'/avatar/[A-Za-z0-9_-]+[.](jpg|jpeg|png|webp)$') then m.avatar_path end avatar_path,
  case when s.state='deleted' then 'deleted' when s.state='blocked' and (s.blocked_until is null or s.blocked_until>now()) then 'blocked' else 'active' end status,
  s.blocked_until,s.changed_at blocked_at,br.reason block_reason,br.description block_description,(v.vatra_id is not null) verified,(st.user_id is not null) staff
  from public.accounts a join auth.users au on au.id=a.user_id left join public.public_profiles p using(vatra_id) left join public.profile_media m using(vatra_id) left join public.account_states s using(vatra_id) left join public.verified_accounts v using(vatra_id) left join admin_private.admin_staff st on st.user_id=a.user_id left join admin_private.account_restrictions br on br.vatra_id=a.vatra_id and br.blocked_until=s.blocked_until
  where (q='' or a.vatra_id::text=q or strpos(lower(coalesce(p.display_name,'')),lower(q))>0 or r='owner' and strpos(lower(concat_ws(' ',au.raw_user_meta_data->>'first_name',au.raw_user_meta_data->>'last_name')),lower(q))>0)
  and (f='' or f='verified' and v.vatra_id is not null or f='blocked' and s.state='blocked' and (s.blocked_until is null or s.blocked_until>now()) or f='active' and (s.state is null or s.state='blocked' and s.blocked_until<=now())) order by a.created_at desc,a.vatra_id desc limit 51 offset o) x;
 when 'verification' then
 if r<>'owner' then raise exception 'Owner only' using errcode='42501'; end if;
 select jsonb_agg(to_jsonb(x)) into result from (
 select a.vatra_id::text id,v.request_id::text request_id,coalesce(nullif(btrim(concat_ws(' ',u.raw_user_meta_data->>'first_name',u.raw_user_meta_data->>'last_name')),''),p.display_name,'Без імені') name,
 case when m.avatar_path ~ ('^'||a.vatra_id::text||'/avatar/[A-Za-z0-9_-]+[.](jpg|jpeg|png|webp)$') then m.avatar_path end avatar_path,
 v.statement,v.status,v.submitted_at,v.decided_at
 from public.verification_requests v join public.accounts a using(vatra_id) join auth.users u on u.id=a.user_id left join public.public_profiles p using(vatra_id) left join public.profile_media m using(vatra_id)
 where (f='' or v.status=f) and (q='' or a.vatra_id::text=q or strpos(lower(coalesce(p.display_name,'')||' '||coalesce(u.raw_user_meta_data->>'first_name','')||' '||coalesce(u.raw_user_meta_data->>'last_name','')),lower(q))>0)
 order by v.submitted_at desc,a.vatra_id desc limit 51 offset o) x;
 when 'reports' then
 if r<>'owner' then raise exception 'Owner only' using errcode='42501'; end if;
 with combined as (
  select 'profile'::text source, pr.id::text id, pr.target_vatra_id target, a.vatra_id reporter,
   pr.category,pr.reason,pr.details,pr.photo_path,null::text listing_id,null::text title,null::text description,
   to_jsonb(pr)->>'post_id' post_id,to_jsonb(pr)->>'album_id' album_id,to_jsonb(pr)->>'album_photo_id' album_photo_id,
   pr.created_at,pr.resolution,case when pr.resolved_at is null then 'open' when pr.resolution like 'dismissed:%' then 'dismissed' else 'resolved' end status
  from public.profile_reports pr left join public.accounts a on a.user_id=pr."reporter_user-id"
  union all
  select 'marketplace',c.id::text,c.seller_vatra_id,a.vatra_id,c.kind,c.reason,null::text,null::text,c.listing_id::text,l.title,left(l.description,2000),null::text,null::text,null::text,c.created_at,c.resolution,c.state
  from public.marketplace_cases c left join public.accounts a on a.user_id=c.submitter left join public.marketplace_listings l on l.id=c.listing_id
 ), named as (
  select c.source,c.id,c.target::text target,c.reporter::text reporter,c.category,c.reason,c.details,c.photo_path,c.listing_id,c.title,c.description,c.created_at,c.resolution,c.status,c.post_id,c.album_id,c.album_photo_id,
   al.title album_title,left(al.description,2000) album_description,left(ap.caption,1500) photo_caption,
   case when c.post_id is not null and c.photo_path is not null then 'post-images' when c.album_photo_id is not null and c.photo_path is not null then 'album-photos' end evidence_bucket,
   coalesce(nullif(btrim(concat_ws(' ',ur.raw_user_meta_data->>'first_name',ur.raw_user_meta_data->>'last_name')),''),nullif(btrim(pr.display_name),'')) reporter_name,
   coalesce(nullif(btrim(concat_ws(' ',ut.raw_user_meta_data->>'first_name',ut.raw_user_meta_data->>'last_name')),''),nullif(btrim(pt.display_name),'')) target_name,
   case when mt.avatar_path ~ ('^'||c.target::text||'/avatar/[A-Za-z0-9_-]+[.](jpg|jpeg|png|webp)$') then mt.avatar_path end target_avatar_path,
   case when mr.avatar_path ~ ('^'||c.reporter::text||'/avatar/[A-Za-z0-9_-]+[.](jpg|jpeg|png|webp)$') then mr.avatar_path end reporter_avatar_path
  from combined c
  left join public.photo_albums al on al.id::text=c.album_id and al.owner_vatra_id=c.target
  left join public.album_photos ap on ap.id::text=c.album_photo_id and ap.album_id=al.id and ap.owner_vatra_id=c.target and ap.media_path=c.photo_path
  left join public.accounts ar on ar.vatra_id=c.reporter left join auth.users ur on ur.id=ar.user_id left join public.public_profiles pr on pr.vatra_id=c.reporter left join public.profile_media mr on mr.vatra_id=c.reporter
  left join public.accounts at on at.vatra_id=c.target left join auth.users ut on ut.id=at.user_id left join public.public_profiles pt on pt.vatra_id=c.target left join public.profile_media mt on mt.vatra_id=c.target
 )
 select jsonb_agg(to_jsonb(x) order by x.created_at desc,x.source,x.id desc) into result from (
  select * from named where (f='' or status=f)
  and (q='' or id=q or target=q or reporter=q or listing_id=q or post_id=q or album_id=q or strpos(lower(concat_ws(' ',reporter_name,target_name,reason,details,title,album_title)),lower(q))>0)
  order by created_at desc,source,id desc limit 51 offset o
 ) x;
 when 'posts' then select jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id desc) into result from (
 select p.id::text,p.author_vatra_id::text target,
 coalesce(nullif(btrim(concat_ws(' ',u.raw_user_meta_data->>'first_name',u.raw_user_meta_data->>'last_name')),''),nullif(btrim(pr.display_name),'')) author_name,
 case when m.avatar_path ~ ('^'||p.author_vatra_id::text||'/avatar/[A-Za-z0-9_-]+[.](jpg|jpeg|png|webp)$') then m.avatar_path end author_avatar_path,
 left(p.body,20000) body,p.created_at,case when p.archived_at is null then 'visible' else 'archived' end status,
 p.media_kind,p.media_path,p.media_items,p.is_clip,p.shared_post_id::text,p.poll
 from public.feed_posts p left join public.accounts a on a.vatra_id=p.author_vatra_id left join auth.users u on u.id=a.user_id left join public.public_profiles pr on pr.vatra_id=p.author_vatra_id left join public.profile_media m on m.vatra_id=p.author_vatra_id
 where p.visibility='public'  and (q='' or p.id::text=q or p.author_vatra_id::text=q or strpos(lower(concat_ws(' ',p.body,pr.display_name,u.raw_user_meta_data->>'first_name',u.raw_user_meta_data->>'last_name')),lower(q))>0)
 and (f='' or f='visible' and p.archived_at is null or f='archived' and p.archived_at is not null) order by p.created_at desc,p.id desc limit 51 offset o) x;
 when 'comments' then select jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id desc) into result from (
 select c.id::text,c.author_vatra_id::text target,
 coalesce(nullif(btrim(concat_ws(' ',u.raw_user_meta_data->>'first_name',u.raw_user_meta_data->>'last_name')),''),nullif(btrim(pr.display_name),'')) author_name,
 case when m.avatar_path ~ ('^'||c.author_vatra_id::text||'/avatar/[A-Za-z0-9_-]+[.](jpg|jpeg|png|webp)$') then m.avatar_path end author_avatar_path,
 left(c.body,20000) body,c.created_at,c.moderation_status status,
 c.media_kind,c.media_path,c."person_post-id"::text post_id
 from public.post_comments c join public.feed_posts p on p.id=c."person_post-id" left join public.accounts a on a.vatra_id=c.author_vatra_id left join auth.users u on u.id=a.user_id left join public.public_profiles pr on pr.vatra_id=c.author_vatra_id left join public.profile_media m on m.vatra_id=c.author_vatra_id
 where p.visibility='public' and p.archived_at is null and (q='' or c.id::text=q or c.author_vatra_id::text=q or strpos(lower(concat_ws(' ',c.body,pr.display_name,u.raw_user_meta_data->>'first_name',u.raw_user_meta_data->>'last_name')),lower(q))>0)
 and (f='' or c.moderation_status=f) order by c.created_at desc,c.id desc limit 51 offset o) x;
 when 'communities' then select jsonb_agg(to_jsonb(x)) into result from (select club_id::text id,name,category,left(description,300) description,created_at from public.communities where q='' or club_id::text=q or strpos(lower(name),lower(q))>0 order by created_at desc,club_id desc limit 51 offset o) x;
 when 'stories' then select jsonb_agg(to_jsonb(x)) into result from (select id::text,author_vatra_id::text target,left(body,500) body,created_at,expires_at,case when expires_at>now() then 'active' else 'expired' end status from public.stories where visibility='public' and (q='' or id::text=q or author_vatra_id::text=q) and (f='' or f='active' and expires_at>now() or f='expired' and expires_at<=now()) order by created_at desc,id desc limit 51 offset o) x;
 when 'market' then select jsonb_agg(to_jsonb(x)) into result from (select id::text,seller_vatra_id::text target,title,price::text,currency,moderation_status status,moderation_reason reason,created_at from public.marketplace_listings where (f='' or moderation_status=f) and (q='' or id::text=q or seller_vatra_id::text=q or strpos(lower(title),lower(q))>0) order by created_at desc,id desc limit 51 offset o) x;
 when 'cases' then select jsonb_agg(to_jsonb(x)) into result from (select id::text,listing_id::text listing_id,seller_vatra_id::text target,kind,reason,state status,resolution,created_at from public.marketplace_cases where (f='' or state=f) and (q='' or id::text=q or listing_id::text=q or seller_vatra_id::text=q) order by created_at desc,id desc limit 51 offset o) x;
 when 'audit' then select jsonb_agg(to_jsonb(x)) into result from (select id::text,actor::text,action,target,reason,created_at from admin_private.admin_audit where (q='' or target=q or strpos(lower(action),lower(q))>0) and (r='owner' or actor=auth.uid()) order by id desc limit 51 offset o) x;
 when 'staff' then if r<>'owner' then raise exception 'Owner only' using errcode='42501'; end if; select jsonb_agg(to_jsonb(x)) into result from (select s.user_id::text id,s.role,a.vatra_id::text target,p.display_name name,s.created_at from admin_private.admin_staff s left join public.accounts a on a.user_id=s.user_id left join public.public_profiles p on p.vatra_id=a.vatra_id order by s.created_at desc,s.user_id limit 51 offset o) x;
 else raise exception 'Unknown section'; end case;
 return coalesce(result,'[]'::jsonb);
end; $vatra_original$),
 ('market_private."log_case-resolution"()','ee6afee7e39a53fbb4fd6fe6171696bc',md5(replace(replace(replace(replace(replace($vatra_original$
begin
 if tg_op='INSERT' then
  insert into public."marketplace_moderation-history"(listing_id,seller_vatra_id,actor_id,event,reason)
  values(new.listing_id,new.seller_vatra_id,auth.uid(),new.kind||'_submitted','');
 elsif new.state is distinct from old.state or new.resolution is distinct from old.resolution then
  insert into public."marketplace_moderation-history"(listing_id,seller_vatra_id,actor_id,event,reason)
  values(new.listing_id,new.seller_vatra_id,auth.uid(),new.kind||'_'||new.state,'');
 end if;
 return new;
end $vatra_original$,'seller_vatra_id','"seller_member-id"'),'rules_accepted_at','"rules_accepted-at"'),'blocked_vatra_id','"blocked_member-id"'),'blocker_vatra_id','"blocker_member-id"'),'last_seen_at','"last_seen-at"')),$vatra_original$
begin
 if tg_op='INSERT' then
  insert into public."marketplace_moderation-history"(listing_id,seller_vatra_id,actor_id,event,reason)
  values(new.listing_id,new.seller_vatra_id,auth.uid(),new.kind||'_submitted','');
 elsif new.state is distinct from old.state or new.resolution is distinct from old.resolution then
  insert into public."marketplace_moderation-history"(listing_id,seller_vatra_id,actor_id,event,reason)
  values(new.listing_id,new.seller_vatra_id,auth.uid(),new.kind||'_'||new.state,'');
 end if;
 return new;
end $vatra_original$),
 ('market_private."set_case-seller"()','14ea261c2abfb8604ba9db49a39f5e72',md5(replace(replace(replace(replace(replace($vatra_original$
begin
 select seller_vatra_id into new.seller_vatra_id from public.marketplace_listings where id=new.listing_id;
 if new.seller_vatra_id is null then raise exception 'VATRA_MARKET_LISTING_UNAVAILABLE';end if;
 return new;
end $vatra_original$,'seller_vatra_id','"seller_member-id"'),'rules_accepted_at','"rules_accepted-at"'),'blocked_vatra_id','"blocked_member-id"'),'blocker_vatra_id','"blocker_member-id"'),'last_seen_at','"last_seen-at"')),$vatra_original$
begin
 select seller_vatra_id into new.seller_vatra_id from public.marketplace_listings where id=new.listing_id;
 if new.seller_vatra_id is null then raise exception 'VATRA_MARKET_LISTING_UNAVAILABLE';end if;
 return new;
end $vatra_original$),
 ('market_private.guard_listing()','0f05f2e3266478380f21656ff3aadb27',md5(replace(replace(replace(replace(replace($vatra_original$
declare body_text text; flags text[]:='{}'; moderator boolean:=market_private.is_moderator();
begin
 if tg_op='INSERT' then
  if not new.rules_accepted then raise exception 'VATRA_MARKET_RULES_REQUIRED'; end if;
  if market_private.is_suspended(new.seller_vatra_id) then raise exception 'VATRA_MARKET_SUSPENDED'; end if;
  new.moderation_status:='pending'; new.moderation_reason:=''; new.rules_accepted_at:=now();
  body_text:=lower(concat_ws(' ',new.title,new.description,new.details::text));
  if body_text ~ '(збро[яїю]|боєприпас|набої|пістолет|автомат калаш|weapon|ammunition|firearm|gun for sale)' then flags:=array_append(flags,'weapons'); end if;
  if body_text ~ '(наркотик|кокаїн|героїн|марихуан|канабіс|cocaine|heroin|cannabis)' then flags:=array_append(flags,'drugs'); end if;
  if body_text ~ '(горілк|віскі|коньяк|алкогол|vodka|whisky|whiskey|alcohol)' then flags:=array_append(flags,'alcohol'); end if;
  if body_text ~ '(сигарет|тютюн|нікотин|вейп|cigarette|tobacco|nicotine|vape)' then flags:=array_append(flags,'tobacco'); end if;
  if body_text ~ '(продам цуцен|продам кошен|жив[аі] тварин|puppies for sale|kitten for sale)' then flags:=array_append(flags,'animals'); end if;
  if body_text ~ '(підробк|реплік[аиу]|counterfeit|fake brand)' then flags:=array_append(flags,'ip'); end if;
  if body_text ~ '(cvv|пін.код|код підтвердження|verification code|передоплата на картку)' then flags:=array_append(flags,'fraud'); end if;
  new.moderation_flags:=flags;
 elsif tg_op='UPDATE' then
  if not moderator and (new.moderation_status is distinct from old.moderation_status or new.moderation_reason is distinct from old.moderation_reason) then raise exception 'VATRA_MARKET_MODERATOR_REQUIRED'; end if;
  if new.status='active' and old.status is distinct from new.status and market_private.is_suspended(new.seller_vatra_id) then raise exception 'VATRA_MARKET_SUSPENDED'; end if;
  if new.moderation_status='rejected' and char_length(btrim(new.moderation_reason))<3 then raise exception 'VATRA_MARKET_REASON_REQUIRED';end if;
 end if;
 return new;
end $vatra_original$,'seller_vatra_id','"seller_member-id"'),'rules_accepted_at','"rules_accepted-at"'),'blocked_vatra_id','"blocked_member-id"'),'blocker_vatra_id','"blocker_member-id"'),'last_seen_at','"last_seen-at"')),$vatra_original$
declare body_text text; flags text[]:='{}'; moderator boolean:=market_private.is_moderator();
begin
 if tg_op='INSERT' then
  if not new.rules_accepted then raise exception 'VATRA_MARKET_RULES_REQUIRED'; end if;
  if market_private.is_suspended(new.seller_vatra_id) then raise exception 'VATRA_MARKET_SUSPENDED'; end if;
  new.moderation_status:='pending'; new.moderation_reason:=''; new.rules_accepted_at:=now();
  body_text:=lower(concat_ws(' ',new.title,new.description,new.details::text));
  if body_text ~ '(збро[яїю]|боєприпас|набої|пістолет|автомат калаш|weapon|ammunition|firearm|gun for sale)' then flags:=array_append(flags,'weapons'); end if;
  if body_text ~ '(наркотик|кокаїн|героїн|марихуан|канабіс|cocaine|heroin|cannabis)' then flags:=array_append(flags,'drugs'); end if;
  if body_text ~ '(горілк|віскі|коньяк|алкогол|vodka|whisky|whiskey|alcohol)' then flags:=array_append(flags,'alcohol'); end if;
  if body_text ~ '(сигарет|тютюн|нікотин|вейп|cigarette|tobacco|nicotine|vape)' then flags:=array_append(flags,'tobacco'); end if;
  if body_text ~ '(продам цуцен|продам кошен|жив[аі] тварин|puppies for sale|kitten for sale)' then flags:=array_append(flags,'animals'); end if;
  if body_text ~ '(підробк|реплік[аиу]|counterfeit|fake brand)' then flags:=array_append(flags,'ip'); end if;
  if body_text ~ '(cvv|пін.код|код підтвердження|verification code|передоплата на картку)' then flags:=array_append(flags,'fraud'); end if;
  new.moderation_flags:=flags;
 elsif tg_op='UPDATE' then
  if not moderator and (new.moderation_status is distinct from old.moderation_status or new.moderation_reason is distinct from old.moderation_reason) then raise exception 'VATRA_MARKET_MODERATOR_REQUIRED'; end if;
  if new.status='active' and old.status is distinct from new.status and market_private.is_suspended(new.seller_vatra_id) then raise exception 'VATRA_MARKET_SUSPENDED'; end if;
  if new.moderation_status='rejected' and char_length(btrim(new.moderation_reason))<3 then raise exception 'VATRA_MARKET_REASON_REQUIRED';end if;
 end if;
 return new;
end $vatra_original$),
 ('market_private.is_suspended(bigint)','a4e65b3f5ff5cc18146b881c260faf83',md5(replace(replace(replace(replace(replace($vatra_original$select exists(select 1 from public.marketplace_suspensions s where s.seller_vatra_id=p_seller)$vatra_original$,'seller_vatra_id','"seller_member-id"'),'rules_accepted_at','"rules_accepted-at"'),'blocked_vatra_id','"blocked_member-id"'),'blocker_vatra_id','"blocker_member-id"'),'last_seen_at','"last_seen-at"')),$vatra_original$select exists(select 1 from public.marketplace_suspensions s where s.seller_vatra_id=p_seller)$vatra_original$),
 ('market_private.log_listing()','cfd01c5fb2b377a677355e0492e76d26',md5(replace(replace(replace(replace(replace($vatra_original$
begin
 if tg_op='INSERT' then
  insert into public."marketplace_moderation-history"(listing_id,seller_vatra_id,actor_id,event,reason) values(new.id,new.seller_vatra_id,auth.uid(),'pending',array_to_string(new.moderation_flags,', '));
 elsif new.moderation_status is distinct from old.moderation_status or new.moderation_reason is distinct from old.moderation_reason then
  insert into public."marketplace_moderation-history"(listing_id,seller_vatra_id,actor_id,event,reason) values(new.id,new.seller_vatra_id,auth.uid(),new.moderation_status,new.moderation_reason);
 end if;
 return new;
end $vatra_original$,'seller_vatra_id','"seller_member-id"'),'rules_accepted_at','"rules_accepted-at"'),'blocked_vatra_id','"blocked_member-id"'),'blocker_vatra_id','"blocker_member-id"'),'last_seen_at','"last_seen-at"')),$vatra_original$
begin
 if tg_op='INSERT' then
  insert into public."marketplace_moderation-history"(listing_id,seller_vatra_id,actor_id,event,reason) values(new.id,new.seller_vatra_id,auth.uid(),'pending',array_to_string(new.moderation_flags,', '));
 elsif new.moderation_status is distinct from old.moderation_status or new.moderation_reason is distinct from old.moderation_reason then
  insert into public."marketplace_moderation-history"(listing_id,seller_vatra_id,actor_id,event,reason) values(new.id,new.seller_vatra_id,auth.uid(),new.moderation_status,new.moderation_reason);
 end if;
 return new;
end $vatra_original$),
 ('market_private.log_suspension()','c921d4574bfc7e4244f6ddedd6d5acf0',md5(replace(replace(replace(replace(replace($vatra_original$
begin
 if tg_op='INSERT' then
  insert into public."marketplace_moderation-history"(seller_vatra_id,actor_id,event,reason) values(new.seller_vatra_id,auth.uid(),'suspended',new.reason);
  return new;
 end if;
 insert into public."marketplace_moderation-history"(seller_vatra_id,actor_id,event,reason) values(old.seller_vatra_id,auth.uid(),'unsuspended',old.reason);
 return old;
end $vatra_original$,'seller_vatra_id','"seller_member-id"'),'rules_accepted_at','"rules_accepted-at"'),'blocked_vatra_id','"blocked_member-id"'),'blocker_vatra_id','"blocker_member-id"'),'last_seen_at','"last_seen-at"')),$vatra_original$
begin
 if tg_op='INSERT' then
  insert into public."marketplace_moderation-history"(seller_vatra_id,actor_id,event,reason) values(new.seller_vatra_id,auth.uid(),'suspended',new.reason);
  return new;
 end if;
 insert into public."marketplace_moderation-history"(seller_vatra_id,actor_id,event,reason) values(old.seller_vatra_id,auth.uid(),'unsuspended',old.reason);
 return old;
end $vatra_original$),
 ('private."stamp_profile-presence"()','31f07dd5bfbacc45d2658f0c3d902ac7','bb13d74d0db68f7d2753dd25a6669f61',$vatra_original$
declare v_gender text;
begin
  select u.raw_user_meta_data->>'gender' into v_gender
  from public.accounts a join auth.users u on u.id=a.user_id
  where a.vatra_id=new.vatra_id;
  new.form:=case v_gender
    when 'male' then 'masculine'
    when 'female' then 'feminine'
    else 'neutral' end;
  new.last_seen_at:=now();
  return new;
end;
$vatra_original$),
 ('public.search_site(text,integer)','5a2b676e70f1230e086d53ad2a058bf7','02c1b14dd1453cd8b504617871aa50ce',$vatra_original$
with args as (
 select left(btrim(coalesce(p_query,'')),120) as term, greatest(1,least(coalesce(p_limit,20),30)) as n
), q as (
 select *, '%'||replace(replace(replace(term,chr(92),chr(92)||chr(92)),'%',chr(92)||'%'),'_',chr(92)||'_')||'%' as pattern,
 substring(lower(term) from '^(?:(?:vatra *)?id *#? *)?([1-9][0-9]{0,18})$') as exact_id
 from args where char_length(term)>=2 or term ~ '^[1-9]$'
), people as (
 select p.vatra_id::text as vatra_id,p.display_name,left(p.status_text,180) as status_text,m.avatar_path,
 exists(select 1 from public.verified_accounts v where v.vatra_id=p.vatra_id) as verified
 from public.public_profiles p cross join q left join public.profile_media m on m.vatra_id=p.vatra_id
 where (q.exact_id is not null and p.vatra_id::text=q.exact_id) or (q.exact_id is null and (p.display_name ilike q.pattern or p.status_text ilike q.pattern))
 order by p.display_name,p.vatra_id limit (select n from args)
), clubs as (
 select c.club_id::text as club_id,c.name,left(c.description,180) as description
 from public.communities c cross join q where c.name ilike q.pattern or c.description ilike q.pattern
 order by c.created_at desc,c.club_id limit (select n from args)
), matches as (
 select f.id,null::text as club_id,left(f.body,220) as body,f.created_at,'person'::text as kind,coalesce(f.is_clip,false) as is_clip,
 (f.media_kind='image' or coalesce(f.media_items @> '[{"media_kind":"image"}]'::jsonb,false)) as photo,
 (f.media_kind='video' or coalesce(f.media_items @> '[{"media_kind":"video"}]'::jsonb,false)) as video
 from public.feed_posts f cross join q where f.archived_at is null and f.visibility='public' and f.body ilike q.pattern
 union all
 select c.id,c.club_id::text,left(c.body,220),c.created_at,'group',false,
 (c.media_kind='image' or coalesce(c.media_items @> '[{"media_kind":"image"}]'::jsonb,false)),
 (c.media_kind='video' or coalesce(c.media_items @> '[{"media_kind":"video"}]'::jsonb,false))
 from public.community_posts c cross join q where c.body ilike q.pattern
), posts as (select id,club_id,body,created_at,kind from matches where not is_clip order by created_at desc,id limit (select n from args)),
 clips as (select id,body,created_at from matches where is_clip order by created_at desc,id limit (select n from args)),
 photos as (select id,club_id,body,created_at,kind from matches where photo and not is_clip order by created_at desc,id limit (select n from args)),
 videos as (select id,club_id,body,created_at,kind from matches where video and not is_clip order by created_at desc,id limit (select n from args)),
 products as (
 select m.id,m.title,left(m.description,180) as description,m.price,m.currency,m.city,m.category
 from public.marketplace_listings m cross join q
 where m.status='active' and m.moderation_status='approved'
 and not market_private.is_suspended(m.seller_vatra_id)
 and not public."has_block-between"(m.seller_vatra_id)
 and (m.title ilike q.pattern or m.description ilike q.pattern or m.city ilike q.pattern or m.category ilike q.pattern)
 order by m.created_at desc,m.id limit (select n from args)
)
select jsonb_build_object(
 'people',coalesce((select jsonb_agg(to_jsonb(p)) from people p),'[]'::jsonb),
 'communities',coalesce((select jsonb_agg(to_jsonb(c)) from clubs c),'[]'::jsonb),
 'posts',coalesce((select jsonb_agg(to_jsonb(p)) from posts p),'[]'::jsonb),
 'products',coalesce((select jsonb_agg(to_jsonb(p)) from products p),'[]'::jsonb),
 'clips',coalesce((select jsonb_agg(to_jsonb(c)) from clips c),'[]'::jsonb),
 'photos',coalesce((select jsonb_agg(to_jsonb(p)) from photos p),'[]'::jsonb),
 'videos',coalesce((select jsonb_agg(to_jsonb(v)) from videos v),'[]'::jsonb)
);
$vatra_original$),
 ('admin_private."can_read-report-photo"(text,text)','9a0fb2aa9b0b448068f040784f1fed19','48c6bb70c1e706f3cb1edbaaa7f2f647',$vatra_original$
begin
 if p_bucket not in ('post-images','album-photos') or p_path is null or length(p_path)>500 then return false; end if;
 if auth.uid() is null then return false; end if;
 begin
  if admin_private.require_staff()<>'owner' then return false; end if;
 exception when insufficient_privilege then return false;
 end;
 return exists(
  select 1 from public.profile_reports r
  where r.category='specific_photo' and r.photo_path=p_path
  and (
    (p_bucket='post-images' and to_jsonb(r)->>'post_id' is not null and to_jsonb(r)->>'album_id' is null and to_jsonb(r)->>'album_photo_id' is null
     and p_path ~ ('^'||r.target_vatra_id::text||'/posts/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|png|webp)$'))
    or
    (p_bucket='album-photos' and to_jsonb(r)->>'album_id' is not null and to_jsonb(r)->>'album_photo_id' is not null and to_jsonb(r)->>'post_id' is null
     and p_path ~ ('^'||r.target_vatra_id::text||'/albums/'||(to_jsonb(r)->>'album_id')||'/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|jpeg|png|webp)$'))
  )
 );
end;
$vatra_original$),
 ('admin_private.verification_state()','80982b63d7fa93c99e79e1985d6756b5','2ed7a74f355ba489a19a6ad42ff8228b',$vatra_original$
declare a public.accounts%rowtype; req public.verification_requests%rowtype; checks jsonb; verified boolean;
begin
 select * into a from public.accounts where user_id=auth.uid();
 if auth.uid() is null or not found or exists(select 1 from admin_private.admin_staff where user_id=auth.uid()) then raise exception 'Member required' using errcode='42501'; end if;
 select * into req from public.verification_requests where vatra_id=a.vatra_id;
 select exists(select 1 from public.verified_accounts where vatra_id=a.vatra_id) into verified;
 checks:=jsonb_build_object(
 'age',a.created_at<=now()-interval '7 days',
 'photo',exists(select 1 from public.profile_media m join storage.objects o on o.bucket_id='avatars' and o.name=m.avatar_path where m.vatra_id=a.vatra_id and m.avatar_path ~ ('^'||a.vatra_id::text||'/avatar/[A-Za-z0-9_-]+[.](jpg|jpeg|png|webp)$')),
 'public',coalesce((select profile_visibility='public' from public.profile_preferences where vatra_id=a.vatra_id),true),
 'post',exists(select 1 from public.feed_posts where author_id=a.user_id and author_vatra_id=a.vatra_id and visibility='public' and archived_at is null and shared_post_id is null and created_at>=now()-interval '30 days' and not is_clip),
 'email',exists(select 1 from auth.users where id=a.user_id and email_confirmed_at is not null and deleted_at is null and (banned_until is null or banned_until<=now())),
 'active',not exists(select 1 from public.account_states where vatra_id=a.vatra_id and (state='deleted' or state='blocked' and (blocked_until is null or blocked_until>now())))
 );
 return jsonb_build_object('checks',checks,'eligible',not exists(select 1 from jsonb_each(checks) where value<>'true'::jsonb),'status',case when verified then 'verified' when req.status='approved' then 'revoked' else coalesce(req.status,'none') end,'submitted_at',req.submitted_at,'decided_at',req.decided_at,'retry_at',case when req.status='rejected' then req.decided_at+interval '7 days' end);
end; $vatra_original$),
 ('internal."award_beta-member-gift"()','f70ef01a3f30bc399157ae24b61f47b9','d539acf8867489687c97fa55bb35aee0',$vatra_original$
begin
 if exists (
  select 1 from auth.users u
  where u.id = new.user_id
    and u.raw_user_meta_data->>'vatra_beta_early' = 'true'
    and u.raw_user_meta_data->>'vatra_beta_source' = 'VATRA-BETA'
 ) then
  insert into public.profile_gifts(recipient_vatra_id,gift_code,created_at)
  values(new.vatra_id,'beta_member',new.created_at)
  on conflict(recipient_vatra_id,gift_code) do nothing;
 end if;
 return new;
end;
$vatra_original$),
 ('internal."award_welcome-gift"()','09c35998ad1bae74921b2c7cc9c664e5','6ab2eb60c27a22804c1bc35e446df427',$vatra_original$
begin
 insert into public.profile_gifts(recipient_vatra_id,gift_code,created_at)
 values (new.vatra_id,'first_flame',new.created_at)
 on conflict (recipient_vatra_id,gift_code) do nothing;
 return new;
end;
$vatra_original$),
 ('private."emit_member-notification"()','8bac7efe8b62aa79dab5e0bf52abf34f','f300475c22ee5e8f8fb6c8382ba95df4',$vatra_original$
declare
 v_recipient bigint;
 v_actor bigint;
 v_kind text;
 v_target_kind text;
 v_target uuid;
 v_context uuid;
 v_avatar_owner bigint;
 v_event_key text;
begin
 if tg_table_name='friendships' then
  if tg_op='INSERT' and new.status='pending' then
   v_recipient:=new.recipient_id;
   v_actor:=new.requester_id;
   v_kind:='friend_request';v_target_kind:='friend';v_target:=new.id;
   v_event_key:='friend_request:'||new.id::text;
  elsif tg_op='UPDATE' and new.status='accepted' and old.status='pending' then
   v_recipient:=new.requester_id;
   v_actor:=new.recipient_id;
   v_kind:='friend_accepted';v_target_kind:='friend';v_target:=new.id;
   v_event_key:='friend_accepted:'||new.id::text;
  else return new;end if;

 elsif tg_table_name='post_likes' and tg_op='INSERT' then
  select a.vatra_id into v_actor from public.accounts a where a.user_id=new.liker_id;
  if new.post_kind='person' then
   select p.author_vatra_id into v_recipient from public.feed_posts p where p.id=new.post_id;
  elsif new.post_kind='group' then
   select p.author_vatra_id into v_recipient from public.community_posts p where p.id=new.post_id;
  else return new;end if;
  v_kind:='post_like';v_target_kind:=new.post_kind;
  v_target:=new.post_id;v_context:=new.post_id;
  v_event_key:='post_like:'||new.post_kind||':'||new.post_id||':'||new.liker_id;

 elsif tg_table_name='post_comment-likes' and tg_op='INSERT' then
  select a.vatra_id into v_actor from public.accounts a where a.user_id=new.liker_id;
  select c.author_vatra_id,c.id,c.post_id
   into v_recipient,v_target,v_context
   from public.post_comments c where c.id=new.comment_id;
  v_kind:='comment_like';v_target_kind:='post_comment';
  v_event_key:='post_comment_like:'||new.comment_id||':'||new.liker_id;

 elsif tg_table_name='avatar_likes' and tg_op='INSERT' then
  select a.vatra_id into v_actor from public.accounts a where a.user_id=new.liker_id;
  v_recipient:=new.owner_vatra_id;v_avatar_owner:=new.owner_vatra_id;
  v_kind:='avatar_like';v_target_kind:='avatar';
  v_event_key:='avatar_like:'||new.owner_vatra_id||':'||new.avatar_path||':'||new.liker_id;

 elsif tg_table_name='avatar_comment-likes' and tg_op='INSERT' then
  select a.vatra_id into v_actor from public.accounts a where a.user_id=new.liker_id;
  select c.author_vatra_id,c.id,c.owner_vatra_id
   into v_recipient,v_target,v_avatar_owner from public.avatar_comments c
   where c.id=new.comment_id;
  v_kind:='avatar_comment_like';v_target_kind:='avatar_comment';
  v_event_key:='avatar_comment_like:'||new.comment_id||':'||new.liker_id;
 else
  return new;
 end if;
 if v_recipient is null or v_actor is null or v_recipient=v_actor or v_event_key is null then
  return new;
 end if;
 insert into public.member_notifications
  (recipient_vatra_id,actor_vatra_id,kind,target_kind,target_id,context_id,avatar_owner_vatra_id,event_key)
 values(v_recipient,v_actor,v_kind,v_target_kind,v_target,v_context,v_avatar_owner,v_event_key)
 on conflict(recipient_vatra_id,event_key) do nothing;
 return new;
end;
$vatra_original$),
 ('private."notify_friend-declined"()','7294aa6347dfb96bb2ff740c5ef98185','9b8fbad24c593acea799fbac77ed10f0',$vatra_original$
BEGIN
  IF OLD.status = 'pending' THEN
    IF TG_OP = 'DELETE' THEN
      DELETE FROM public.member_notifications
       WHERE recipient_vatra_id = OLD.recipient_id
         AND kind = 'friend_request'
         AND event_key = 'friend_request:' || OLD.id::text;
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.status = 'accepted' THEN
        DELETE FROM public.member_notifications
         WHERE recipient_vatra_id = OLD.recipient_id
           AND kind = 'friend_request'
           AND event_key = 'friend_request:' || OLD.id::text;
      END IF;
    END IF;
  END IF;

  -- Only the recipient may decline. Withdrawing a sent request sends no decline alert.
  IF TG_OP = 'DELETE' AND OLD.status = 'pending'
     AND EXISTS (
       SELECT 1 FROM public.accounts a
       WHERE a.user_id = (SELECT auth.uid())
         AND a.vatra_id = OLD.recipient_id
     )
  THEN
    INSERT INTO public.member_notifications
      (recipient_vatra_id, actor_vatra_id, kind, target_kind, target_id, event_key)
    VALUES
      (OLD.requester_id, OLD.recipient_id, 'friend_declined', 'friend', OLD.id,
       'friend_declined:' || OLD.id::text)
    ON CONFLICT (recipient_vatra_id, event_key) DO NOTHING;
  END IF;

  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  RETURN OLD;
END;
$vatra_original$),
 ('private."on_person-post-delete"()','7b2d74b792b4f06fc153dd665db6a01f','e7eb77262426471302006664ff577b99',$vatra_original$
declare item jsonb;
begin
 if tg_op<>'DELETE' or tg_relid<>'public.feed_posts'::regclass then raise exception 'Invalid trigger'; end if;
 perform private."queue_post-media"(old.author_vatra_id,'posts',old.media_kind,old.media_path);
 for item in select value from jsonb_array_elements(case when jsonb_typeof(old.media_items)='array' then old.media_items else '[]'::jsonb end) loop
  perform private."queue_post-media"(old.author_vatra_id,'posts',item->>'media_kind',item->>'media_path');
  if item->>'media_kind'='image' then
   perform private."queue_post-media"(old.author_vatra_id,'posts','image',item->>'preview_path');
  end if;
 end loop;
 delete from public."post_like-members" where post_kind='person' and post_id=old.id;
 delete from public.member_notifications where target_kind='person' and target_id=old.id;
 return old;
end $vatra_original$),
 ('private."on_post-comment-delete"()','508a9eca93b772504edecd59d2a4d807','5b565af257e8e91c0b21e344c5a9d173',$vatra_original$
begin
 if tg_op<>'DELETE' or tg_relid<>'public.post_comments'::regclass then raise exception 'Invalid trigger'; end if;
 if old.post_kind='person' then
  perform private."queue_post-media"(old.author_vatra_id,'comments',old.media_kind,old.media_path);
  delete from public.member_notifications where target_kind='post_comment' and target_id=old.id;
 end if;
 return old;
end $vatra_original$),
 ('private."validate_comment-reply"()','a13bed39a2a7ade2b7e601de6b0da090','934a2e48763dfcf1a2208151ac261d6c',$vatra_original$
begin
  if new.parent_comment_id is not null then
    if new.parent_comment_id=new.id or not exists (
      select 1 from public.post_comments parent
      where parent.id=new.parent_comment_id
        and parent.post_kind=new.post_kind
        and parent.post_id=new.post_id
        and parent.parent_comment_id is null
        and parent.moderation_status<>'hidden'
    ) then
      raise exception 'Invalid reply target';
    end if;
  end if;
  return new;
end
$vatra_original$),
 ('public."album_photo-preserve-source"()','a669e3c46b9e106bdcfe1f987126cde7','262644d628af716ad350dfdeb7a3de6c',$vatra_original$
declare old_visibility text; new_visibility text;
begin
 if tg_op='INSERT' then
  if split_part(new.media_path,'/',3)<>new.album_id::text then
   raise exception 'New photo must use its album storage path' using errcode='23514';
  end if;
  return new;
 end if;
 if (new.id,new.owner_vatra_id,new.media_path,new.created_at)
    is distinct from (old.id,old.owner_vatra_id,old.media_path,old.created_at) then
  raise exception 'Photo source is immutable' using errcode='23514';
 end if;
 if new.album_id is distinct from old.album_id then
  select a.visibility into old_visibility from public.photo_albums a
   where a.id=old.album_id and a.owner_vatra_id=old.owner_vatra_id;
  select a.visibility into new_visibility from public.photo_albums a
   where a.id=new.album_id and a.owner_vatra_id=new.owner_vatra_id;
  if old_visibility is null or new_visibility is null then
   raise exception 'Album unavailable' using errcode='42501';
  end if;
  if array_position(array['private','friends','public'],new_visibility)>
     array_position(array['private','friends','public'],old_visibility) then
   raise exception 'Moving a photo must not expand its audience' using errcode='23514';
  end if;
 end if;
 return new;
end $vatra_original$),
 ('public."avatar_comment-page"(bigint,text,text,integer,integer)','1d24a60d2c74ef239013dcef62b1e3b2','7ab48308f0676b46755cb9a60b1bd52b',$vatra_original$
 SELECT c.id,c.author_vatra_id,c.body,c.created_at,c.moderation_status,
  (SELECT count(*) FROM public."avatar_comment-likes" cl WHERE cl.comment_id=c.id) AS likes
 FROM public.avatar_comments c
 WHERE c.owner_vatra_id=p_owner AND c.avatar_path=p_avatar_path
  AND (p_sort='all' OR c.moderation_status='visible')
 ORDER BY
  CASE WHEN p_sort='relevant' AND EXISTS(
   SELECT 1 FROM public.friendships f
   JOIN public.accounts a ON a.user_id=(SELECT auth.uid())
   WHERE f.status='accepted'
    AND ((f.requester_id=a.vatra_id AND f.recipient_id=c.author_vatra_id)
     OR (f.recipient_id=a.vatra_id AND f.requester_id=c.author_vatra_id))
  ) THEN 1 ELSE 0 END DESC,
  CASE WHEN p_sort='relevant' THEN
   (SELECT count(*) FROM public."avatar_comment-likes" cl WHERE cl.comment_id=c.id)
  ELSE 0 END DESC,
  c.created_at DESC,c.id DESC
 LIMIT least(greatest(coalesce(p_limit,12),1),12)
 OFFSET least(greatest(coalesce(p_offset,0),0),10000)
$vatra_original$),
 ('public."avatar_description-preserve-source"()','0920f3184cce53407d87cbd85a7589c6','59ec6d5b53fc72002a02f963530f3af1',$vatra_original$
begin
 if (new.owner_vatra_id,new.avatar_path) is distinct from (old.owner_vatra_id,old.avatar_path) then
  raise exception 'Avatar source is immutable' using errcode='23514';
 end if;
 return new;
end $vatra_original$),
 ('public.comment_page(text,uuid,text,integer,integer)','c9215768265ac76d0b1837aa93aaeab3','83cad6b077667fdec481560657808502',$vatra_original$
 select c.id,c.author_vatra_id,c.body,c.created_at,c.moderation_status,
  (select count(*) from public."post_comment-likes" cl where cl.comment_id=c.id) as likes
 from public.post_comments c
 where c.post_kind=p_kind and c.post_id=p_post_id
  and c.parent_comment_id is null
  and (p_sort='all' or c.moderation_status='visible')
 order by
  case when p_sort='relevant' and exists (
   select 1 from public.friendships f
   join public.accounts a on a.user_id=(select auth.uid())
   where f.status='accepted'
    and ((f.requester_id=a.vatra_id and f.recipient_id=c.author_vatra_id)
     or (f.recipient_id=a.vatra_id and f.requester_id=c.author_vatra_id))
  ) then 1 else 0 end desc,
  case when p_sort='relevant' then
   (select count(*) from public."post_comment-likes" cl where cl.comment_id=c.id)
  else 0 end desc,
  c.created_at desc,c.id desc
 limit least(greatest(coalesce(p_limit,12),1),12)
 offset least(greatest(coalesce(p_offset,0),0),10000)
$vatra_original$),
 ('public."comment_reply-counts"(text,uuid,uuid[])','5bc22cad7c1d06743403dcfc18816620','bbce47f39320200bd39715112e556f78',$vatra_original$
  SELECT c.parent_comment_id AS parent_id, count(*)::bigint AS reply_count
  FROM public.post_comments AS c
  WHERE p_kind IN ('person', 'group')
    AND c.post_kind = p_kind
    AND c.post_id = p_post_id
    AND c.parent_comment_id = ANY(p_parents)
    AND cardinality(p_parents) BETWEEN 1 AND 24
  GROUP BY c.parent_comment_id
$vatra_original$),
 ('public."comment_thread-page"(text,uuid,text,integer,integer,uuid)','c4c21f1c77e8625c3a6dcbaab798269b','92e504b730d6aaed919059301957e1b5',$vatra_original$
 WITH friend_ids AS MATERIALIZED (
  SELECT CASE
   WHEN f.requester_id = a.vatra_id THEN f.recipient_id
   ELSE f.requester_id
  END AS friend_id
  FROM public.friendships f
  JOIN public.accounts a ON a.user_id = (SELECT auth.uid())
  WHERE p_parent IS NULL AND p_sort = 'relevant'
   AND f.status = 'accepted'
   AND (f.requester_id = a.vatra_id OR f.recipient_id = a.vatra_id)
 )
 SELECT c.id,c.author_vatra_id,c.body,c.created_at,c.moderation_status,
  comment_likes.likes,c.parent_comment_id,c.media_kind,c.media_path
 FROM public.post_comments c
 LEFT JOIN LATERAL (
  SELECT count(*)::bigint AS likes
  FROM public."post_comment-likes" cl
  WHERE cl.comment_id = c.id
 ) comment_likes ON true
 WHERE c.post_kind = p_kind AND c.post_id = p_post_id
  AND ((p_parent IS NULL AND c.parent_comment_id IS NULL)
    OR (p_parent IS NOT NULL AND c.parent_comment_id = p_parent))
  AND (p_sort = 'all' OR c.moderation_status = 'visible')
 ORDER BY
  CASE WHEN p_parent IS NOT NULL THEN c.created_at END ASC NULLS LAST,
  CASE WHEN p_parent IS NULL AND p_sort = 'relevant'
    AND c.author_vatra_id IN (SELECT friend_id FROM friend_ids)
   THEN 1 ELSE 0 END DESC,
  CASE WHEN p_parent IS NULL AND p_sort = 'relevant'
   THEN comment_likes.likes ELSE 0 END DESC,
  c.created_at DESC,c.id DESC
 LIMIT least(greatest(coalesce(p_limit,12),1),12)
 OFFSET least(greatest(coalesce(p_offset,0),0),10000)
$vatra_original$),
 ('public."post_engagement-page"(jsonb)','cf3fa2b3b7788fd0333283ae33c0746f','1bba3c2eddb2ad41ad152d1ab1f889bb',$vatra_original$
 with requested as materialized (
  select distinct p.kind as post_kind, p.id as post_id
  from jsonb_to_recordset(case
   when jsonb_typeof(p_posts)='array' and jsonb_array_length(p_posts) between 1 and 24
    then p_posts else '[]'::jsonb end) as p(kind text,id uuid)
  where p.kind in ('person','group') and p.id is not null
 ),
 visible as materialized (
  select p.post_kind,p.post_id
  from requested p
  where (p.post_kind='person' and exists (
    select 1 from public.feed_posts f where f.id=p.post_id
  )) or (p.post_kind='group' and exists (
    select 1 from public.community_posts g where g.id=p.post_id
  ))
 ),
 likes as (
  select l.post_kind,l.post_id,count(*)::bigint as n,
   coalesce(bool_or(l.liker_id=(select auth.uid())),false) as mine
  from public.post_likes l
  join visible p on p.post_kind=l.post_kind and p.post_id=l.post_id
  group by l.post_kind,l.post_id
 ),
 comments as (
  select c.post_kind,c.post_id,count(*)::bigint as n
  from public.post_comments c
  join visible p on p.post_kind=c.post_kind and p.post_id=c.post_id
  group by c.post_kind,c.post_id
 ),
 shares as (
  select f.shared_post_kind as post_kind,f.shared_post_id as post_id,count(*)::bigint as n
  from public.feed_posts f
  join visible p on p.post_kind=f.shared_post_kind and p.post_id=f.shared_post_id
  where f.archived_at is null
  group by f.shared_post_kind,f.shared_post_id
 ),
 saves as (
  select s.post_kind,s.post_id,true as mine
  from public.post_saves s
  join visible p on p.post_kind=s.post_kind and p.post_id=s.post_id
  where s.owner_vatra_id in (
   select a.vatra_id from public.accounts a where a.user_id=(select auth.uid())
  )
  group by s.post_kind,s.post_id
 )
 select p.post_kind,p.post_id,
  coalesce(l.n,0)::bigint,coalesce(c.n,0)::bigint,coalesce(sh.n,0)::bigint,
  coalesce(l.mine,false),coalesce(s.mine,false)
 from visible p
 left join likes l on l.post_kind=p.post_kind and l.post_id=p.post_id
 left join comments c on c.post_kind=p.post_kind and c.post_id=p.post_id
 left join shares sh on sh.post_kind=p.post_kind and sh.post_id=p.post_id
 left join saves s on s.post_kind=p.post_kind and s.post_id=p.post_id
$vatra_original$),
 ('public."scheduled_post-guard"()','4e44fb97c074d3c7e3894ca168d6b17b','3f2c755c356553ce1e7da1f4e99b3f5e',$vatra_original$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.publish_at<=now()+interval '2 minutes' THEN
   RAISE EXCEPTION 'Schedule at least two minutes in advance' USING ERRCODE='23514';
  END IF;
  IF NEW.status<>'queued' OR NEW.attempts<>0
   OR NEW."published_post-id" IS NOT NULL
   OR NEW.last_error IS NOT NULL OR NEW."next_attempt-at" IS NOT NULL THEN
   RAISE EXCEPTION 'Only an untouched pending post may be scheduled' USING ERRCODE='23514';
  END IF;
  NEW.created_at=now();
 ELSIF (SELECT auth.uid()) IS NOT NULL THEN
  IF NEW.author_id IS DISTINCT FROM OLD.author_id
    OR NEW.author_vatra_id IS DISTINCT FROM OLD.author_vatra_id
    OR NEW.created_at IS DISTINCT FROM OLD.created_at
    OR NEW."published_post-id" IS DISTINCT FROM OLD."published_post-id"
    OR NEW.attempts IS DISTINCT FROM OLD.attempts
    OR NEW.last_error IS DISTINCT FROM OLD.last_error
    OR NEW."next_attempt-at" IS DISTINCT FROM OLD."next_attempt-at" THEN
   RAISE EXCEPTION 'Protected schedule fields cannot be edited' USING ERRCODE='42501';
  END IF;
  IF OLD.status<>'queued' OR NEW.status NOT IN ('queued','cancelled') THEN
   RAISE EXCEPTION 'Only pending schedules can be changed or cancelled' USING ERRCODE='23514';
  END IF;
  IF NEW.status='queued' AND NEW.publish_at<=now()+interval '2 minutes' THEN
   RAISE EXCEPTION 'Schedule at least two minutes in advance' USING ERRCODE='23514';
  END IF;
 END IF;
 IF NEW.poll IS NOT NULL AND NULLIF(NEW.poll->>'closes_at','') IS NOT NULL
  AND (NEW.poll->>'closes_at')::timestamptz <= NEW.publish_at THEN
  RAISE EXCEPTION 'Poll must end after publication time' USING ERRCODE='23514';
 END IF;
 NEW.updated_at=now();
 RETURN NEW;
END;
$vatra_original$),
 ('scheduler."publish_due-posts"()','286e305640d6e15940a97a6707bf9bff','824d54d699635f5fe44ef99642202e75',$vatra_original$
DECLARE queued public."scheduled_feed-posts"%ROWTYPE; new_post uuid; published_count integer:=0;
BEGIN
 FOR queued IN
  SELECT * FROM public."scheduled_feed-posts"
   WHERE status='queued' AND publish_at<=now()
    AND coalesce("next_attempt-at",publish_at)<=now()
   ORDER BY publish_at,id LIMIT 25 FOR UPDATE SKIP LOCKED
 LOOP
  BEGIN
   -- The worker bypasses RLS, so enforce the same account moderation gate
   -- for the actual author rather than the worker's (empty) auth.uid().
   IF NOT EXISTS (
    SELECT 1 FROM public.accounts a
     WHERE a.user_id=queued.author_id AND a.vatra_id=queued.author_vatra_id
   ) OR EXISTS (
    SELECT 1 FROM public.account_states s WHERE s.vatra_id=queued.author_vatra_id
     AND (s.state='deleted' OR (s.state='blocked'
      AND (s.blocked_until IS NULL OR s.blocked_until>now())))
   ) THEN
    UPDATE public."scheduled_feed-posts"
     SET status='failed',last_error='Author account is not active',
      "next_attempt-at"=NULL,updated_at=now()
     WHERE id=queued.id;
    CONTINUE;
   END IF;
   INSERT INTO public.feed_posts(author_id,author_vatra_id,body,visibility,media_items,poll)
    VALUES(queued.author_id,queued.author_vatra_id,queued.body,queued.visibility,queued.media_items,queued.poll)
    RETURNING id INTO new_post;
   UPDATE public."scheduled_feed-posts"
    SET status='published',"published_post-id"=new_post,updated_at=now(),last_error=NULL
    WHERE id=queued.id;
   published_count:=published_count+1;
  EXCEPTION WHEN others THEN
   UPDATE public."scheduled_feed-posts"
    SET attempts=least(attempts+1,5),
        status=CASE WHEN attempts>=4 THEN 'failed' ELSE 'queued' END,
        "next_attempt-at"=now()+interval '5 minutes',
        last_error=left(SQLERRM,400),updated_at=now()
    WHERE id=queued.id;
  END;
 END LOOP;
 RETURN published_count;
END;
$vatra_original$),
 ('admin_private.my_restriction()','890474e48c415222068a4dcb55f3a707','d0ef2b1fab0f71d6027de9fee178fa54',$vatra_original$
 select jsonb_build_object('reason',b.reason,'description',b.description,'blocked_at',b.blocked_at,'blocked_until',s.blocked_until)
 from public.accounts a join public.account_states s using(vatra_id) join admin_private.account_restrictions b using(vatra_id)
 where a.user_id=auth.uid() and s.state='blocked' and s.blocked_until>now() and b.blocked_until=s.blocked_until
$vatra_original$),
 ('admin_private.verification_submit(text)','5aaa8693f8b27aee6a74365693ae526d','45124434884f0d593ae9c37d39e9917d',$vatra_original$
declare a public.accounts%rowtype; st jsonb; msg text:=btrim(coalesce(p_statement,''));
begin
 if auth.uid() is null then raise exception 'Member required' using errcode='42501'; end if;
 select * into a from public.accounts where user_id=auth.uid() for update;
 if not found then raise exception 'Member required' using errcode='42501'; end if;
 st:=admin_private.verification_state();
 if st->>'status' in ('verified','pending') then return st; end if;
 if not (st->>'eligible')::boolean then raise exception 'Verification requirements not met' using errcode='42501'; end if;
 if st->>'status'='rejected' and (st->>'retry_at')::timestamptz>now() then raise exception 'Please wait before applying again'; end if;
 if char_length(msg)<10 or char_length(msg)>1500 then raise exception 'Invalid application text'; end if;
 insert into public.verification_requests(vatra_id,statement) values(a.vatra_id,msg)
 on conflict(vatra_id) do update set request_id=gen_random_uuid(),statement=excluded.statement,status='pending',submitted_at=now(),decided_at=null;
 return admin_private.verification_state();
end; $vatra_original$),
 ('guest_private.active_member(bigint)','8273c7c81f923dc459f54db74f1f5827','0adbbada531261406560f0bd51a1df49',$vatra_original$
 select auth.uid() is null and exists(select 1 from public.member_directory d where d.vatra_id=member_id) and not exists(select 1 from public.account_states s where s.vatra_id=member_id)
$vatra_original$),
 ('guest_private.public_name(bigint)','6378a9aa4595fe21dc3f0dcd56571c1d','ecef5a666e57a5d612e31d823746fa92',$vatra_original$
 select guest_private.active_member(member_id) and exists(select 1 from public.profile_preferences p where p.vatra_id=member_id and p.profile_visibility='public')
$vatra_original$),
 ('private."assign_member-id"()','9014c6a85d34bcf1dfc7ef0fee1341ed','a1e5c2f6379bb7d878345fb0646c3644',$vatra_original$
declare new_number bigint;
begin
 if lower(new.email)='admin@vatra.example'
    and new.raw_app_meta_data->'vatra_service_account'='true'::jsonb then
   return new;
 end if;
 update private.id_counter set last_assigned=last_assigned+1 where singleton=true returning last_assigned into new_number;
 if new_number is null then raise exception 'VATRA ID counter missing'; end if;
 insert into public.accounts(user_id,vatra_id) values(new.id,new_number);
 insert into public.member_directory(vatra_id) values(new_number);
 return new;
end;
$vatra_original$),
 ('private."publish_registered-vatra-name"()','ed86f2e56da02765ea62f14c3e504e19','6289928711c3468877c687b2d83de05b',$vatra_original$
declare registered_name text;
begin
 select left(btrim(concat_ws(' ',
   nullif(btrim(u.raw_user_meta_data->>'first_name'),''),
   nullif(btrim(u.raw_user_meta_data->>'last_name'),'')
 )),80) into registered_name
 from public.accounts a
 join auth.users u on u.id=a.user_id
 where a.vatra_id=new.vatra_id;
 if char_length(coalesce(registered_name,'')) between 2 and 80 then
  insert into public.public_profiles(vatra_id,display_name)
  values(new.vatra_id,registered_name)
  on conflict(vatra_id) do nothing;
 end if;
 return new;
end; $vatra_original$),
 ('private."record_deleted-account"()','d1a029116342f2eabb7973fffea26a6b','589d93c773fad5250a332425b513713a',$vatra_original$
begin
 insert into public.account_states(vatra_id,state,blocked_until,changed_at)
 values(old.vatra_id,'deleted',null,now())
 on conflict(vatra_id) do update set state='deleted',blocked_until=null,changed_at=now();
 return old;
end $vatra_original$),
 ('private."sync_account-state"()','c8e6f6bbd995ae8f5f914571be93d2e7','9407b5407ce770ba52813ff2beb80729',$vatra_original$
declare v_id bigint;
begin
 select a.vatra_id into v_id from public.accounts a where a.user_id = new.id;
 if v_id is null then return new; end if;
 if new.deleted_at is not null then
   insert into public.account_states(vatra_id,state,blocked_until,changed_at)
   values(v_id,'deleted',null,now())
   on conflict(vatra_id) do update set state='deleted',blocked_until=null,changed_at=now();
 elsif new.banned_until is not null and new.banned_until > now() then
   insert into public.account_states(vatra_id,state,blocked_until,changed_at)
   values(v_id,'blocked',new.banned_until,now())
   on conflict(vatra_id) do update set state='blocked',blocked_until=excluded.blocked_until,changed_at=now();
 else
   delete from public.account_states where vatra_id=v_id and state='blocked';
 end if;
 return new;
end $vatra_original$),
 ('private."sync_public-post-liker"()','bd13a1b5f6bfd69774bfc3a59fe2006f','0e02b863adaa045c53cc0e99cf57c98d',$vatra_original$
declare member_id bigint;
begin
 if tg_op='DELETE' then
  select a.vatra_id into member_id from public.accounts a where a.user_id=old.liker_id;
  if member_id is not null then
   delete from public."post_like-members"
   where post_kind=old.post_kind and post_id=old.post_id and "liker_member-id"=member_id;
  end if;
  return old;
 end if;
 select a.vatra_id into member_id from public.accounts a where a.user_id=new.liker_id;
 if member_id is not null then
  insert into public."post_like-members"(post_kind,post_id,"liker_member-id",liked_at)
  values(new.post_kind,new.post_id,member_id,new.created_at)
  on conflict(post_kind,post_id,"liker_member-id")
  do update set liked_at=excluded.liked_at;
 end if;
 return new;
end $vatra_original$),
 ('public.validate_vote()','1ba67fbec233e4d3d4357d16a3ba815d','187172078210b0751200740141a456f1',$vatra_original$
DECLARE poll_data jsonb; vote_index smallint;
BEGIN
 -- Direct client withdrawals are checked by the DELETE policy. Do not
 -- block FK cascades when a voter or post is removed, even for closed polls.
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 IF NEW.voter_id IS DISTINCT FROM (SELECT auth.uid()) THEN
  RAISE EXCEPTION 'Vote must belong to the signed-in account' USING ERRCODE='42501';
 END IF;
 IF TG_OP='UPDATE' AND (NEW.post_id IS DISTINCT FROM OLD.post_id
  OR NEW.voter_id IS DISTINCT FROM OLD.voter_id
  OR NEW."voter_member-id" IS DISTINCT FROM OLD."voter_member-id"
  OR NEW.created_at IS DISTINCT FROM OLD.created_at) THEN
  RAISE EXCEPTION 'Vote identity cannot change' USING ERRCODE='23514';
 END IF;
 SELECT p.poll INTO poll_data FROM public.feed_posts p
  WHERE p.id=NEW.post_id AND p.archived_at IS NULL;
 IF poll_data IS NULL THEN RAISE EXCEPTION 'Poll is unavailable' USING ERRCODE='23514'; END IF;
 IF NULLIF(poll_data->>'closes_at','') IS NOT NULL
  AND (poll_data->>'closes_at')::timestamptz <= now() THEN
  RAISE EXCEPTION 'Poll is closed' USING ERRCODE='23514';
 END IF;
 IF TG_OP='UPDATE' AND (poll_data->>'allow_revote')::boolean IS FALSE THEN
  RAISE EXCEPTION 'The poll author disabled changing votes' USING ERRCODE='23514';
 END IF;
 IF coalesce(cardinality(NEW.choices),0)<1 OR cardinality(NEW.choices)>10
  OR ((poll_data->>'multiple')::boolean IS FALSE AND cardinality(NEW.choices)<>1)
  OR cardinality(NEW.choices)<>(SELECT count(DISTINCT c) FROM unnest(NEW.choices) AS c) THEN
  RAISE EXCEPTION 'Invalid number of choices' USING ERRCODE='23514';
 END IF;
 FOREACH vote_index IN ARRAY NEW.choices LOOP
  IF vote_index IS NULL OR vote_index<0
    OR vote_index>=jsonb_array_length(poll_data->'options') THEN
   RAISE EXCEPTION 'Choice is outside poll options' USING ERRCODE='23514';
  END IF;
 END LOOP;
 IF TG_OP='INSERT' THEN
  SELECT a.vatra_id INTO NEW."voter_member-id" FROM public.accounts a
   WHERE a.user_id=NEW.voter_id;
  IF NEW."voter_member-id" IS NULL THEN
   RAISE EXCEPTION 'Voter account is unavailable' USING ERRCODE='42501';
  END IF;
  NEW.created_at=now();
 END IF;
 NEW.updated_at=now();
 RETURN NEW;
END;
$vatra_original$),
 ('restriction_private.read_notice(text,text)','ecd4eaa63fdca4a61c45121d0cab23d7','1d37d127d19710aed1df218a599a4b90',$vatra_original$
declare vid bigint; stamp timestamptz:=clock_timestamp(); result jsonb;
begin
 if p_email is null or char_length(p_email)>254 or p_email<>lower(btrim(p_email))
 or p_code is null or p_code !~ '^[0-9]{6,10}$' then return null; end if;
 select a.vatra_id into vid from auth.users u
 join public.accounts a on a.user_id=u.id
 join public.account_states s on s.vatra_id=a.vatra_id
 join admin_private.account_restrictions b on b.vatra_id=a.vatra_id
 where u.email=p_email and u.aud='authenticated' and not coalesce(u.is_sso_user,false)
 and u.email_confirmed_at is not null and u.deleted_at is null
 and s.state='blocked' and s.blocked_until>stamp and s.blocked_until=b.blocked_until and u.banned_until=s.blocked_until
 and u.recovery_sent_at>=b.blocked_at and u.recovery_sent_at between stamp-interval '5 minutes' and stamp;
 if vid is null then return null; end if;
 -- Serialize attempts per restricted account. A resend must not reset this window.
 update admin_private.account_restrictions b
 set notice_attempts=case when b."notice_window-at" is null or b."notice_window-at"<=stamp-interval '30 minutes' then 1 else b.notice_attempts+1 end,
 "notice_window-at"=case when b."notice_window-at" is null or b."notice_window-at"<=stamp-interval '30 minutes' then stamp else b."notice_window-at" end
 where b.vatra_id=vid and (b."notice_window-at" is null or b."notice_window-at"<=stamp-interval '30 minutes' or b.notice_attempts<5);
 if not found then return null; end if;
 -- A fresh Auth email code is proof of mailbox ownership only. Never create a session,
 -- return a recovery token or modify the managed Auth credential/token records.
 update admin_private.account_restrictions b
 set "notice_used-sent-at"=u.recovery_sent_at
 from public.accounts a join auth.users u on u.id=a.user_id
 join public.account_states s on s.vatra_id=a.vatra_id
 where b.vatra_id=vid and a.vatra_id=b.vatra_id and u.email=p_email
 and u.aud='authenticated' and not coalesce(u.is_sso_user,false)
 and u.email_confirmed_at is not null and u.deleted_at is null
 and s.state='blocked' and s.blocked_until>stamp and b.blocked_until=s.blocked_until and u.banned_until=s.blocked_until
 and u.recovery_sent_at>=b.blocked_at and u.recovery_sent_at between stamp-interval '5 minutes' and stamp
 and b."notice_used-sent-at" is distinct from u.recovery_sent_at
 and u.recovery_token in (encode(sha224(convert_to(u.email||p_code,'UTF8')),'hex'),'pkce_'||encode(sha224(convert_to(u.email||p_code,'UTF8')),'hex'))
 returning jsonb_build_object('reason',b.reason,'description',b.description,'blocked_at',b.blocked_at,'blocked_until',b.blocked_until) into result;
 return result;
end;
$vatra_original$),
 ('security_private.allowed()','d6fe9a935ab148e0d85043e54fa7996c','f0cdee401a0ac00c3cc434dc8beb810d',$vatra_original$
 select not exists(select 1 from public.accounts a join public.account_states s on s.vatra_id=a.vatra_id where a.user_id=auth.uid() and (s.state='deleted' or (s.state='blocked' and (s.blocked_until is null or s.blocked_until>now()))))
$vatra_original$);
 if (select count(*) from vatra_rollback_columns)<>51 or (select count(*) from vatra_rollback_routines)<>41 then raise exception 'Rollback inventory incomplete'; end if;
 for r in select distinct schema_name,relation_name from vatra_rollback_columns order by schema_name,relation_name loop
  t:=to_regclass(format('%I.%I',r.schema_name,r.relation_name));
  select relkind into strict kind from pg_class where oid=t and relowner=current_user::regrole and relkind in ('r','v');
  if kind='r' then execute format('lock table %I.%I in access exclusive mode',r.schema_name,r.relation_name); end if;
 end loop;
 for r in select * from vatra_rollback_columns loop
  t:=to_regclass(format('%I.%I',r.schema_name,r.relation_name));
  if not exists(select 1 from pg_attribute where attrelid=t and attname=r.new_name and attnum>0 and not attisdropped)
   or exists(select 1 from pg_attribute where attrelid=t and attname=r.old_name and attnum>0 and not attisdropped)
  then raise exception 'Rollback column state drift: %.%.%',r.schema_name,r.relation_name,r.new_name; end if;
 end loop;
 for r in select * from vatra_rollback_routines loop
  f:=to_regprocedure(r.signature);
  if md5(r.original_body)<>r.original_hash or not exists(select 1 from pg_proc where oid=f and proowner=current_user::regrole and md5(prosrc)=r.canonical_hash)
  then raise exception 'Rollback routine source drift: %',r.signature; end if;
 end loop;
 for r in select * from vatra_rollback_columns order by schema_name,relation_name,old_name loop
  t:=to_regclass(format('%I.%I',r.schema_name,r.relation_name));
  select relkind into strict kind from pg_class where oid=t;
  select attnum,to_jsonb(x)-'attname' into strict a,before_meta from pg_attribute x where attrelid=t and attname=r.new_name and not attisdropped;
  select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into deps_before from pg_depend d where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=a;
  execute format('alter %s %I.%I rename column %I to %I',case when kind='v' then 'view' else 'table' end,r.schema_name,r.relation_name,r.new_name,r.old_name);
  select to_jsonb(x)-'attname' into strict after_meta from pg_attribute x where attrelid=t and attnum=a and attname=r.old_name;
  select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into deps_after from pg_depend d where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=a;
  if before_meta is distinct from after_meta or deps_before is distinct from deps_after then raise exception 'Rollback column metadata drift: %.%',r.relation_name,r.old_name; end if;
  changed:=changed+1;
 end loop;
 for r in select * from vatra_rollback_routines order by signature loop
  f:=to_regprocedure(r.signature);
  select to_jsonb(p)-'prosrc',p.prosrc into strict before_meta,src from pg_proc p where oid=f and proowner=current_user::regrole and md5(prosrc)=r.canonical_hash;
  definition:=pg_get_functiondef(f);
  if (length(definition)-length(replace(definition,src,'')))/length(src)<>1 then raise exception 'Rollback definition drift: %',r.signature; end if;
  execute replace(definition,src,r.original_body);
  select to_jsonb(p)-'prosrc',p.prosrc into strict after_meta,src from pg_proc p where oid=f;
  if before_meta is distinct from after_meta or src is distinct from r.original_body then raise exception 'Rollback routine metadata drift: %',r.signature; end if;
  routines_changed:=routines_changed+1;
 end loop;
 if changed<>51 or routines_changed<>41 then raise exception 'Incomplete rollback'; end if;
end
$rollback_all$;
notify pgrst,'reload schema';
