-- Disposable synthetic admin metadata fixture only; no production rows or credentials.
create schema auth;
create schema admin_private;
create schema extensions;
create extension pgcrypto with schema extensions;
grant usage on schema admin_private to authenticated;
create function auth.uid() returns uuid language sql stable as $fn$ select (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid $fn$;
create function auth.jwt() returns jsonb language sql stable as $fn$ select nullif(current_setting('request.jwt.claims',true),'')::jsonb $fn$;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,deleted_at timestamptz,banned_until timestamptz);
create table auth.sessions(id uuid primary key,user_id uuid not null references auth.users(id),not_after timestamptz);
create table admin_private.admin_staff(
 user_id uuid primary key references auth.users(id) on delete cascade,
 role text not null,created_at timestamptz not null default now(),key_hash text,
 failures integer not null default 0,locked_until timestamptz,unlocked_session_id uuid,unlocked_until timestamptz,
 constraint "admin_staff-check" check ((unlocked_session_id is null) = (unlocked_until is null)),
 constraint "admin_staff-failures-check" check (failures>=0 and failures<=5),
 constraint "admin_staff-role-check" check (role=any(array['owner'::text,'moderator'::text,'analyst'::text]))
);
create table admin_private.admin_audit(actor uuid,action text,target text,reason text);
alter table admin_private.admin_staff enable row level security;
revoke all on admin_private.admin_staff from public,anon,authenticated;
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
revoke all on function admin_private.current_staff() from public,anon,authenticated;


CREATE OR REPLACE FUNCTION admin_private.lock_panel()
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 perform admin_private.current_staff();
 update admin_private.admin_staff set unlocked_session_id=null,unlocked_until=null where user_id=auth.uid() and unlocked_session_id::text=auth.jwt()->>'session_id';
 return true;
end; $function$;
revoke all on function admin_private.lock_panel() from public,anon,authenticated;
grant execute on function admin_private.lock_panel() to authenticated;

CREATE OR REPLACE FUNCTION admin_private.require_staff()
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r text;
begin
 r:=admin_private.current_staff();
 if not exists(select 1 from admin_private.admin_staff x where x.user_id=auth.uid() and x.unlocked_session_id::text=auth.jwt()->>'session_id' and x.unlocked_until>now()) then
  raise exception 'Administrator access key required' using errcode='42501';
 end if;
 return r;
end; $function$;
revoke all on function admin_private.require_staff() from public,anon,authenticated;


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
 update admin_private.admin_staff set failures=0,locked_until=null,unlocked_session_id=sid,unlocked_until=now()+interval '30 minutes' where user_id=auth.uid();
 insert into admin_private.admin_audit(actor,action,target,reason) values(auth.uid(),'admin_unlock',auth.uid()::text,'Access key verified');
 return jsonb_build_object('ok',true,'role',r,'expires_in',1800);
end; $function$;
revoke all on function admin_private.unlock(text) from public,anon,authenticated;
grant execute on function admin_private.unlock(text) to authenticated;

