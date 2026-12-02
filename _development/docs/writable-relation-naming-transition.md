# Writable relation naming transition

Status: planning / read-only inventory. No production renames in this batch for the eight tables below.

Naming rule: no legacy `vatra_` prefix; at most one underscore, remaining word separators are hyphens.

| Current table | Canonical target | Observed runtime clients | Observed operations |
| --- | --- | --- | --- |
| album_photo_likes | album_photo-likes | photo-albums.js | SELECT incl. exact count, INSERT, DELETE |
| avatar_comment_likes | avatar_comment-likes | profile.js, profile-avatar-comment-row.js | SELECT, INSERT, DELETE |
| avatar_photo_descriptions | avatar_photo-descriptions | profile.js | DELETE; inspect dynamic metadata operations before transition |
| avatar_photo_tags | avatar_photo-tags | profile.js | SELECT, INSERT, DELETE |
| photo_album_comments | photo_album-comments | photo-albums.js, notifications.js | SELECT, INSERT RETURNING, DELETE |
| post_comment_likes | post_comment-likes | post-interactions.js | SELECT incl. exact count, INSERT, DELETE RETURNING |
| post_poll_votes | post_poll-votes | post-interactions.js | SELECT, INSERT/UPDATE/DELETE RETURNING |
| scheduled_feed_posts | scheduled_feed-posts | feed.js, profile.js, post-composer-ui.js | SELECT, INSERT via conditional relation name, UPDATE RETURNING |

Inventory is based on source inspection at the current PR branch and prior static searches of the main repositories. Not an exhaustive proof of absence of dynamic calls, external clients, cached bundles or PostgREST embedding.

## Required before any writable table rename

- Verify all direct and dynamically constructed relation names, upserts, onConflict, embedded relationship paths, Realtime and Edge/Cron references, and current production clients.
- Preserve original table OID, constraints, triggers, column defaults/identity, RLS, ACL, and all stored routine dependencies. Keep historical migration fixtures immutable.
- Never use a simple view as an assumed equivalent for writable PostgREST endpoints: upsert/conflict inference, defaults, relationship discovery, return representations, and privilege behavior require explicit tests.
- Use isolated synthetic accounts and rows, test authorized/unauthorized read and write parity, duplicate constraints, generated keys, RETURNING, and failure rollback. Do not mutate real member content to test.
- Update client paths and actual asset blob revisions, run complete CI, deploy verified client and keep an explicit rollback path. Do not modify VATRA-BETA.
- Retire compatibility endpoints only once active deployments and usage are verified; no blanket grant changes.

The previous read-only transition is not a template for automatic conversion of these eight writable relations.
