create table public.feed_posts(
 id uuid primary key,author_id uuid not null,author_vatra_id bigint not null,
 visibility text not null, archived_at timestamptz,media_kind text,media_path text,media_items jsonb
);
alter table public.feed_posts enable row level security;
grant select on public.feed_posts to authenticated;
create policy read_feed on public.feed_posts for select to authenticated using (
 author_id=auth.uid() or (archived_at is null and (visibility='public' or
 (visibility='friends' and exists(select 1 from public.friendships f join public.accounts a
 on (a.vatra_id=f.requester_id and f.recipient_id=author_vatra_id) or (a.vatra_id=f.recipient_id and f.requester_id=author_vatra_id)
 where a.user_id=auth.uid() and f.status='accepted'))))
);
create policy block_feed on public.feed_posts as restrictive for select to authenticated using(not public.vatra_has_block_between(author_vatra_id));
create policy active_feed on public.feed_posts as restrictive for all to authenticated using((select vatra_security_private.allowed()));
create table public.profile_reports(
 id uuid primary key default gen_random_uuid(), reporter_user_id uuid not null default auth.uid(),
 target_vatra_id bigint not null, category text not null,reason text not null,
 details text not null default '',resolution text not null default '',resolved_at timestamptz,photo_path text,
 constraint profile_reports_photo_reference_check check (
  (category='specific_photo' and photo_path is not null and photo_path ~* ('^'||target_vatra_id::text||'/avatar/[a-z0-9_-]+[.](jpg|jpeg|png|webp)$'))
  or (category<>'specific_photo' and photo_path is null))
);
create unique index profile_reports_unique_target_reason_photo on public.profile_reports(reporter_user_id,target_vatra_id,category,reason,coalesce(photo_path,''));
alter table public.profile_reports enable row level security;
grant insert on public.profile_reports to authenticated;
create policy profile_reports_submit_own on public.profile_reports for insert to authenticated with check(
 reporter_user_id=auth.uid() and exists(select 1 from public.accounts a where a.user_id=auth.uid() and a.vatra_id<>target_vatra_id)
);
create policy active_report on public.profile_reports as restrictive for all to authenticated using((select vatra_security_private.allowed())) with check((select vatra_security_private.allowed()));
insert into public.feed_posts values
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001',101,'public',null,'image','101/posts/00000000-0000-4000-8000-000000000001.jpg',null),
 ('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001',101,'friends',null,null,null,'[{"media_kind":"image","media_path":"101/posts/00000000-0000-4000-8000-000000000002.webp","preview_path":"101/posts/00000000-0000-4000-8000-000000000099.webp"}]'),
 ('10000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000001',101,'only_me',null,'image','101/posts/00000000-0000-4000-8000-000000000003.jpg',null),
 ('10000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000001',101,'public',now(),'image','101/posts/00000000-0000-4000-8000-000000000004.jpg',null);

create table public.photo_albums(id uuid primary key,owner_vatra_id bigint not null,visibility text not null,is_personal boolean not null default false);
create table public.album_photos(id uuid primary key,album_id uuid not null references public.photo_albums(id),owner_vatra_id bigint not null,media_path text not null,archived_at timestamptz);
alter table public.photo_albums enable row level security;
alter table public.album_photos enable row level security;
grant select on public.photo_albums,public.album_photos to authenticated;
create policy read_report_album on public.photo_albums for select to authenticated using (
 visibility='public' and not public.vatra_has_block_between(owner_vatra_id) and (select vatra_security_private.allowed())
);
create policy read_report_album_photo on public.album_photos for select to authenticated using (
 archived_at is null and exists(select 1 from public.photo_albums a where a.id=album_id and a.owner_vatra_id=album_photos.owner_vatra_id)
);
insert into public.photo_albums values
 ('20000000-0000-0000-0000-000000000001',101,'public',false),
 ('20000000-0000-0000-0000-000000000002',101,'private',false),
 ('20000000-0000-0000-0000-000000000003',101,'public',true);
insert into public.album_photos values
 ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',101,'101/albums/20000000-0000-0000-0000-000000000001/00000000-0000-4000-8000-000000000001.jpg',null),
 ('30000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001',101,'101/albums/20000000-0000-0000-0000-000000000001/00000000-0000-4000-8000-000000000002.jpg',now()),
 ('30000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000003',101,'101/albums/20000000-0000-0000-0000-000000000003/00000000-0000-4000-8000-000000000003.jpg',null);