-- Synthetic dependencies. No live user rows or production credentials.
set local search_path=public,pg_catalog;
create schema private;
create schema market_private;
create schema security_private;
create schema storage;
alter table auth.users add column raw_user_meta_data jsonb not null default '{}';
alter table admin_private.admin_audit add column before_data jsonb,add column after_data jsonb;
create table public.accounts(user_id uuid primary key references auth.users(id),vatra_id bigint unique not null,active boolean not null default true);
create table public.member_directory(vatra_id bigint primary key);
create table public.profile_preferences(vatra_id bigint primary key,profile_visibility text,presence_visibility text);
create table public.friendships(requester_id bigint,recipient_id bigint,status text);
create table public.photo_albums(id uuid primary key,owner_vatra_id bigint,visibility text);
create table storage.objects(id uuid primary key,bucket_id text,name text);
create table public.public_profiles(vatra_id bigint primary key,display_name text,status_text text);
create table public.profile_media(vatra_id bigint primary key,avatar_path text);
create table public.verified_accounts(vatra_id bigint primary key);
create table public.communities(club_id bigint,name text,description text,created_at timestamptz);
create table public.feed_posts(id uuid,body text,created_at timestamptz,archived_at timestamptz,visibility text,is_clip boolean,media_kind text,media_items jsonb);
create table public.community_posts(id uuid,club_id bigint,body text,created_at timestamptz,media_kind text,media_items jsonb);
grant usage on schema auth,market_private,security_private,storage to authenticated;
grant select on public.accounts,public.member_directory,public.profile_preferences,public.friendships,public.photo_albums,storage.objects,public.public_profiles,public.profile_media,public.verified_accounts,public.communities,public.feed_posts,public.community_posts to authenticated;
-- Fixture-only predicates: production helpers are not replaced by this test.
create function security_private.allowed() returns boolean language sql stable as $fn$select exists(select 1 from public.accounts where user_id=auth.uid() and active)$fn$;
create function market_private.is_moderator() returns boolean language sql stable security definer set search_path='' as $fn$select exists(select 1 from admin_private.admin_staff where user_id=auth.uid())$fn$;
revoke all on function security_private.allowed(),market_private.is_moderator() from public,anon;
grant execute on function security_private.allowed(),market_private.is_moderator() to authenticated;
create table public."marketplace_cases"(
 "id" uuid default gen_random_uuid() not null,
 "listing_id" uuid not null,
 "submitter" uuid default auth.uid() not null,
 "kind" text not null,
 "reason" text not null,
 "state" text default 'open'::text not null,
 "resolution" text default ''::text not null,
 "created_at" timestamp with time zone default now() not null,
 "seller_vatra_id" bigint not null,primary key(id)
);
alter table public."marketplace_cases" enable row level security;
create table public."marketplace_listings"(
 "id" uuid default gen_random_uuid() not null,
 "seller_id" uuid default auth.uid() not null,
 "seller_vatra_id" bigint not null,
 "title" text not null,
 "description" text not null,
 "category" text not null,
 "price" numeric(12,2) not null,
 "city" text default ''::text not null,
 "image_path" text,
 "status" text default 'active'::text not null,
 "created_at" timestamp with time zone default now() not null,
 "image_paths" text[] default ARRAY[]::text[] not null,
 "item_condition" text,
 "listing_type" text default 'item'::text not null,
 "subcategory" text,
 "details" jsonb default '{}'::jsonb not null,
 "currency" text default 'UAH'::text not null,
 "moderation_status" text default 'pending'::text not null,
 "moderation_reason" text default ''::text not null,
 "moderation_flags" text[] default '{}'::text[] not null,
 "rules_accepted" boolean default false not null,
 "rules_accepted_at" timestamp with time zone,primary key(id)
);
alter table public."marketplace_listings" enable row level security;
create table public."marketplace_moderation-history"(
 "id" bigint generated by default as identity not null,
 "listing_id" uuid,
 "seller_vatra_id" bigint not null,
 "actor_id" uuid,
 "event" text not null,
 "reason" text default ''::text not null,
 "created_at" timestamp with time zone default now() not null,primary key(id)
);
alter table public."marketplace_moderation-history" enable row level security;
create table public."marketplace_suspensions"(
 "seller_vatra_id" bigint not null,
 "reason" text not null,
 "created_at" timestamp with time zone default now() not null
);
alter table public."marketplace_suspensions" enable row level security;
create table public."member_blocks"(
 "blocker_vatra_id" bigint not null,
 "blocked_vatra_id" bigint not null,
 "created_at" timestamp with time zone default now() not null
);
alter table public."member_blocks" enable row level security;
create table public."profile_presence"(
 "vatra_id" bigint not null,
 "last_seen_at" timestamp with time zone default now() not null,
 "form" text default 'neutral'::text not null,
 "device_type" text,primary key(vatra_id)
);
alter table public."profile_presence" enable row level security;
alter table public."marketplace_listings" add constraint "market_gallery-check" CHECK (((cardinality(image_paths) = 0) OR ((array_ndims(image_paths) = 1) AND (array_lower(image_paths, 1) = 1) AND ((cardinality(image_paths) >= 1) AND (cardinality(image_paths) <= 10)) AND (array_position(image_paths, NULL::text) IS NULL) AND (image_path IS NOT NULL) AND (image_paths[1] = image_path) AND (array_to_string(image_paths, ','::text) ~ (((('^'::text || (seller_vatra_id)::text) || '/[a-f0-9-]{36}[.](jpg|png|webp)(,'::text) || (seller_vatra_id)::text) || '/[a-f0-9-]{36}[.](jpg|png|webp))*$'::text)))));
alter table public."marketplace_listings" add constraint "marketplace_listings-check" CHECK (((image_path IS NULL) OR ((split_part(image_path, '/'::text, 1) = (seller_vatra_id)::text) AND (image_path ~ '^[1-9][0-9]*/[a-f0-9-]{36}[.](jpg|png|webp)$'::text))));
alter table public."marketplace_listings" add constraint "marketplace_listings-seller-member-id-fkey" FOREIGN KEY (seller_vatra_id) REFERENCES accounts(vatra_id) ON DELETE CASCADE;
alter table public."marketplace_suspensions" add constraint "market_suspensions-pkey" PRIMARY KEY (seller_vatra_id);
alter table public."marketplace_suspensions" add constraint "market_suspensions-seller-member-id-fkey" FOREIGN KEY (seller_vatra_id) REFERENCES accounts(vatra_id) ON DELETE CASCADE;
alter table public."member_blocks" add constraint "blocks_blocked-member-id-fkey" FOREIGN KEY (blocked_vatra_id) REFERENCES member_directory(vatra_id) ON DELETE CASCADE;
alter table public."member_blocks" add constraint "blocks_blocker-member-id-fkey" FOREIGN KEY (blocker_vatra_id) REFERENCES member_directory(vatra_id) ON DELETE CASCADE;
alter table public."member_blocks" add constraint "blocks_no-self" CHECK ((blocker_vatra_id <> blocked_vatra_id));
alter table public."member_blocks" add constraint "blocks_pkey" PRIMARY KEY (blocker_vatra_id, blocked_vatra_id);
CREATE INDEX "admin_presence-recent-idx" ON public.profile_presence USING btree (last_seen_at DESC);
CREATE INDEX "blocks_blocked-member-idx" ON public.member_blocks USING btree (blocked_vatra_id, blocker_vatra_id);
CREATE INDEX "market_seller-idx" ON public.marketplace_listings USING btree (seller_vatra_id, created_at DESC);
grant SELECT on public."marketplace_cases" to "authenticated";
grant INSERT ("kind") on public."marketplace_cases" to "authenticated";
grant INSERT ("listing_id") on public."marketplace_cases" to "authenticated";
grant INSERT ("reason") on public."marketplace_cases" to "authenticated";
grant UPDATE ("resolution") on public."marketplace_cases" to "authenticated";
grant UPDATE ("state") on public."marketplace_cases" to "authenticated";
grant DELETE on public."marketplace_listings" to "authenticated";
grant INSERT ("category") on public."marketplace_listings" to "authenticated";
grant SELECT ("category") on public."marketplace_listings" to "authenticated";
grant INSERT ("city") on public."marketplace_listings" to "authenticated";
grant SELECT ("city") on public."marketplace_listings" to "authenticated";
grant SELECT ("created_at") on public."marketplace_listings" to "authenticated";
grant INSERT ("currency") on public."marketplace_listings" to "authenticated";
grant SELECT ("currency") on public."marketplace_listings" to "authenticated";
grant INSERT ("description") on public."marketplace_listings" to "authenticated";
grant SELECT ("description") on public."marketplace_listings" to "authenticated";
grant INSERT ("details") on public."marketplace_listings" to "authenticated";
grant SELECT ("details") on public."marketplace_listings" to "authenticated";
grant SELECT ("id") on public."marketplace_listings" to "authenticated";
grant INSERT ("image_path") on public."marketplace_listings" to "authenticated";
grant SELECT ("image_path") on public."marketplace_listings" to "authenticated";
grant INSERT ("image_paths") on public."marketplace_listings" to "authenticated";
grant SELECT ("image_paths") on public."marketplace_listings" to "authenticated";
grant INSERT ("item_condition") on public."marketplace_listings" to "authenticated";
grant SELECT ("item_condition") on public."marketplace_listings" to "authenticated";
grant INSERT ("listing_type") on public."marketplace_listings" to "authenticated";
grant SELECT ("listing_type") on public."marketplace_listings" to "authenticated";
grant SELECT ("moderation_flags") on public."marketplace_listings" to "authenticated";
grant SELECT ("moderation_reason") on public."marketplace_listings" to "authenticated";
grant UPDATE ("moderation_reason") on public."marketplace_listings" to "authenticated";
grant SELECT ("moderation_status") on public."marketplace_listings" to "authenticated";
grant UPDATE ("moderation_status") on public."marketplace_listings" to "authenticated";
grant INSERT ("price") on public."marketplace_listings" to "authenticated";
grant SELECT ("price") on public."marketplace_listings" to "authenticated";
grant INSERT ("rules_accepted") on public."marketplace_listings" to "authenticated";
grant SELECT ("rules_accepted_at") on public."marketplace_listings" to "authenticated";
grant INSERT ("seller_vatra_id") on public."marketplace_listings" to "authenticated";
grant SELECT ("seller_vatra_id") on public."marketplace_listings" to "authenticated";
grant SELECT ("status") on public."marketplace_listings" to "authenticated";
grant UPDATE ("status") on public."marketplace_listings" to "authenticated";
grant INSERT ("subcategory") on public."marketplace_listings" to "authenticated";
grant SELECT ("subcategory") on public."marketplace_listings" to "authenticated";
grant INSERT ("title") on public."marketplace_listings" to "authenticated";
grant SELECT ("title") on public."marketplace_listings" to "authenticated";
grant SELECT ("created_at") on public."marketplace_moderation-history" to "authenticated";
grant SELECT ("event") on public."marketplace_moderation-history" to "authenticated";
grant SELECT ("id") on public."marketplace_moderation-history" to "authenticated";
grant SELECT ("listing_id") on public."marketplace_moderation-history" to "authenticated";
grant SELECT ("reason") on public."marketplace_moderation-history" to "authenticated";
grant SELECT ("seller_vatra_id") on public."marketplace_moderation-history" to "authenticated";
grant DELETE on public."marketplace_suspensions" to "authenticated";
grant INSERT on public."marketplace_suspensions" to "authenticated";
grant SELECT on public."marketplace_suspensions" to "authenticated";
grant DELETE on public."member_blocks" to "authenticated";
grant INSERT on public."member_blocks" to "authenticated";
grant SELECT on public."member_blocks" to "authenticated";
grant INSERT on public."profile_presence" to "authenticated";
grant SELECT on public."profile_presence" to "authenticated";
grant UPDATE on public."profile_presence" to "authenticated";
grant UPDATE ("last_seen_at") on public."profile_presence" to "authenticated";
grant INSERT ("vatra_id") on public."profile_presence" to "authenticated";
CREATE OR REPLACE FUNCTION market_private.is_suspended(p_seller bigint)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$select exists(select 1 from public.marketplace_suspensions s where s.seller_vatra_id=p_seller)$function$;
revoke all on function "market_private"."is_suspended"(bigint) from public,anon,authenticated;
grant execute on function "market_private"."is_suspended"(bigint) to authenticated;

