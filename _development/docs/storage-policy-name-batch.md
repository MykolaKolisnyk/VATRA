# Storage policy naming — owner-gated candidate

Read-only live inventory: 35 policies, including 14 with `vatra_`. All names have more than one underscore. This separate package preserves policy OIDs, commands, roles, permissiveness and predicates. It is not a production deployment. Live `storage.objects` owner is `supabase_storage_admin`; the connected `postgres` role does not have owner-role usage. Do not attempt to bypass that restriction. The owner must review and run both the candidate and any rollback in explicit transactions. No bucket or user content is removed. Historical installer references to policy names must be reviewed before any release.

| Current | Proposed |
|---|---|
| `attachment_upload_owner` | `attachment_upload-owner` |
| `attachment_upload_owner_clean_buckets` | `attachment_upload-owner-clean-buckets` |
| `clips_delete_owner` | `clips_delete-owner` |
| `clips_read_allowed` | `clips_read-allowed` |
| `clips_upload_owner` | `clips_upload-owner` |
| `comments_media_read_allowed_clean_buckets` | `comments_media-read-allowed-clean-buckets` |
| `gallery_media_read_allowed_clean_buckets` | `gallery_media-read-allowed-clean-buckets` |
| `gallery_private_webp_previews_read` | `gallery_private-webp-previews-read` |
| `posts_media_delete_owner_clean_buckets` | `posts_media-delete-owner-clean-buckets` |
| `posts_media_read_authenticated_clean_buckets` | `posts_media-read-authenticated-clean-buckets` |
| `profile_image_delete_owner` | `profile_image-delete-owner` |
| `profile_image_delete_owner_clean_buckets` | `profile_image-delete-owner-clean-buckets` |
| `profile_image_read_public` | `profile_image-read-public` |
| `profile_image_read_public_clean_buckets` | `profile_image-read-public-clean-buckets` |
| `profile_image_upload_owner` | `profile_image-upload-owner` |
| `profile_image_upload_owner_clean_buckets` | `profile_image-upload-owner-clean-buckets` |
| `stories_bucket_delete_owner` | `stories_bucket-delete-owner` |
| `stories_bucket_read_allowed` | `stories_bucket-read-allowed` |
| `stories_bucket_upload_owner` | `stories_bucket-upload-owner` |
| `stories_media_delete_owner_clean_buckets` | `stories_media-delete-owner-clean-buckets` |
| `stories_media_read_allowed_clean_buckets` | `stories_media-read-allowed-clean-buckets` |
| `vatra_admin_active_account` | `admin_active-account` |
| `vatra_admin_exact_report_photo` | `admin_exact-report-photo` |
| `vatra_album_storage_owner_delete` | `album_storage-owner-delete` |
| `vatra_album_storage_owner_upload` | `album_storage-owner-upload` |
| `vatra_album_storage_read` | `album_storage-read` |
| `vatra_comments_media_read_allowed` | `comments_media-read-allowed` |
| `vatra_gallery_media_read_allowed` | `gallery_media-read-allowed` |
| `vatra_market_image_delete` | `market_image-delete` |
| `vatra_market_image_insert` | `market_image-insert` |
| `vatra_market_image_read` | `market_image-read` |
| `vatra_posts_media_delete_owner` | `posts_media-delete-owner` |
| `vatra_posts_media_read_authenticated` | `posts_media-read-authenticated` |
| `vatra_stories_media_delete_owner` | `stories_media-delete-owner` |
| `vatra_stories_media_read_allowed` | `stories_media-read-allowed` |
