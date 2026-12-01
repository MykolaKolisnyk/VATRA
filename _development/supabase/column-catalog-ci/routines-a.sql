CREATE OR REPLACE FUNCTION admin_private."can_read-report-photo"(p_bucket text, p_path text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION admin_private.current_staff()
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r text;
begin
 if auth.uid() is null then raise exception 'VATRA session required' using errcode='42501'; end if;
 select s.role into r from admin_private.admin_staff s join auth.users u on u.id=s.user_id
 where s.user_id=auth.uid() and u.email_confirmed_at is not null and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
 and exists(select 1 from auth.sessions z where z.user_id=u.id and z.id::text=auth.jwt()->>'session_id' and (z.not_after is null or z.not_after>now()));
 if r is null then raise exception 'Administrator access denied' using errcode='42501'; end if;
 return r;
end; $function$;

CREATE OR REPLACE FUNCTION admin_private.lock_panel()
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 perform admin_private.current_staff();
 update admin_private.admin_staff set "unlocked_session-id"=null,unlocked_until=null where user_id=auth.uid() and "unlocked_session-id"::text=auth.jwt()->>'session_id';
 return true;
end; $function$;

CREATE OR REPLACE FUNCTION admin_private.mutate(p_action text, p_target text, p_value text, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end; $function$;

CREATE OR REPLACE FUNCTION admin_private.my_restriction()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select jsonb_build_object('reason',b.reason,'description',b.description,'blocked_at',b.blocked_at,'blocked_until',s.blocked_until)
 from public.accounts a join public.account_states s using(vatra_id) join admin_private.account_restrictions b using(vatra_id)
 where a.user_id=auth.uid() and s.state='blocked' and s.blocked_until>now() and b.blocked_until=s.blocked_until
$function$;

CREATE OR REPLACE FUNCTION admin_private.read_data(p_section text, p_search text, p_filter text, p_offset integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end; $function$;

CREATE OR REPLACE FUNCTION admin_private.require_staff()
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r text;
begin
 r:=admin_private.current_staff();
 if not exists(select 1 from admin_private.admin_staff x where x.user_id=auth.uid() and x."unlocked_session-id"::text=auth.jwt()->>'session_id' and x.unlocked_until>now()) then
  raise exception 'Administrator access key required' using errcode='42501';
 end if;
 return r;
end; $function$;

CREATE OR REPLACE FUNCTION admin_private.unlock(p_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r text; k admin_private.admin_staff%rowtype; sid uuid;
begin
 r:=admin_private.current_staff();
 sid:=(auth.jwt()->>'session_id')::uuid;
 select * into k from admin_private.admin_staff where user_id=auth.uid() for update;
 if not found then return jsonb_build_object('ok',false,'code','key_not_configured'); end if;
 if k.locked_until>now() then return jsonb_build_object('ok',false,'code','locked'); end if;
 if k.locked_until is not null then k.failures:=0; end if;
 -- The dedicated owner uses the password already verified by Supabase Auth.
 -- Do not copy Auth password hashes or accept OTP/recovery/OAuth as password login.
 if k.role='owner' and k.key_hash is null and exists(
  select 1 from auth.users u where u.id=auth.uid() and lower(u.email)='admin@vatra.example'
 ) then
  if (auth.jwt()->>'client_id') is not null or not exists(
   select 1 from jsonb_array_elements(case when jsonb_typeof(auth.jwt()->'amr')='array' then auth.jwt()->'amr' else '[]'::jsonb end) m
   where m->>'method'='password'
   and case when (m->>'timestamp') ~ '^[0-9]{1,12}$' then
     (m->>'timestamp')::numeric between extract(epoch from now())-300 and extract(epoch from now())+30
     else false end
  ) then return jsonb_build_object('ok',false,'code','fresh_password_required'); end if;
 else
  if k.key_hash is null then return jsonb_build_object('ok',false,'code','key_not_configured'); end if;
  if p_key is null or octet_length(p_key)>72 or length(p_key)<18 or extensions.crypt(p_key,k.key_hash) is distinct from k.key_hash then
   update admin_private.admin_staff set failures=least(k.failures+1,5),locked_until=case when k.failures+1>=5 then now()+interval '10 minutes' else null end where user_id=auth.uid();
   return jsonb_build_object('ok',false,'code','invalid');
  end if;
 end if;
 update admin_private.admin_staff set failures=0,locked_until=null,"unlocked_session-id"=sid,unlocked_until=now()+interval '30 minutes' where user_id=auth.uid();
 insert into admin_private.admin_audit(actor,action,target,reason) values(auth.uid(),'admin_unlock',auth.uid()::text,'Access key verified');
 return jsonb_build_object('ok',true,'role',r,'expires_in',1800);
end; $function$;

CREATE OR REPLACE FUNCTION admin_private.verification_state()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end; $function$;

CREATE OR REPLACE FUNCTION admin_private.verification_submit(p_statement text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end; $function$;

CREATE OR REPLACE FUNCTION guest_private.active_member(member_id bigint)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select auth.uid() is null and exists(select 1 from public.member_directory d where d.vatra_id=member_id) and not exists(select 1 from public.account_states s where s.vatra_id=member_id)
$function$;

CREATE OR REPLACE FUNCTION guest_private.public_name(member_id bigint)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select guest_private.active_member(member_id) and exists(select 1 from public.profile_preferences p where p.vatra_id=member_id and p.profile_visibility='public')
$function$;

CREATE OR REPLACE FUNCTION internal."award_beta-member-gift"()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION internal."award_welcome-gift"()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 insert into public.profile_gifts(recipient_vatra_id,gift_code,created_at)
 values (new.vatra_id,'first_flame',new.created_at)
 on conflict (recipient_vatra_id,gift_code) do nothing;
 return new;
end;
$function$;

CREATE OR REPLACE FUNCTION market_private.guard_listing()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;

CREATE OR REPLACE FUNCTION market_private.is_moderator()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$select exists(select 1 from public.marketplace_moderators where user_id=(select auth.uid()))$function$;

CREATE OR REPLACE FUNCTION market_private.is_suspended(p_seller bigint)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$select exists(select 1 from public.marketplace_suspensions s where s.seller_vatra_id=p_seller)$function$;

CREATE OR REPLACE FUNCTION market_private."log_case-resolution"()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if tg_op='INSERT' then
  insert into public."marketplace_moderation-history"(listing_id,seller_vatra_id,actor_id,event,reason)
  values(new.listing_id,new.seller_vatra_id,auth.uid(),new.kind||'_submitted','');
 elsif new.state is distinct from old.state or new.resolution is distinct from old.resolution then
  insert into public."marketplace_moderation-history"(listing_id,seller_vatra_id,actor_id,event,reason)
  values(new.listing_id,new.seller_vatra_id,auth.uid(),new.kind||'_'||new.state,'');
 end if;
 return new;
end $function$;

CREATE OR REPLACE FUNCTION market_private.log_listing()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if tg_op='INSERT' then
  insert into public."marketplace_moderation-history"(listing_id,seller_vatra_id,actor_id,event,reason) values(new.id,new.seller_vatra_id,auth.uid(),'pending',array_to_string(new.moderation_flags,', '));
 elsif new.moderation_status is distinct from old.moderation_status or new.moderation_reason is distinct from old.moderation_reason then
  insert into public."marketplace_moderation-history"(listing_id,seller_vatra_id,actor_id,event,reason) values(new.id,new.seller_vatra_id,auth.uid(),new.moderation_status,new.moderation_reason);
 end if;
 return new;
end $function$;

CREATE OR REPLACE FUNCTION market_private.log_suspension()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if tg_op='INSERT' then
  insert into public."marketplace_moderation-history"(seller_vatra_id,actor_id,event,reason) values(new.seller_vatra_id,auth.uid(),'suspended',new.reason);
  return new;
 end if;
 insert into public."marketplace_moderation-history"(seller_vatra_id,actor_id,event,reason) values(old.seller_vatra_id,auth.uid(),'unsuspended',old.reason);
 return old;
end $function$;

CREATE OR REPLACE FUNCTION market_private."set_case-seller"()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 select seller_vatra_id into new.seller_vatra_id from public.marketplace_listings where id=new.listing_id;
 if new.seller_vatra_id is null then raise exception 'VATRA_MARKET_LISTING_UNAVAILABLE';end if;
 return new;
end $function$;

CREATE OR REPLACE FUNCTION market_private."verify_listing-images"()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare path text;
begin
 for path in select distinct p from unnest(array_append(new.image_paths,new.image_path)) as paths(p) where p is not null loop
  if not exists(select 1 from storage.objects o where o.bucket_id='marketplace-images' and o.name=path) then
   raise exception 'VATRA_MARKET_IMAGE_NOT_UPLOADED';
  end if;
 end loop;
 return new;
end $function$;

CREATE OR REPLACE FUNCTION private."assign_member-id"()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION private."emit_member-notification"()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION private."notify_friend-declined"()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION private."on_person-post-delete"()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;

CREATE OR REPLACE FUNCTION private."on_post-comment-delete"()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if tg_op<>'DELETE' or tg_relid<>'public.post_comments'::regclass then raise exception 'Invalid trigger'; end if;
 if old.post_kind='person' then
  perform private."queue_post-media"(old.author_vatra_id,'comments',old.media_kind,old.media_path);
  delete from public.member_notifications where target_kind='post_comment' and target_id=old.id;
 end if;
 return old;
end $function$;

CREATE OR REPLACE FUNCTION private."publish_registered-vatra-name"()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end; $function$;

CREATE OR REPLACE FUNCTION private."queue_post-media"(p_owner bigint, p_folder text, p_kind text, p_path text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if p_folder not in ('posts','comments') or p_owner is null or p_kind not in ('image','video') or p_path is null then return; end if;
 if p_path !~ ('^'||p_owner::text||'/'||p_folder||'/[a-f0-9-]{36}[.]'||case when p_kind='image' then '(jpg|png|webp)$' else '(mp4|webm)$' end) then return; end if;
 insert into private."post_media-cleanup-queue"(bucket,object_path)
 values(case when p_kind='image' then 'post-images' else 'videos' end,p_path)
 on conflict(bucket,object_path) do nothing;
end $function$;

CREATE OR REPLACE FUNCTION private."record_deleted-account"()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 insert into public.account_states(vatra_id,state,blocked_until,changed_at)
 values(old.vatra_id,'deleted',null,now())
 on conflict(vatra_id) do update set state='deleted',blocked_until=null,changed_at=now();
 return old;
end $function$;

CREATE OR REPLACE FUNCTION private."stamp_profile-presence"()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION private."sync_account-state"()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;

CREATE OR REPLACE FUNCTION private."sync_public-post-liker"()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;

CREATE OR REPLACE FUNCTION private."validate_comment-reply"()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.admin_lock()
 RETURNS boolean
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select admin_private.lock_panel(); $function$;

CREATE OR REPLACE FUNCTION public.admin_mutate(p_action text, p_target text, p_value text, p_reason text)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select admin_private.mutate(p_action,p_target,p_value,p_reason); $function$;

CREATE OR REPLACE FUNCTION public.admin_read(p_section text, p_search text DEFAULT ''::text, p_filter text DEFAULT ''::text, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select admin_private.read_data(p_section,p_search,p_filter,p_offset); $function$;

CREATE OR REPLACE FUNCTION public.admin_unlock(p_key text)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select admin_private.unlock(p_key); $function$;

CREATE OR REPLACE FUNCTION public."album_photo-preserve-source"()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
end $function$;