CREATE OR REPLACE FUNCTION public."has_block-between"(other_vatra_id bigint)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select exists(
   select 1 from public.member_blocks b
    join public.accounts a on a.user_id=(select auth.uid())
   where (b.blocker_vatra_id=a.vatra_id and b.blocked_vatra_id=other_vatra_id)
      or (b.blocker_vatra_id=other_vatra_id and b.blocked_vatra_id=a.vatra_id)
  );
 $function$;
revoke all on function "public"."has_block-between"(bigint) from public,anon,authenticated;
grant execute on function "public"."has_block-between"(bigint) to authenticated;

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
revoke all on function "admin_private"."mutate"(text, text, text, text) from public,anon,authenticated;
grant execute on function "admin_private"."mutate"(text, text, text, text) to authenticated;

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
revoke all on function "admin_private"."read_data"(text, text, text, integer) from public,anon,authenticated;
grant execute on function "admin_private"."read_data"(text, text, text, integer) to authenticated;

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
revoke all on function "market_private"."guard_listing"() from public,anon,authenticated;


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
revoke all on function "market_private"."log_case-resolution"() from public,anon,authenticated;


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
revoke all on function "market_private"."log_listing"() from public,anon,authenticated;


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
revoke all on function "market_private"."log_suspension"() from public,anon,authenticated;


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
revoke all on function "market_private"."set_case-seller"() from public,anon,authenticated;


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
revoke all on function "private"."stamp_profile-presence"() from public,anon,authenticated;
grant execute on function "private"."stamp_profile-presence"() to authenticated;

