create schema auth;
create schema security_private;
create schema storage;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function security_private.allowed() returns boolean language sql stable as $$select coalesce(current_setting('vatra.test.blocked',true),'')<>'yes'$$;
grant usage on schema auth,security_private to authenticated;
create table public.accounts(user_id uuid primary key,member_id bigint unique not null);
insert into public.accounts values ('00000000-0000-0000-0000-000000000001',1),('00000000-0000-0000-0000-000000000002',2),('00000000-0000-0000-0000-000000000003',3);
alter table public.accounts enable row level security;
grant select on public.accounts to authenticated;
create policy own_account on public.accounts for select to authenticated using(user_id=auth.uid());
create table public.feed_posts(id uuid primary key default gen_random_uuid(),author_id uuid not null,"author_member-id" bigint not null,body text not null,media_path text,media_items jsonb not null default '[]'::jsonb,check(char_length(body)<=20000 and (char_length(body)>=1 or jsonb_array_length(media_items)>0)),visibility text not null,comments_enabled boolean not null default true,archived_at timestamptz,is_clip boolean not null default false,"shared_post-id" uuid,poll jsonb);
alter table public.feed_posts enable row level security;
grant select,insert,update,delete on public.feed_posts to authenticated;
create policy read_posts on public.feed_posts for select to authenticated using(author_id=auth.uid() or (archived_at is null and (visibility='public' or (visibility='friends' and "author_member-id"=1 and auth.uid()='00000000-0000-0000-0000-000000000002'))));
create policy write_posts on public.feed_posts for insert to authenticated with check(author_id=auth.uid() and exists(select 1 from public.accounts a where a.user_id=auth.uid() and a.member_id="author_member-id"));
create policy change_own on public.feed_posts for update to authenticated using(author_id=auth.uid()) with check(author_id=auth.uid());
create policy delete_own on public.feed_posts for delete to authenticated using(author_id=auth.uid());
create policy block_posts on public.feed_posts as restrictive for select to authenticated using(not ("author_member-id"=1 and current_setting('vatra.test.hide',true)='yes') or author_id=auth.uid() or current_setting('vatra.test.hide',true) is null);
create policy active_posts on public.feed_posts as restrictive for all to authenticated using(security_private.allowed()) with check(security_private.allowed());

create table storage.objects(bucket_id text not null,name text not null,primary key(bucket_id,name));
alter table storage.objects enable row level security;
grant usage on schema storage to authenticated;
grant select on storage.objects to authenticated;
create policy fixture_owner on storage.objects for select to authenticated using(exists(select 1 from public.accounts a where a.user_id=auth.uid() and a.member_id::text=split_part(name,'/',1)));
insert into storage.objects values
 ('post-images','1/posts/00000000-0000-4000-8000-000000000010.webp'),
 ('post-images','1/posts/00000000-0000-4000-8000-000000000011.webp'),
 ('videos','1/posts/00000000-0000-4000-8000-000000000012.mp4'),
 ('post-images','2/posts/00000000-0000-4000-8000-000000000013.webp');

create schema private;
create schema vault;
do $roles$ begin if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role nologin;end if;end; $roles$;
create table public.community_posts(media_path text,media_items jsonb not null default '[]');
create table public.post_comments(media_path text);
create table private."post_media-cleanup-queue"(
 bucket text not null,object_path text not null,run_after timestamptz not null default now(),attempts integer not null default 0,lease_id uuid,primary key(bucket,object_path)
);
create table vault.decrypted_secrets(name text,decrypted_secret text);
insert into vault.decrypted_secrets values('vatra_post_media_cleanup_token','fixture-only-token');
create function private."queue_post-media"(p_owner bigint,p_folder text,p_kind text,p_path text)
returns void language plpgsql security definer set search_path='' as $fixture$
begin
 if p_folder not in ('posts','comments') or p_owner is null or p_kind not in ('image','video') or p_path is null then return;end if;
 if p_path !~ ('^'||p_owner::text||'/'||p_folder||'/[a-f0-9-]{36}[.]'||case when p_kind='image' then '(jpg|png|webp)$' else '(mp4|webm)$' end) then return;end if;
 insert into private."post_media-cleanup-queue"(bucket,object_path) values(case when p_kind='image' then 'post-images' else 'videos' end,p_path) on conflict(bucket,object_path) do nothing;
end;
$fixture$;
revoke all on function private."queue_post-media"(bigint,text,text,text) from public,anon,authenticated,service_role;
create function public."claim_post-media-cleanup"(p_token text)
returns table(bucket text,object_path text,lease_id uuid) language sql security definer set search_path='' as $fixture$
 select null::text,null::text,null::uuid where false
$fixture$;
revoke all on function public."claim_post-media-cleanup"(text) from public,anon,authenticated;
grant execute on function public."claim_post-media-cleanup"(text) to service_role;
