# Remaining column batches — 2026-12-01

Live catalog verification: 12/63 original targets applied; 51 remain. This is an impact inventory, not executable DDL. Each group needs explicit client and RPC contract review; shared routines can require several groups to migrate together. Exact-token routine matches may refer to arguments or JSON keys rather than actual columns.

| Group | Columns | Relations | Candidate routines | Realtime |
|---|---:|---:|---:|---|
| identity | 13 | 13 | 27 | no |
| photos | 12 | 8 | 13 | no |
| communities | 2 | 2 | 10 | no |
| posts | 7 | 4 | 15 | no |
| marketplace | 5 | 4 | 9 | no |
| blocks | 2 | 1 | 1 | no |
| notifications-gifts | 4 | 2 | 4 | yes |
| presence | 1 | 1 | 1 | no |
| reports | 2 | 1 | 2 | no |
| stories | 3 | 3 | 10 | no |

## identity

| Relation | Current | Proposed | Catalog dependencies | Client DML |
|---|---|---|---:|---|
| admin_private.account_restrictions | vatra_id | member_id | 2 | no |
| public.account_states | vatra_id | member_id | 7 | yes |
| public.accounts | vatra_id | member_id | 128 | yes |
| public.member_directory | vatra_id | member_id | 26 | yes |
| public.onboarding_done | vatra_id | member_id | 4 | no |
| public.post_poll-voters | vatra_id | member_id | 1 | yes |
| public.profile_details | vatra_id | member_id | 9 | yes |
| public.profile_media | vatra_id | member_id | 11 | yes |
| public.profile_preferences | vatra_id | member_id | 17 | yes |
| public.profile_presence | vatra_id | member_id | 8 | yes |
| public.public_profiles | vatra_id | member_id | 7 | yes |
| public.verification_requests | vatra_id | member_id | 2 | no |
| public.verified_accounts | vatra_id | member_id | 2 | yes |

Candidate routine review: `"avatar_comment-page"(bigint,text,text,integer,integer)`, `"comment_thread-page"(text,uuid,text,integer,integer,uuid)`, `"has_block-between"(bigint)`, `"post_engagement-page"(jsonb)`, `admin_private.mutate(text,text,text,text)`, `admin_private.my_restriction()`, `admin_private.read_data(text,text,text,integer)`, `admin_private.verification_state()`, `admin_private.verification_submit(text)`, `comment_page(text,uuid,text,integer,integer)`, `guest_private.active_member(bigint)`, `guest_private.public_name(bigint)`, `internal."award_beta-member-gift"()`, `internal."award_welcome-gift"()`, `private."assign_member-id"()`, `private."emit_member-notification"()`, `private."notify_friend-declined"()`, `private."publish_registered-vatra-name"()`, `private."record_deleted-account"()`, `private."stamp_profile-presence"()`, `private."sync_account-state"()`, `private."sync_public-post-liker"()`, `restriction_private.read_notice(text,text)`, `scheduler."publish_due-posts"()`, `search_site(text,integer)`, `security_private.allowed()`, `validate_vote()`.

## photos

| Relation | Current | Proposed | Catalog dependencies | Client DML |
|---|---|---|---:|---|
| public.album_photos | owner_vatra_id | owner_member-id | 12 | yes |
| public.avatar_comments | author_vatra_id | author_member-id | 4 | yes |
| public.avatar_comments | owner_vatra_id | owner_member-id | 8 | yes |
| public.avatar_likes | owner_vatra_id | owner_member-id | 7 | yes |
| public.avatar_photo-descriptions | owner_vatra_id | owner_member-id | 10 | yes |
| public.avatar_photo-tags | owner_vatra_id | owner_member-id | 9 | yes |
| public.avatar_photo-tags | tagged_vatra_id | tagged_member-id | 7 | yes |
| public.photo_album-comments | author_vatra_id | author_member-id | 4 | yes |
| public.photo_album-summaries | owner_vatra_id | owner_member-id | 1 | yes |
| public.photo_album-summaries | show_in_photos | show_in-photos | 1 | yes |
| public.photo_albums | owner_vatra_id | owner_member-id | 16 | yes |
| public.photo_albums | show_in_photos | show_in-photos | 2 | yes |

Candidate routine review: `"album_photo-preserve-source"()`, `"avatar_comment-page"(bigint,text,text,integer,integer)`, `"avatar_description-preserve-source"()`, `"post_engagement-page"(jsonb)`, `admin_private.read_data(text,text,text,integer)`, `private."emit_member-notification"()`, `"comment_thread-page"(text,uuid,text,integer,integer,uuid)`, `"scheduled_post-guard"()`, `admin_private.verification_state()`, `comment_page(text,uuid,text,integer,integer)`, `private."on_person-post-delete"()`, `private."on_post-comment-delete"()`, `scheduler."publish_due-posts"()`.

## communities

| Relation | Current | Proposed | Catalog dependencies | Client DML |
|---|---|---|---:|---|
| public.community_follows | member_vatra_id | member_id | 8 | yes |
| public.community_posts | author_vatra_id | author_member-id | 12 | yes |

Candidate routine review: `"avatar_comment-page"(bigint,text,text,integer,integer)`, `"comment_thread-page"(text,uuid,text,integer,integer,uuid)`, `"scheduled_post-guard"()`, `admin_private.read_data(text,text,text,integer)`, `admin_private.verification_state()`, `comment_page(text,uuid,text,integer,integer)`, `private."emit_member-notification"()`, `private."on_person-post-delete"()`, `private."on_post-comment-delete"()`, `scheduler."publish_due-posts"()`.