CREATE OR REPLACE FUNCTION public.search_site(p_query text, p_limit integer DEFAULT 20)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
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
$function$;
revoke all on function "public"."search_site"(text, integer) from public,anon,authenticated;
grant execute on function "public"."search_site"(text, integer) to authenticated;
alter table storage.objects enable row level security;
alter table public.photo_albums enable row level security;
create policy "active_account" on "public"."marketplace_cases" as restrictive for all to authenticated using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "market_case-create" on "public"."marketplace_cases" as permissive for insert to authenticated with check (((submitter = ( SELECT auth.uid() AS uid)) AND (state = 'open'::text) AND (EXISTS ( SELECT 1
   FROM marketplace_listings l
  WHERE ((l.id = marketplace_cases.listing_id) AND (((marketplace_cases.kind = 'report'::text) AND (NOT (EXISTS ( SELECT 1
           FROM accounts a
          WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = l.seller_vatra_id))))) AND (l.status = 'active'::text) AND (l.moderation_status = 'approved'::text)) OR ((marketplace_cases.kind = 'appeal'::text) AND (EXISTS ( SELECT 1
           FROM accounts a
          WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = l.seller_vatra_id)))) AND (l.moderation_status = 'rejected'::text))))))));
create policy "market_case-read" on "public"."marketplace_cases" as permissive for select to authenticated using (((submitter = ( SELECT auth.uid() AS uid)) OR ( SELECT market_private.is_moderator() AS is_moderator)));
create policy "market_case-resolve" on "public"."marketplace_cases" as permissive for update to authenticated using (( SELECT market_private.is_moderator() AS is_moderator)) with check ((( SELECT market_private.is_moderator() AS is_moderator) AND ((state = 'open'::text) OR (char_length(btrim(resolution)) >= 3))));
create policy "active_account" on "public"."marketplace_listings" as restrictive for all to authenticated using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "market_create" on "public"."marketplace_listings" as permissive for insert to authenticated with check (((seller_id = ( SELECT auth.uid() AS uid)) AND rules_accepted AND (moderation_status = 'pending'::text) AND (NOT market_private.is_suspended(seller_vatra_id)) AND (EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = marketplace_listings.seller_vatra_id))))));
create policy "market_delete" on "public"."marketplace_listings" as permissive for delete to authenticated using ((seller_id = ( SELECT auth.uid() AS uid)));
create policy "market_moderator-update" on "public"."marketplace_listings" as permissive for update to authenticated using (( SELECT market_private.is_moderator() AS is_moderator)) with check (( SELECT market_private.is_moderator() AS is_moderator));
create policy "market_read" on "public"."marketplace_listings" as permissive for select to authenticated using (((seller_id = ( SELECT auth.uid() AS uid)) OR ( SELECT market_private.is_moderator() AS is_moderator) OR ((status = 'active'::text) AND (moderation_status = 'approved'::text) AND (NOT market_private.is_suspended(seller_vatra_id)) AND (NOT "has_block-between"(seller_vatra_id)))));
create policy "market_update" on "public"."marketplace_listings" as permissive for update to authenticated using ((seller_id = ( SELECT auth.uid() AS uid))) with check ((seller_id = ( SELECT auth.uid() AS uid)));
create policy "active_account" on "public"."marketplace_moderation-history" as restrictive for all to authenticated using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "market_history-read" on "public"."marketplace_moderation-history" as permissive for select to authenticated using ((( SELECT market_private.is_moderator() AS is_moderator) OR ((event = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'suspended'::text, 'unsuspended'::text])) AND (EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = "marketplace_moderation-history".seller_vatra_id)))))));
create policy "active_account" on "public"."marketplace_suspensions" as restrictive for all to authenticated using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "market_suspension-delete" on "public"."marketplace_suspensions" as permissive for delete to authenticated using (( SELECT market_private.is_moderator() AS is_moderator));
create policy "market_suspension-insert" on "public"."marketplace_suspensions" as permissive for insert to authenticated with check ((( SELECT market_private.is_moderator() AS is_moderator) AND (NOT (EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = marketplace_suspensions.seller_vatra_id)))))));
create policy "market_suspension-read" on "public"."marketplace_suspensions" as permissive for select to authenticated using ((( SELECT market_private.is_moderator() AS is_moderator) OR (EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = marketplace_suspensions.seller_vatra_id))))));
create policy "active_account" on "public"."member_blocks" as restrictive for all to authenticated using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "block_owner-delete" on "public"."member_blocks" as permissive for delete to authenticated using ((blocker_vatra_id = ( SELECT a.vatra_id
   FROM accounts a
  WHERE (a.user_id = ( SELECT auth.uid() AS uid)))));
