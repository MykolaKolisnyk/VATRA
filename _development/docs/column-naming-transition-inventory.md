# Column naming transition inventory — 2026-12-01

Read-only live catalog snapshot. 63 original-scope targets: 60 base-table columns and 3 canonical view outputs. Transitional alias outputs are excluded. No column has been changed or deleted. Names below are proposals, not executable migrations.

Numeric member identifiers are kept distinct from authentication UUIDs: `vatra_id` → `member_id`, `author_vatra_id` → `author_member-id` (and analogous roles). Other multi-underscore names retain the first underscore and use hyphens for subsequent separators. Quoted SQL identifiers are required. Review semantics before applying.

| Schema | Relation | Original column | Proposed | Type | Catalog dependents | Routine text hits | Client DML | Realtime | Collision |
|---|---|---|---|---|---:|---:|---|---:|---|
| admin_private | account_restrictions | notice_used_sent_at | notice_used-sent-at | timestamp with time zone | 0 | 1 | no | 0 | no |
| admin_private | account_restrictions | notice_window_at | notice_window-at | timestamp with time zone | 0 | 1 | no | 0 | no |
| admin_private | account_restrictions | vatra_id | member_id | bigint | 2 | 40 | no | 0 | no |
| admin_private | admin_staff | unlocked_session_id | unlocked_session-id | uuid | 2 | 3 | no | 0 | no |
| public | account_states | vatra_id | member_id | bigint | 7 | 40 | yes | 0 | no |
| public | accounts | vatra_id | member_id | bigint | 128 | 40 | yes | 0 | no |
| public | album_photos | owner_vatra_id | owner_member-id | bigint | 12 | 6 | yes | 0 | no |
| public | avatar_comments | author_vatra_id | author_member-id | bigint | 4 | 10 | yes | 0 | no |
| public | avatar_comments | owner_vatra_id | owner_member-id | bigint | 8 | 6 | yes | 0 | no |
| public | avatar_likes | owner_vatra_id | owner_member-id | bigint | 7 | 6 | yes | 0 | no |
| public | avatar_photo-descriptions | owner_vatra_id | owner_member-id | bigint | 10 | 6 | yes | 0 | no |
| public | avatar_photo-tags | owner_vatra_id | owner_member-id | bigint | 9 | 6 | yes | 0 | no |
| public | avatar_photo-tags | tagged_vatra_id | tagged_member-id | bigint | 7 | 0 | yes | 0 | no |
| public | community_follows | member_vatra_id | member_id | bigint | 8 | 0 | yes | 0 | no |
| public | community_posts | author_vatra_id | author_member-id | bigint | 12 | 10 | yes | 0 | no |
| public | feed_posts | author_vatra_id | author_member-id | bigint | 18 | 10 | yes | 0 | no |
| public | feed_posts | shared_post_id | shared_post-id | uuid | 8 | 3 | yes | 0 | no |
| public | feed_posts | shared_post_kind | shared_post-kind | text | 3 | 1 | yes | 0 | no |
| public | marketplace_cases | seller_vatra_id | seller_member-id | bigint | 0 | 9 | yes | 0 | no |
| public | marketplace_listings | rules_accepted_at | rules_accepted-at | timestamp with time zone | 0 | 1 | yes | 0 | no |
| public | marketplace_listings | seller_vatra_id | seller_member-id | bigint | 10 | 9 | yes | 0 | no |
| public | marketplace_moderation-history | seller_vatra_id | seller_member-id | bigint | 1 | 9 | no | 0 | no |
| public | marketplace_suspensions | seller_vatra_id | seller_member-id | bigint | 4 | 9 | yes | 0 | no |
| public | member_blocks | blocked_vatra_id | blocked_member-id | bigint | 8 | 1 | yes | 0 | no |
| public | member_blocks | blocker_vatra_id | blocker_member-id | bigint | 9 | 1 | yes | 0 | no |
| public | member_directory | vatra_id | member_id | bigint | 26 | 40 | yes | 0 | no |
| public | member_notifications | actor_vatra_id | actor_member-id | bigint | 3 | 2 | yes | 1 | no |
| public | member_notifications | avatar_owner_vatra_id | avatar_owner-member-id | bigint | 0 | 1 | yes | 1 | no |
| public | member_notifications | recipient_vatra_id | recipient_member-id | bigint | 8 | 4 | yes | 1 | no |
| public | onboarding_done | vatra_id | member_id | bigint | 4 | 40 | no | 0 | no |
| public | photo_album-comments | author_vatra_id | author_member-id | bigint | 4 | 10 | yes | 0 | no |
| public | photo_album-summaries | owner_vatra_id | owner_member-id | bigint | 1 | 6 | yes | 0 | no |
| public | photo_album-summaries | show_in_photos | show_in-photos | boolean | 1 | 0 | yes | 0 | no |
| public | photo_albums | owner_vatra_id | owner_member-id | bigint | 16 | 6 | yes | 0 | no |
| public | photo_albums | show_in_photos | show_in-photos | boolean | 2 | 0 | yes | 0 | no |
| public | post_comments | author_vatra_id | author_member-id | bigint | 5 | 10 | yes | 0 | no |
| public | post_comments | parent_comment_id | parent_comment-id | uuid | 5 | 4 | yes | 0 | no |
| public | post_comments | person_post_id | person_post-id | uuid | 3 | 2 | yes | 0 | no |
| public | post_like-members | liker_vatra_id | liker_member-id | bigint | 4 | 1 | yes | 0 | no |
| public | post_likes | person_post_id | person_post-id | uuid | 3 | 2 | yes | 0 | no |
| public | post_poll-visible-choices | voter_vatra_id | voter_member-id | bigint | 5 | 2 | yes | 0 | no |
| public | post_poll-voters | vatra_id | member_id | bigint | 1 | 40 | yes | 0 | no |
| public | post_poll-votes | voter_vatra_id | voter_member-id | bigint | 3 | 2 | yes | 0 | no |
| public | post_saves | owner_vatra_id | owner_member-id | bigint | 6 | 6 | yes | 0 | no |
| public | post_saves | person_post_id | person_post-id | uuid | 3 | 2 | yes | 0 | no |
| public | profile_details | vatra_id | member_id | bigint | 9 | 40 | yes | 0 | no |
| public | profile_gifts | recipient_vatra_id | recipient_member-id | bigint | 4 | 4 | yes | 0 | no |
| public | profile_media | vatra_id | member_id | bigint | 11 | 40 | yes | 0 | no |
| public | profile_preferences | vatra_id | member_id | bigint | 17 | 40 | yes | 0 | no |
| public | profile_presence | last_seen_at | last_seen-at | timestamp with time zone | 2 | 1 | yes | 0 | no |
| public | profile_presence | vatra_id | member_id | bigint | 8 | 40 | yes | 0 | no |
| public | profile_reports | album_photo_id | album_photo-id | uuid | 3 | 2 | yes | 0 | no |
| public | profile_reports | reporter_user_id | reporter_user-id | uuid | 4 | 1 | yes | 0 | no |
| public | profile_reports | target_vatra_id | target_member-id | bigint | 8 | 2 | yes | 0 | no |
| public | public_profiles | vatra_id | member_id | bigint | 7 | 40 | yes | 0 | no |
| public | scheduled_feed-posts | author_vatra_id | author_member-id | bigint | 4 | 10 | yes | 0 | no |
| public | scheduled_feed-posts | next_attempt_at | next_attempt-at | timestamp with time zone | 1 | 2 | yes | 0 | no |
| public | scheduled_feed-posts | published_post_id | published_post-id | uuid | 5 | 2 | yes | 0 | no |
| public | stories | author_vatra_id | author_member-id | bigint | 17 | 10 | yes | 0 | no |
| public | story_reactions | reactor_vatra_id | reactor_member-id | bigint | 8 | 0 | yes | 0 | no |
| public | story_views | viewer_vatra_id | viewer_member-id | bigint | 6 | 0 | yes | 0 | no |
| public | verification_requests | vatra_id | member_id | bigint | 2 | 40 | no | 0 | no |
| public | verified_accounts | vatra_id | member_id | bigint | 2 | 40 | yes | 0 | no |

