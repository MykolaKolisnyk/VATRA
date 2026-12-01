-- Disposable CI only: live application catalog metadata; NO application rows, credentials, managed Auth or Storage dumps.
set search_path=public,extensions,pg_catalog;
set check_function_bodies=off;
-- Empty synthetic managed-service tables and helpers.
create schema auth;
create schema storage;
create schema vault;
create schema extensions;
create extension pgcrypto with schema extensions;
create extension pg_trgm with schema extensions;
create extension "uuid-ossp" with schema extensions;
create type auth.aal_level as enum ('aal1','aal2','aal3');
create table auth.users(id uuid primary key,email varchar(255),email_confirmed_at timestamptz,confirmed_at timestamptz,deleted_at timestamptz,banned_until timestamptz,updated_at timestamptz,created_at timestamptz,last_sign_in_at timestamptz,raw_app_meta_data jsonb,raw_user_meta_data jsonb,is_anonymous boolean,phone text);
create table auth.sessions(id uuid primary key,user_id uuid not null references auth.users(id),created_at timestamptz,updated_at timestamptz,not_after timestamptz,refreshed_at timestamp,user_agent text,ip inet,aal auth.aal_level,factor_id uuid,tag text,oauth_client_id uuid);
create table auth.refresh_tokens(id bigint primary key,session_id uuid,user_id varchar(255),revoked boolean,created_at timestamptz,updated_at timestamptz);
create table storage.objects(id uuid default gen_random_uuid() primary key,bucket_id text,name text,owner uuid,owner_id text,metadata jsonb,user_metadata jsonb,created_at timestamptz,updated_at timestamptz,last_accessed_at timestamptz,path_tokens text[],version text,archived_at timestamptz,is_delete_marker boolean,is_versioned boolean,unique(bucket_id,name));
create table storage.buckets(id text primary key,name text,public boolean);
create table vault.decrypted_secrets(name text,decrypted_secret text);
alter table storage.objects enable row level security;
create function auth.jwt() returns jsonb language sql stable as $f$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $f$;
create function auth.uid() returns uuid language sql stable as $f$ select (auth.jwt()->>'sub')::uuid $f$;
create function auth.role() returns text language sql stable as $f$ select auth.jwt()->>'role' $f$;
create function storage.foldername(name text) returns text[] language sql immutable as $f$ select (string_to_array(name,'/'))[1:greatest(cardinality(string_to_array(name,'/'))-1,0)] $f$;
create function storage.extension(name text) returns text language sql immutable as $f$ select reverse(split_part(reverse(name),'.',1)) $f$;
grant usage on schema auth,storage to anon,authenticated,service_role;
grant select,insert,update,delete on storage.objects to authenticated,service_role;
create schema "private";
create schema "admin_private";
create schema "internal";
create schema "market_private";
create schema "scheduler";
create schema "guest_private";
create schema "restriction_private";
create schema "session_api";
create schema "security_private";
create table "admin_private"."account_restrictions" (
 "vatra_id" bigint not null,
 "reason" text not null,
 "description" text not null,
 "blocked_at" timestamp with time zone not null,
 "blocked_until" timestamp with time zone not null,
 "notice_window-at" timestamp with time zone,
 "notice_attempts" integer not null,
 "notice_used-sent-at" timestamp with time zone
);
alter table "admin_private"."account_restrictions" enable row level security;
create table "admin_private"."admin_audit" (
 "id" bigint generated always as identity (sequence name admin_private.admin_audit_id_seq) not null,
 "actor" uuid not null,
 "action" text not null,
 "target" text not null,
 "reason" text not null,
 "before_data" jsonb,
 "after_data" jsonb,
 "created_at" timestamp with time zone not null
);
alter table "admin_private"."admin_audit" enable row level security;
create table "admin_private"."admin_staff" (
 "user_id" uuid not null,
 "role" text not null,
 "created_at" timestamp with time zone not null,
 "key_hash" text,
 "failures" integer not null,
 "locked_until" timestamp with time zone,
 "unlocked_session-id" uuid,
 "unlocked_until" timestamp with time zone
);
alter table "admin_private"."admin_staff" enable row level security;
create table "private"."id_counter" (
 "singleton" boolean not null,
 "last_assigned" bigint not null
);
create table "private"."post_media-cleanup-queue" (
 "bucket" text not null,
 "object_path" text not null,
 "run_after" timestamp with time zone not null,
 "attempts" integer not null,
 "lease_id" uuid
);
alter table "private"."post_media-cleanup-queue" enable row level security;
create table "public"."account_states" (
 "vatra_id" bigint not null,
 "state" text not null,
 "blocked_until" timestamp with time zone,
 "changed_at" timestamp with time zone not null
);
alter table "public"."account_states" enable row level security;
create table "public"."accounts" (
 "user_id" uuid not null,
 "vatra_id" bigint not null,
 "created_at" timestamp with time zone not null
);
alter table "public"."accounts" enable row level security;
create table "public"."album_photo-likes" (
 "photo_id" uuid not null,
 "liker_id" uuid not null,
 "created_at" timestamp with time zone not null
);
alter table "public"."album_photo-likes" enable row level security;
create table "public"."album_photos" (
 "id" uuid not null,
 "album_id" uuid not null,
 "owner_vatra_id" bigint not null,
 "media_path" text not null,
 "caption" text not null,
 "created_at" timestamp with time zone not null,
 "pinned_at" timestamp with time zone,
 "archived_at" timestamp with time zone
);
alter table "public"."album_photos" enable row level security;
create table "public"."avatar_comment-likes" (
 "comment_id" uuid not null,
 "liker_id" uuid not null,
 "created_at" timestamp with time zone not null
);
alter table "public"."avatar_comment-likes" enable row level security;
create table "public"."avatar_comments" (
 "id" uuid not null,
 "owner_vatra_id" bigint not null,
 "avatar_path" text not null,
 "author_id" uuid not null,
 "body" text not null,
 "created_at" timestamp with time zone not null,
 "author_vatra_id" bigint not null,
 "moderation_status" text not null
);
alter table "public"."avatar_comments" enable row level security;
create table "public"."avatar_likes" (
 "owner_vatra_id" bigint not null,
 "avatar_path" text not null,
 "liker_id" uuid not null,
 "created_at" timestamp with time zone not null
);
alter table "public"."avatar_likes" enable row level security;
create table "public"."avatar_photo-descriptions" (
 "owner_vatra_id" bigint not null,
 "avatar_path" text not null,
 "caption" text not null
);
alter table "public"."avatar_photo-descriptions" enable row level security;
create table "public"."avatar_photo-tags" (
 "id" uuid not null,
 "owner_vatra_id" bigint not null,
 "avatar_path" text not null,
 "tagged_vatra_id" bigint not null,
 "x_pct" numeric(5,2) not null,
 "y_pct" numeric(5,2) not null,
 "created_by" uuid not null,
 "created_at" timestamp with time zone not null
);
alter table "public"."avatar_photo-tags" enable row level security;
create table "public"."communities" (
 "club_id" bigint generated always as identity (sequence name public.communities_club_id_seq) not null,
 "owner_id" uuid not null,
 "name" text not null,
 "description" text not null,
 "created_at" timestamp with time zone not null,
 "category" text not null,
 "ci_dropped_7" text
);
alter table "public"."communities" drop column "ci_dropped_7";
alter table "public"."communities" enable row level security;
create table "public"."community_follows" (
 "club_id" bigint not null,
 "member_vatra_id" bigint not null,
 "created_at" timestamp with time zone not null
);
alter table "public"."community_follows" enable row level security;
create table "public"."community_posts" (
 "id" uuid not null,
 "club_id" bigint not null,
 "author_vatra_id" bigint not null,
 "body" text not null,
 "created_at" timestamp with time zone not null,
 "media_kind" text,
 "media_path" text,
 "media_items" jsonb not null,
 "guest_visible" boolean not null
);
alter table "public"."community_posts" enable row level security;
create table "public"."feed_posts" (
 "id" uuid not null,
 "author_id" uuid not null,
 "author_vatra_id" bigint not null,
 "body" text not null,
 "created_at" timestamp with time zone not null,
 "media_kind" text,
 "media_path" text,
 "shared_post_kind" text,
 "shared_post_id" uuid,
 "archived_at" timestamp with time zone,
 "visibility" text not null,
 "media_items" jsonb not null,
 "is_clip" boolean not null,
 "pinned_at" timestamp with time zone,
 "comments_enabled" boolean not null,
 "poll" jsonb
);
alter table "public"."feed_posts" enable row level security;
create table "public"."friendships" (
 "id" uuid not null,
 "requester_id" bigint not null,
 "recipient_id" bigint not null,
 "status" text not null,
 "created_at" timestamp with time zone not null
);
alter table "public"."friendships" enable row level security;
create table "public"."marketplace_cases" (
 "id" uuid not null,
 "listing_id" uuid not null,
 "submitter" uuid not null,
 "kind" text not null,
 "reason" text not null,
 "state" text not null,
 "resolution" text not null,
 "created_at" timestamp with time zone not null,
 "seller_vatra_id" bigint not null
);
alter table "public"."marketplace_cases" enable row level security;
create table "public"."marketplace_listings" (
 "id" uuid not null,
 "seller_id" uuid not null,
 "seller_vatra_id" bigint not null,
 "title" text not null,
 "description" text not null,
 "category" text not null,
 "price" numeric(12,2) not null,
 "city" text not null,
 "image_path" text,
 "status" text not null,
 "created_at" timestamp with time zone not null,
 "image_paths" text[] not null,
 "item_condition" text,
 "listing_type" text not null,
 "subcategory" text,
 "details" jsonb not null,
 "currency" text not null,
 "moderation_status" text not null,
 "moderation_reason" text not null,
 "moderation_flags" text[] not null,
 "rules_accepted" boolean not null,
 "rules_accepted_at" timestamp with time zone
);
alter table "public"."marketplace_listings" enable row level security;
create table "public"."marketplace_moderation-history" (
 "id" bigint generated always as identity (sequence name public."marketplace_moderation-history-id-seq") not null,
 "listing_id" uuid,
 "seller_vatra_id" bigint not null,
 "actor_id" uuid,
 "event" text not null,
 "reason" text not null,
 "created_at" timestamp with time zone not null
);
alter table "public"."marketplace_moderation-history" enable row level security;
create table "public"."marketplace_moderators" (
 "user_id" uuid not null
);
alter table "public"."marketplace_moderators" enable row level security;
create table "public"."marketplace_suspensions" (
 "seller_vatra_id" bigint not null,
 "reason" text not null,
 "created_at" timestamp with time zone not null
);
alter table "public"."marketplace_suspensions" enable row level security;
create table "public"."member_blocks" (
 "blocker_vatra_id" bigint not null,
 "blocked_vatra_id" bigint not null,
 "created_at" timestamp with time zone not null
);
alter table "public"."member_blocks" enable row level security;
create table "public"."member_directory" (
 "vatra_id" bigint not null
);
alter table "public"."member_directory" enable row level security;
create table "public"."member_notifications" (
 "id" uuid not null,
 "recipient_vatra_id" bigint not null,
 "actor_vatra_id" bigint not null,
 "kind" text not null,
 "target_kind" text not null,
 "target_id" uuid,
 "context_id" uuid,
 "avatar_owner_vatra_id" bigint,
 "event_key" text not null,
 "created_at" timestamp with time zone not null,
 "read_at" timestamp with time zone
);
alter table "public"."member_notifications" enable row level security;
create table "public"."onboarding_done" (
 "vatra_id" bigint not null,
 "completed_at" timestamp with time zone not null
);
alter table "public"."onboarding_done" enable row level security;
create table "public"."photo_album-comments" (
 "id" uuid not null,
 "album_id" uuid not null,
 "author_id" uuid not null,
 "author_vatra_id" bigint not null,
 "body" text not null,
 "created_at" timestamp with time zone not null,
 "photo_id" uuid
);
alter table "public"."photo_album-comments" enable row level security;
create table "public"."photo_albums" (
 "id" uuid not null,
 "owner_vatra_id" bigint not null,
 "title" text not null,
 "description" text not null,
 "visibility" text not null,
 "comments_mode" text not null,
 "show_in_photos" boolean not null,
 "created_at" timestamp with time zone not null,
 "updated_at" timestamp with time zone not null,
 "is_personal" boolean not null
);
alter table "public"."photo_albums" enable row level security;
create table "public"."post_comment-likes" (
 "comment_id" uuid not null,
 "liker_id" uuid not null,
 "created_at" timestamp with time zone not null
);
alter table "public"."post_comment-likes" enable row level security;
create table "public"."post_comments" (
 "id" uuid not null,
 "post_kind" text not null,
 "post_id" uuid not null,
 "author_id" uuid not null,
 "author_vatra_id" bigint not null,
 "body" text not null,
 "moderation_status" text not null,
 "created_at" timestamp with time zone not null,
 "parent_comment_id" uuid,
 "media_kind" text,
 "media_path" text,
 "person_post-id" uuid generated always as (
CASE
    WHEN (post_kind = 'person'::text) THEN post_id
    ELSE NULL::uuid
END) stored
);
alter table "public"."post_comments" enable row level security;
create table "public"."post_like-members" (
 "post_kind" text not null,
 "post_id" uuid not null,
 "liker_member-id" bigint not null,
 "liked_at" timestamp with time zone not null
);
alter table "public"."post_like-members" enable row level security;
create table "public"."post_likes" (
 "post_kind" text not null,
 "post_id" uuid not null,
 "liker_id" uuid not null,
 "created_at" timestamp with time zone not null,
 "person_post-id" uuid generated always as (
CASE
    WHEN (post_kind = 'person'::text) THEN post_id
    ELSE NULL::uuid
END) stored
);
alter table "public"."post_likes" enable row level security;
create table "public"."post_poll-counts" (
 "post_id" uuid not null,
 "counts" jsonb not null,
 "total_voters" bigint not null,
 "updated_at" timestamp with time zone not null
);
alter table "public"."post_poll-counts" enable row level security;
create table "public"."post_poll-visible-choices" (
 "post_id" uuid not null,
 "voter_member-id" bigint not null,
 "choices" smallint[] not null
);
alter table "public"."post_poll-visible-choices" enable row level security;
create table "public"."post_poll-votes" (
 "post_id" uuid not null,
 "voter_id" uuid not null,
 "voter_member-id" bigint not null,
 "choices" smallint[] not null,
 "created_at" timestamp with time zone not null,
 "updated_at" timestamp with time zone not null
);
alter table "public"."post_poll-votes" enable row level security;
create table "public"."post_saves" (
 "owner_vatra_id" bigint not null,
 "post_kind" text not null,
 "post_id" uuid not null,
 "saved_at" timestamp with time zone not null,
 "person_post-id" uuid generated always as (
CASE
    WHEN (post_kind = 'person'::text) THEN post_id
    ELSE NULL::uuid
END) stored
);
alter table "public"."post_saves" enable row level security;
create table "public"."profile_details" (
 "vatra_id" bigint not null,
 "field_key" text not null,
 "field_value" text not null,
 "visibility" text not null,
 "updated_at" timestamp with time zone not null
);
alter table "public"."profile_details" enable row level security;
create table "public"."profile_gifts" (
 "id" uuid not null,
 "recipient_vatra_id" bigint not null,
 "gift_code" text not null,
 "created_at" timestamp with time zone not null
);
alter table "public"."profile_gifts" enable row level security;
create table "public"."profile_media" (
 "vatra_id" bigint not null,
 "avatar_path" text,
 "cover_path" text,
 "updated_at" timestamp with time zone not null
);
alter table "public"."profile_media" enable row level security;
create table "public"."profile_preferences" (
 "vatra_id" bigint not null,
 "profile_visibility" text not null,
 "updated_at" timestamp with time zone not null,
 "presence_visibility" text not null
);
alter table "public"."profile_preferences" enable row level security;
create table "public"."profile_presence" (
 "vatra_id" bigint not null,
 "last_seen_at" timestamp with time zone not null,
 "form" text not null,
 "device_type" text
);
alter table "public"."profile_presence" enable row level security;
create table "public"."profile_reports" (
 "id" uuid not null,
 "reporter_user-id" uuid not null,
 "target_vatra_id" bigint not null,
 "category" text not null,
 "reason" text not null,
 "details" text not null,
 "created_at" timestamp with time zone not null,
 "resolution" text not null,
 "resolved_at" timestamp with time zone,
 "photo_path" text,
 "post_id" uuid,
 "album_id" uuid,
 "album_photo_id" uuid
);
alter table "public"."profile_reports" enable row level security;
create table "public"."public_profiles" (
 "vatra_id" bigint not null,
 "display_name" text not null,
 "updated_at" timestamp with time zone not null,
 "status_text" text
);
alter table "public"."public_profiles" enable row level security;
create table "public"."scheduled_feed-posts" (
 "id" uuid not null,
 "author_id" uuid not null,
 "author_vatra_id" bigint not null,
 "body" text not null,
 "visibility" text not null,
 "media_items" jsonb not null,
 "poll" jsonb,
 "publish_at" timestamp with time zone not null,
 "status" text not null,
 "published_post-id" uuid,
 "attempts" integer not null,
 "last_error" text,
 "next_attempt-at" timestamp with time zone,
 "created_at" timestamp with time zone not null,
 "updated_at" timestamp with time zone not null
);
alter table "public"."scheduled_feed-posts" enable row level security;
create table "public"."site_maintenance" (
 "id" smallint not null,
 "enabled" boolean not null
);
alter table "public"."site_maintenance" enable row level security;
create table "public"."stories" (
 "id" uuid not null,
 "author_vatra_id" bigint not null,
 "body" text not null,
 "theme" smallint not null,
 "created_at" timestamp with time zone not null,
 "expires_at" timestamp with time zone not null,
 "media_kind" text,
 "media_path" text,
 "visibility" text not null
);
alter table "public"."stories" enable row level security;
create table "public"."story_reactions" (
 "story_id" uuid not null,
 "reactor_vatra_id" bigint not null,
 "reaction" text not null,
 "created_at" timestamp with time zone not null
);
alter table "public"."story_reactions" enable row level security;
create table "public"."story_views" (
 "story_id" uuid not null,
 "viewer_vatra_id" bigint not null,
 "viewed_at" timestamp with time zone not null
);
alter table "public"."story_views" enable row level security;
create table "public"."verification_requests" (
 "vatra_id" bigint not null,
 "request_id" uuid not null,
 "status" text not null,
 "statement" text not null,
 "submitted_at" timestamp with time zone not null,
 "decided_at" timestamp with time zone
);
alter table "public"."verification_requests" enable row level security;
create table "public"."verified_accounts" (
 "vatra_id" bigint not null
);
alter table "public"."verified_accounts" enable row level security;
create table "security_private"."site_owner" (
 "user_id" uuid not null
);
alter table "security_private"."site_owner" enable row level security;
create table "session_api"."browser_sessions" (
 "session_id" uuid not null,
 "browser_key" uuid not null
);
alter table "session_api"."browser_sessions" enable row level security;