create policy "block_owner-insert" on "public"."member_blocks" as permissive for insert to authenticated with check (((blocker_vatra_id = ( SELECT a.vatra_id
   FROM accounts a
  WHERE (a.user_id = ( SELECT auth.uid() AS uid)))) AND (blocked_vatra_id <> blocker_vatra_id)));
create policy "block_participants-read" on "public"."member_blocks" as permissive for select to authenticated using ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = ANY (ARRAY[member_blocks.blocker_vatra_id, member_blocks.blocked_vatra_id]))))));
create policy "albums_reader" on "public"."photo_albums" as permissive for select to authenticated using ((EXISTS ( SELECT 1
   FROM accounts me
  WHERE ((me.user_id = ( SELECT auth.uid() AS uid)) AND ((me.vatra_id = photo_albums.owner_vatra_id) OR ((NOT (EXISTS ( SELECT 1
           FROM member_blocks b
          WHERE (((b.blocker_vatra_id = photo_albums.owner_vatra_id) AND (b.blocked_vatra_id = me.vatra_id)) OR ((b.blocked_vatra_id = photo_albums.owner_vatra_id) AND (b.blocker_vatra_id = me.vatra_id)))))) AND ((COALESCE(( SELECT pref.profile_visibility
           FROM profile_preferences pref
          WHERE (pref.vatra_id = photo_albums.owner_vatra_id)), 'public'::text) = 'public'::text) OR (EXISTS ( SELECT 1
           FROM friendships f
          WHERE ((f.status = 'accepted'::text) AND (((f.requester_id = photo_albums.owner_vatra_id) AND (f.recipient_id = me.vatra_id)) OR ((f.recipient_id = photo_albums.owner_vatra_id) AND (f.requester_id = me.vatra_id))))))) AND ((photo_albums.visibility = 'public'::text) OR ((photo_albums.visibility = 'friends'::text) AND (EXISTS ( SELECT 1
           FROM friendships f
          WHERE ((f.status = 'accepted'::text) AND (((f.requester_id = photo_albums.owner_vatra_id) AND (f.recipient_id = me.vatra_id)) OR ((f.recipient_id = photo_albums.owner_vatra_id) AND (f.requester_id = me.vatra_id))))))))))))));