Text-hit counts are global substring matches, not proof of per-column dependence; parsed catalog dependencies miss dynamic SQL and JSON property names. Column grants and managed API exposure require separate verification. Do not use this table as a bulk rename script.

Start with internal columns without direct client DML. Three candidates in admin_private: notice_used_sent_at, notice_window_at, unlocked_session_id. The latter has catalog dependencies; all have function text hits. Preserve restriction notices and session verification semantics. Public columns require coordinated API/client transition, including returned RPC fields, JSON keys, FK hints, realtime payloads, legacy views and cached clients. Do not add duplicate writable columns just to preserve compatibility. No DROP authorized solely by a zero reference count.

## First internal-column dependency review

| Original | Proposed | Reviewed routine references |
|---|---|---|
| notice_used_sent_at | notice_used-sent-at | restriction_private.read_notice(text,text): 2 |
| notice_window_at | notice_window-at | restriction_private.read_notice(text,text): 8 |
| unlocked_session_id | unlocked_session-id | admin_private.lock_panel(): 2; require_staff(): 1; unlock(text): 1 |

All three columns are internal; anon/authenticated lack direct table DML. Preserve notice deduplication/rate-window semantics and administrator session binding. Exact routine hashes were captured by read-only preflight. No claim of retirement: these are active dependencies. No change to live columns or restriction Edge deployment. Test the actual functions on isolated fixtures before proposing application. The managed API schema setting is unavailable from the project-details connector, and the role-setting lookup returned no explicit pgrst.db_schemas setting. This does not establish that private schemas are unexposed.

## Derived-column and short-name review

`community_follows.member_vatra_id` should become `member_id`, not `member_member-id`: the table has only club_id, member_vatra_id and created_at; the shorter proposed name does not collide. The three `person_post_id` fields in post_comments, post_likes and post_saves are stored generated columns, derived from post_kind and post_id. They support validated foreign keys for personal posts; they are not redundant copies that can be removed without replacing referential integrity. Preserve the generated expression, FK and cascade behavior during naming changes. No live changes.
