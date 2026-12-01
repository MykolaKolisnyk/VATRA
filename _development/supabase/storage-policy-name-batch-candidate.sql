-- STAGED ONLY. Execute as the legitimate storage.objects owner in one transaction.
-- Rename 35 policies; no predicate, role, command or RLS changes.
-- Do not change table ownership, grants or RLS to run this migration.
set local lock_timeout='3s';
set local statement_timeout='30s';
set local search_path=pg_catalog;
do $storage_names$
declare r record; t oid:=to_regclass('storage.objects'); p oid; before_all jsonb; after_all jsonb; changed int:=0;
begin
 if t is null or not exists(select 1 from pg_class where oid=t and relowner=current_user::regrole and relrowsecurity) then
  raise exception 'Storage owner required; no changes permitted';
 end if;
 lock table storage.objects in access exclusive mode;
 if (select count(*) from pg_policy where polrelid=t)<>35 then raise exception 'Storage policy inventory drift'; end if;
 select jsonb_agg(to_jsonb(x)-'polname' order by x.oid) into before_all from pg_policy x where x.polrelid=t;
 for r in select * from (values
 ('attachment_upload_owner','attachment_upload-owner','PERMISSIVE','INSERT','{authenticated}'),
 ('attachment_upload_owner_clean_buckets','attachment_upload-owner-clean-buckets','PERMISSIVE','INSERT','{authenticated}'),
 ('clips_delete_owner','clips_delete-owner','PERMISSIVE','DELETE','{authenticated}'),
 ('clips_read_allowed','clips_read-allowed','PERMISSIVE','SELECT','{authenticated}'),
 ('clips_upload_owner','clips_upload-owner','PERMISSIVE','INSERT','{authenticated}'),
 ('comments_media_read_allowed_clean_buckets','comments_media-read-allowed-clean-buckets','PERMISSIVE','SELECT','{authenticated}'),
 ('gallery_media_read_allowed_clean_buckets','gallery_media-read-allowed-clean-buckets','PERMISSIVE','SELECT','{authenticated}'),
 ('gallery_private_webp_previews_read','gallery_private-webp-previews-read','PERMISSIVE','SELECT','{authenticated}'),
 ('posts_media_delete_owner_clean_buckets','posts_media-delete-owner-clean-buckets','PERMISSIVE','DELETE','{authenticated}'),
 ('posts_media_read_authenticated_clean_buckets','posts_media-read-authenticated-clean-buckets','PERMISSIVE','SELECT','{authenticated}'),
 ('profile_image_delete_owner','profile_image-delete-owner','PERMISSIVE','DELETE','{authenticated}'),
 ('profile_image_delete_owner_clean_buckets','profile_image-delete-owner-clean-buckets','PERMISSIVE','DELETE','{authenticated}'),
 ('profile_image_read_public','profile_image-read-public','PERMISSIVE','SELECT','{anon,authenticated}'),
 ('profile_image_read_public_clean_buckets','profile_image-read-public-clean-buckets','PERMISSIVE','SELECT','{anon,authenticated}'),
 ('profile_image_upload_owner','profile_image-upload-owner','PERMISSIVE','INSERT','{authenticated}'),
 ('profile_image_upload_owner_clean_buckets','profile_image-upload-owner-clean-buckets','PERMISSIVE','INSERT','{authenticated}'),
 ('stories_bucket_delete_owner','stories_bucket-delete-owner','PERMISSIVE','DELETE','{authenticated}'),
 ('stories_bucket_read_allowed','stories_bucket-read-allowed','PERMISSIVE','SELECT','{authenticated}'),
 ('stories_bucket_upload_owner','stories_bucket-upload-owner','PERMISSIVE','INSERT','{authenticated}'),
 ('stories_media_delete_owner_clean_buckets','stories_media-delete-owner-clean-buckets','PERMISSIVE','DELETE','{authenticated}'),
 ('stories_media_read_allowed_clean_buckets','stories_media-read-allowed-clean-buckets','PERMISSIVE','SELECT','{authenticated}'),
 ('vatra_admin_active_account','admin_active-account','RESTRICTIVE','ALL','{authenticated}'),
 ('vatra_admin_exact_report_photo','admin_exact-report-photo','PERMISSIVE','SELECT','{authenticated}'),
 ('vatra_album_storage_owner_delete','album_storage-owner-delete','PERMISSIVE','DELETE','{authenticated}'),
 ('vatra_album_storage_owner_upload','album_storage-owner-upload','PERMISSIVE','INSERT','{authenticated}'),
 ('vatra_album_storage_read','album_storage-read','PERMISSIVE','SELECT','{authenticated}'),
 ('vatra_comments_media_read_allowed','comments_media-read-allowed','PERMISSIVE','SELECT','{authenticated}'),
 ('vatra_gallery_media_read_allowed','gallery_media-read-allowed','PERMISSIVE','SELECT','{authenticated}'),
 ('vatra_market_image_delete','market_image-delete','PERMISSIVE','DELETE','{authenticated}'),
 ('vatra_market_image_insert','market_image-insert','PERMISSIVE','INSERT','{authenticated}'),
 ('vatra_market_image_read','market_image-read','PERMISSIVE','SELECT','{authenticated}'),
 ('vatra_posts_media_delete_owner','posts_media-delete-owner','PERMISSIVE','DELETE','{authenticated}'),
 ('vatra_posts_media_read_authenticated','posts_media-read-authenticated','PERMISSIVE','SELECT','{authenticated}'),
 ('vatra_stories_media_delete_owner','stories_media-delete-owner','PERMISSIVE','DELETE','{authenticated}'),
 ('vatra_stories_media_read_allowed','stories_media-read-allowed','PERMISSIVE','SELECT','{authenticated}')
 ) v(old_name,new_name,permissive,command,roles)
 loop
  select x.oid into strict p from pg_policy x join pg_policies y on y.schemaname='storage' and y.tablename='objects' and y.policyname=x.polname where x.polrelid=t and x.polname=r.old_name and y.permissive=r.permissive and y.cmd=r.command and y.roles::text=r.roles;
  if exists(select 1 from pg_policy where polrelid=t and polname=r.new_name) then raise exception 'Storage policy name collision: %',r.new_name; end if;
  execute format('alter policy %I on storage.objects rename to %I',r.old_name,r.new_name);
  if not exists(select 1 from pg_policy where oid=p and polrelid=t and polname=r.new_name) then raise exception 'Storage policy identity changed'; end if;
  changed:=changed+1;
 end loop;
 select jsonb_agg(to_jsonb(x)-'polname' order by x.oid) into after_all from pg_policy x where x.polrelid=t;
 if changed<>35 or before_all is distinct from after_all then raise exception 'Storage policy semantics changed'; end if;
end
$storage_names$;