create policy "active_account" on "public"."profile_presence" as restrictive for all to authenticated using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "block_hide-member-presence" on "public"."profile_presence" as restrictive for select to authenticated using ((NOT "has_block-between"(vatra_id)));
create policy "closed_profile-presence-gate" on "public"."profile_presence" as restrictive for select to authenticated using (((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.vatra_id = profile_presence.vatra_id) AND (a.user_id = ( SELECT auth.uid() AS uid))))) OR (COALESCE(( SELECT pref.profile_visibility
   FROM profile_preferences pref
  WHERE (pref.vatra_id = profile_presence.vatra_id)), 'public'::text) = 'public'::text) OR (EXISTS ( SELECT 1
   FROM (friendships f
     JOIN accounts viewer ON (((viewer.vatra_id = f.requester_id) OR (viewer.vatra_id = f.recipient_id))))
  WHERE ((viewer.user_id = ( SELECT auth.uid() AS uid)) AND (f.status = 'accepted'::text) AND (((f.requester_id = profile_presence.vatra_id) AND (f.recipient_id = viewer.vatra_id)) OR ((f.recipient_id = profile_presence.vatra_id) AND (f.requester_id = viewer.vatra_id))))))));
create policy "member_presence-insert-self" on "public"."profile_presence" as permissive for insert to authenticated with check ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.vatra_id = profile_presence.vatra_id) AND (a.user_id = ( SELECT auth.uid() AS uid))))));
create policy "member_presence-read" on "public"."profile_presence" as permissive for select to authenticated using (true);
create policy "member_presence-update-self" on "public"."profile_presence" as permissive for update to authenticated using ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.vatra_id = profile_presence.vatra_id) AND (a.user_id = ( SELECT auth.uid() AS uid)))))) with check ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.vatra_id = profile_presence.vatra_id) AND (a.user_id = ( SELECT auth.uid() AS uid))))));
create policy "profile_presence-visibility-gate" on "public"."profile_presence" as restrictive for select to authenticated using (((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.vatra_id = profile_presence.vatra_id) AND (a.user_id = ( SELECT auth.uid() AS uid))))) OR (COALESCE(( SELECT p.presence_visibility
   FROM profile_preferences p
  WHERE (p.vatra_id = profile_presence.vatra_id)), 'public'::text) = 'public'::text) OR ((( SELECT p.presence_visibility
   FROM profile_preferences p
  WHERE (p.vatra_id = profile_presence.vatra_id)) = 'friends'::text) AND (EXISTS ( SELECT 1
   FROM (friendships f
     JOIN accounts viewer ON (((viewer.vatra_id = f.requester_id) OR (viewer.vatra_id = f.recipient_id))))
  WHERE ((viewer.user_id = ( SELECT auth.uid() AS uid)) AND (f.status = 'accepted'::text) AND (((f.requester_id = profile_presence.vatra_id) AND (f.recipient_id = viewer.vatra_id)) OR ((f.recipient_id = profile_presence.vatra_id) AND (f.requester_id = viewer.vatra_id)))))))));
