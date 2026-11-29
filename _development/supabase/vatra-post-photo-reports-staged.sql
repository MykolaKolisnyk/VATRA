-- Staged for disposable PostgreSQL verification. Not a production migration.
begin;
alter table public.profile_reports add column post_id uuid;
alter table public.profile_reports drop constraint profile_reports_photo_reference_check;
alter table public.profile_reports add constraint profile_reports_photo_reference_check check (
 (category='specific_photo' and photo_path is not null and (
  (post_id is null and photo_path ~* ('^'||target_vatra_id::text||'/avatar/[a-z0-9_-]+[.](jpg|jpeg|png|webp)$'))
  or (post_id is not null and photo_path ~ ('^'||target_vatra_id::text||'/posts/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|png|webp)$'))
 ))
 or (category<>'specific_photo' and photo_path is null and post_id is null)
);
create policy report_visible_post_photo on public.profile_reports as restrictive for insert to authenticated with check (
 post_id is null or (
 category='specific_photo' and resolution='' and resolved_at is null
 and exists (
  select 1 from public.feed_posts p
  where p.id=profile_reports.post_id
    and p.author_vatra_id=profile_reports.target_vatra_id
    and p.author_id<>(select auth.uid())
    and p.archived_at is null
    and (
      (p.media_kind='image' and p.media_path=profile_reports.photo_path)
      or (p.media_items @> jsonb_build_array(jsonb_build_object('media_kind','image','media_path',profile_reports.photo_path)))
    )
 )
 )
);
-- Keep post_id without a foreign key so deleting a reported post cannot erase its moderation reference.
alter table public.profile_reports add column album_id uuid, add column album_photo_id uuid;
alter table public.profile_reports drop constraint if exists vatra_profile_reports_category_check;
alter table public.profile_reports add constraint vatra_profile_reports_category_check check(category in ('underage','harassment','self_harm','hateful','regulated','adult','fraud','fake','intellectual_property','other','specific_post','specific_photo','specific_album'));
alter table public.profile_reports drop constraint profile_reports_photo_reference_check;
alter table public.profile_reports add constraint profile_reports_photo_reference_check check (
 (category='specific_photo' and photo_path is not null and (
  (post_id is null and album_id is null and album_photo_id is null and photo_path ~* ('^'||target_vatra_id::text||'/avatar/[a-z0-9_-]+[.](jpg|jpeg|png|webp)
  or (post_id is not null and album_id is null and album_photo_id is null and photo_path ~ ('^'||target_vatra_id::text||'/posts/[0-9a-f-]{36}[.](jpg|png|webp)
  or (post_id is null and album_id is not null and album_photo_id is not null and photo_path ~ ('^'||target_vatra_id::text||'/albums/'||album_id::text||'/[0-9a-f-]{36}[.](jpg|jpeg|png|webp)
))
 ))
 or (category='specific_album' and album_id is not null and album_photo_id is null and post_id is null and photo_path is null)
 or (category not in ('specific_photo','specific_album') and photo_path is null and post_id is null and album_id is null and album_photo_id is null)
);
drop index public.profile_reports_unique_target_reason_photo;
create unique index profile_reports_unique_target_reason_photo on public.profile_reports(reporter_user_id,target_vatra_id,category,reason,coalesce(photo_path,''),coalesce(album_id::text,''));
create policy report_visible_album_target on public.profile_reports as restrictive for insert to authenticated with check (
 album_id is null or (
 resolution='' and resolved_at is null and exists (
  select 1 from public.photo_albums a where a.id=profile_reports.album_id and a.owner_vatra_id=profile_reports.target_vatra_id
  and (category='specific_album' and not a.is_personal or category='specific_photo' and exists (
   select 1 from public.album_photos p where p.id=profile_reports.album_photo_id and p.album_id=a.id and p.owner_vatra_id=a.owner_vatra_id and p.media_path=profile_reports.photo_path and p.archived_at is null
  ))
 )
 )
);
commit;
))
  or (post_id is not null and album_id is null and album_photo_id is null and photo_path ~ ('^'||target_vatra_id::text||'/posts/[0-9a-f-]{36}[.](jpg|png|webp)
))
  or (post_id is null and album_id is not null and album_photo_id is not null and photo_path ~ ('^'||target_vatra_id::text||'/albums/'||album_id::text||'/[0-9a-f-]{36}[.](jpg|jpeg|png|webp)
 ))
 or (category='specific_album' and album_id is not null and album_photo_id is null and post_id is null and photo_path is null)
 or (category not in ('specific_photo','specific_album') and photo_path is null and post_id is null and album_id is null and album_photo_id is null)
);
drop index public.profile_reports_unique_target_reason_photo;
create unique index profile_reports_unique_target_reason_photo on public.profile_reports(reporter_user_id,target_vatra_id,category,reason,coalesce(photo_path,''),coalesce(album_id::text,''));
create policy report_visible_album_target on public.profile_reports as restrictive for insert to authenticated with check (
 album_id is null or (
 resolution='' and resolved_at is null and exists (
  select 1 from public.photo_albums a where a.id=profile_reports.album_id and a.owner_vatra_id=profile_reports.target_vatra_id
  and (category='specific_album' and not a.is_personal or category='specific_photo' and exists (
   select 1 from public.album_photos p where p.id=profile_reports.album_photo_id and p.album_id=a.id and p.owner_vatra_id=a.owner_vatra_id and p.media_path=profile_reports.photo_path and p.archived_at is null
  ))
 )
 )
);
commit;
))
 ))
 or (category='specific_album' and album_id is not null and album_photo_id is null and post_id is null and photo_path is null)
 or (category not in ('specific_photo','specific_album') and photo_path is null and post_id is null and album_id is null and album_photo_id is null)
);
drop index public.profile_reports_unique_target_reason_photo;
create unique index profile_reports_unique_target_reason_photo on public.profile_reports(reporter_user_id,target_vatra_id,category,reason,coalesce(photo_path,''),coalesce(album_id::text,''));
create policy report_visible_album_target on public.profile_reports as restrictive for insert to authenticated with check (
 album_id is null or (
 resolution='' and resolved_at is null and exists (
  select 1 from public.photo_albums a where a.id=profile_reports.album_id and a.owner_vatra_id=profile_reports.target_vatra_id
  and (category='specific_album' and not a.is_personal or category='specific_photo' and exists (
   select 1 from public.album_photos p where p.id=profile_reports.album_photo_id and p.album_id=a.id and p.owner_vatra_id=a.owner_vatra_id and p.media_path=profile_reports.photo_path and p.archived_at is null
  ))
 )
 )
);
commit;
))
  or (post_id is null and album_id is not null and album_photo_id is not null and photo_path ~ ('^'||target_vatra_id::text||'/albums/'||album_id::text||'/[0-9a-f-]{36}[.](jpg|jpeg|png|webp)
))
 ))
 or (category='specific_album' and album_id is not null and album_photo_id is null and post_id is null and photo_path is null)
 or (category not in ('specific_photo','specific_album') and photo_path is null and post_id is null and album_id is null and album_photo_id is null)
);
drop index public.profile_reports_unique_target_reason_photo;
create unique index profile_reports_unique_target_reason_photo on public.profile_reports(reporter_user_id,target_vatra_id,category,reason,coalesce(photo_path,''),coalesce(album_id::text,''));
create policy report_visible_album_target on public.profile_reports as restrictive for insert to authenticated with check (
 album_id is null or (
 resolution='' and resolved_at is null and exists (
  select 1 from public.photo_albums a where a.id=profile_reports.album_id and a.owner_vatra_id=profile_reports.target_vatra_id
  and (category='specific_album' and not a.is_personal or category='specific_photo' and exists (
   select 1 from public.album_photos p where p.id=profile_reports.album_photo_id and p.album_id=a.id and p.owner_vatra_id=a.owner_vatra_id and p.media_path=profile_reports.photo_path and p.archived_at is null
  ))
 )
 )
);
commit;
))
  or (post_id is not null and album_id is null and album_photo_id is null and photo_path ~ ('^'||target_vatra_id::text||'/posts/[0-9a-f-]{36}[.](jpg|png|webp)
  or (post_id is null and album_id is not null and album_photo_id is not null and photo_path ~ ('^'||target_vatra_id::text||'/albums/'||album_id::text||'/[0-9a-f-]{36}[.](jpg|jpeg|png|webp)
 ))
 or (category='specific_album' and album_id is not null and album_photo_id is null and post_id is null and photo_path is null)
 or (category not in ('specific_photo','specific_album') and photo_path is null and post_id is null and album_id is null and album_photo_id is null)
);
drop index public.profile_reports_unique_target_reason_photo;
create unique index profile_reports_unique_target_reason_photo on public.profile_reports(reporter_user_id,target_vatra_id,category,reason,coalesce(photo_path,''),coalesce(album_id::text,''));
create policy report_visible_album_target on public.profile_reports as restrictive for insert to authenticated with check (
 album_id is null or (
 resolution='' and resolved_at is null and exists (
  select 1 from public.photo_albums a where a.id=profile_reports.album_id and a.owner_vatra_id=profile_reports.target_vatra_id
  and (category='specific_album' and not a.is_personal or category='specific_photo' and exists (
   select 1 from public.album_photos p where p.id=profile_reports.album_photo_id and p.album_id=a.id and p.owner_vatra_id=a.owner_vatra_id and p.media_path=profile_reports.photo_path and p.archived_at is null
  ))
 )
 )
);
commit;
))
 ))
 or (category='specific_album' and album_id is not null and album_photo_id is null and post_id is null and photo_path is null)
 or (category not in ('specific_photo','specific_album') and photo_path is null and post_id is null and album_id is null and album_photo_id is null)
);
drop index public.profile_reports_unique_target_reason_photo;
create unique index profile_reports_unique_target_reason_photo on public.profile_reports(reporter_user_id,target_vatra_id,category,reason,coalesce(photo_path,''),coalesce(album_id::text,''));
create policy report_visible_album_target on public.profile_reports as restrictive for insert to authenticated with check (
 album_id is null or (
 resolution='' and resolved_at is null and exists (
  select 1 from public.photo_albums a where a.id=profile_reports.album_id and a.owner_vatra_id=profile_reports.target_vatra_id
  and (category='specific_album' and not a.is_personal or category='specific_photo' and exists (
   select 1 from public.album_photos p where p.id=profile_reports.album_photo_id and p.album_id=a.id and p.owner_vatra_id=a.owner_vatra_id and p.media_path=profile_reports.photo_path and p.archived_at is null
  ))
 )
 )
);
commit;
))
  or (post_id is null and album_id is not null and album_photo_id is not null and photo_path ~ ('^'||target_vatra_id::text||'/albums/'||album_id::text||'/[0-9a-f-]{36}[.](jpg|jpeg|png|webp)
 ))
 or (category='specific_album' and album_id is not null and album_photo_id is null and post_id is null and photo_path is null)
 or (category not in ('specific_photo','specific_album') and photo_path is null and post_id is null and album_id is null and album_photo_id is null)
);
drop index public.profile_reports_unique_target_reason_photo;
create unique index profile_reports_unique_target_reason_photo on public.profile_reports(reporter_user_id,target_vatra_id,category,reason,coalesce(photo_path,''),coalesce(album_id::text,''));
create policy report_visible_album_target on public.profile_reports as restrictive for insert to authenticated with check (
 album_id is null or (
 resolution='' and resolved_at is null and exists (
  select 1 from public.photo_albums a where a.id=profile_reports.album_id and a.owner_vatra_id=profile_reports.target_vatra_id
  and (category='specific_album' and not a.is_personal or category='specific_photo' and exists (
   select 1 from public.album_photos p where p.id=profile_reports.album_photo_id and p.album_id=a.id and p.owner_vatra_id=a.owner_vatra_id and p.media_path=profile_reports.photo_path and p.archived_at is null
  ))
 )
 )
);
commit;
))
 ))
 or (category='specific_album' and album_id is not null and album_photo_id is null and post_id is null and photo_path is null)
 or (category not in ('specific_photo','specific_album') and photo_path is null and post_id is null and album_id is null and album_photo_id is null)
);
drop index public.profile_reports_unique_target_reason_photo;
create unique index profile_reports_unique_target_reason_photo on public.profile_reports(reporter_user_id,target_vatra_id,category,reason,coalesce(photo_path,''),coalesce(album_id::text,''));
create policy report_visible_album_target on public.profile_reports as restrictive for insert to authenticated with check (
 album_id is null or (
 resolution='' and resolved_at is null and exists (
  select 1 from public.photo_albums a where a.id=profile_reports.album_id and a.owner_vatra_id=profile_reports.target_vatra_id
  and (category='specific_album' and not a.is_personal or category='specific_photo' and exists (
   select 1 from public.album_photos p where p.id=profile_reports.album_photo_id and p.album_id=a.id and p.owner_vatra_id=a.owner_vatra_id and p.media_path=profile_reports.photo_path and p.archived_at is null
  ))
 )
 )
);
commit;