## posts

| Relation | Current | Proposed | Catalog dependencies | Client DML |
|---|---|---|---:|---|
| public.feed_posts | author_vatra_id | author_member-id | 18 | yes |
| public.feed_posts | shared_post_id | shared_post-id | 8 | yes |
| public.feed_posts | shared_post_kind | shared_post-kind | 3 | yes |
| public.post_comments | author_vatra_id | author_member-id | 5 | yes |
| public.post_comments | parent_comment_id | parent_comment-id | 5 | yes |
| public.post_saves | owner_vatra_id | owner_member-id | 6 | yes |
| public.scheduled_feed-posts | author_vatra_id | author_member-id | 4 | yes |

Candidate routine review: `"avatar_comment-page"(bigint,text,text,integer,integer)`, `"comment_thread-page"(text,uuid,text,integer,integer,uuid)`, `"scheduled_post-guard"()`, `admin_private.read_data(text,text,text,integer)`, `admin_private.verification_state()`, `comment_page(text,uuid,text,integer,integer)`, `private."emit_member-notification"()`, `private."on_person-post-delete"()`, `private."on_post-comment-delete"()`, `scheduler."publish_due-posts"()`, `"post_engagement-page"(jsonb)`, `"comment_reply-counts"(text,uuid,uuid[])`, `private."validate_comment-reply"()`, `"album_photo-preserve-source"()`, `"avatar_description-preserve-source"()`.

## marketplace

| Relation | Current | Proposed | Catalog dependencies | Client DML |
|---|---|---|---:|---|
| public.marketplace_cases | seller_vatra_id | seller_member-id | 0 | yes |
| public.marketplace_listings | rules_accepted_at | rules_accepted-at | 0 | yes |
| public.marketplace_listings | seller_vatra_id | seller_member-id | 10 | yes |
| public.marketplace_moderation-history | seller_vatra_id | seller_member-id | 1 | no |
| public.marketplace_suspensions | seller_vatra_id | seller_member-id | 4 | yes |

Candidate routine review: `admin_private.mutate(text,text,text,text)`, `admin_private.read_data(text,text,text,integer)`, `market_private."log_case-resolution"()`, `market_private."set_case-seller"()`, `market_private.guard_listing()`, `market_private.is_suspended(bigint)`, `market_private.log_listing()`, `market_private.log_suspension()`, `search_site(text,integer)`.

## blocks

| Relation | Current | Proposed | Catalog dependencies | Client DML |
|---|---|---|---:|---|
| public.member_blocks | blocked_vatra_id | blocked_member-id | 8 | yes |
| public.member_blocks | blocker_vatra_id | blocker_member-id | 9 | yes |

Candidate routine review: `"has_block-between"(bigint)`.

## notifications-gifts

| Relation | Current | Proposed | Catalog dependencies | Client DML |
|---|---|---|---:|---|
| public.member_notifications | actor_vatra_id | actor_member-id | 3 | yes |
| public.member_notifications | avatar_owner_vatra_id | avatar_owner-member-id | 0 | yes |
| public.member_notifications | recipient_vatra_id | recipient_member-id | 8 | yes |
| public.profile_gifts | recipient_vatra_id | recipient_member-id | 4 | yes |

Candidate routine review: `private."emit_member-notification"()`, `private."notify_friend-declined"()`, `internal."award_beta-member-gift"()`, `internal."award_welcome-gift"()`.

## presence

| Relation | Current | Proposed | Catalog dependencies | Client DML |
|---|---|---|---:|---|
| public.profile_presence | last_seen_at | last_seen-at | 2 | yes |

Candidate routine review: `private."stamp_profile-presence"()`.

## reports

| Relation | Current | Proposed | Catalog dependencies | Client DML |
|---|---|---|---:|---|
| public.profile_reports | album_photo_id | album_photo-id | 3 | yes |
| public.profile_reports | target_vatra_id | target_member-id | 8 | yes |

Candidate routine review: `admin_private."can_read-report-photo"(text,text)`, `admin_private.read_data(text,text,text,integer)`.

## stories

| Relation | Current | Proposed | Catalog dependencies | Client DML |
|---|---|---|---:|---|
| public.stories | author_vatra_id | author_member-id | 17 | yes |
| public.story_reactions | reactor_vatra_id | reactor_member-id | 8 | yes |
| public.story_views | viewer_vatra_id | viewer_member-id | 6 | yes |

Candidate routine review: `"avatar_comment-page"(bigint,text,text,integer,integer)`, `"comment_thread-page"(text,uuid,text,integer,integer,uuid)`, `"scheduled_post-guard"()`, `admin_private.read_data(text,text,text,integer)`, `admin_private.verification_state()`, `comment_page(text,uuid,text,integer,integer)`, `private."emit_member-notification"()`, `private."on_person-post-delete"()`, `private."on_post-comment-delete"()`, `scheduler."publish_due-posts"()`.

## Deployment gates

- Preserve numeric member IDs separately from auth UUIDs. Do not bulk replace JSON keys, parameter names or display labels.
- Realtime notifications require client payload migration; don't change event keys blindly.
- Identity group spans shared account/member-directory foreign keys and API projections. Coordinate all supported clients and Edge functions before changing public contracts.
- Old VATRA-ADMIN install scripts are historical; prepare a consolidated compatible installation path before reusing them.
- No data deletion based on identifier counts. No BETA or stable deployment in this branch.