create policy "vatra_market_image_read" on "storage"."objects" as permissive for select to authenticated using (((bucket_id = 'marketplace-images'::text) AND ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND ((a.vatra_id)::text = split_part(objects.name, '/'::text, 1))))) OR (EXISTS ( SELECT 1
   FROM marketplace_listings l
  WHERE (((l.image_path = objects.name) OR (objects.name = ANY (l.image_paths))) AND (( SELECT market_private.is_moderator() AS is_moderator) OR ((l.status = 'active'::text) AND (l.moderation_status = 'approved'::text) AND (NOT market_private.is_suspended(l.seller_vatra_id))))))))));
create trigger fixture_market_guard before insert or update on public.marketplace_listings for each row execute function market_private.guard_listing();
create trigger fixture_market_log after insert or update on public.marketplace_listings for each row execute function market_private.log_listing();
create trigger fixture_case_seller before insert on public.marketplace_cases for each row execute function market_private."set_case-seller"();
create trigger fixture_case_log after insert or update on public.marketplace_cases for each row execute function market_private."log_case-resolution"();
create trigger fixture_suspension_log after insert or delete on public.marketplace_suspensions for each row execute function market_private.log_suspension();
create trigger fixture_presence_stamp before insert or update on public.profile_presence for each row execute function private."stamp_profile-presence"();
