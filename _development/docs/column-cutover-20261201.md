# Column cutover — 2026-12-01
Production migration `20261201153429_consolidate_remaining_51_member_and_content_columns` completed at 15:34:29 UTC. The exact recorded statements for this and the preceding 38 December 1 migrations are archived in the migration directory. Do not manually reapply these to an existing database. Full fresh-project replay of the entire historical chain is not verified: earlier migrations have production-specific catalog guards and managed-service prerequisites.

## Release evidence
- VATRA main 21b5ce4ce9b5f47c3253c47c970cf17034dd01b7, Pages run 46680010771 successful.
- ADMIN main 0900a03ed2434236b80ae10df1bda862e00bfd53; legacy and canonical installer CI passed.
- public-profile-names v8 active with verify_jwt=true; deployed source verified.
- 51/51 columns canonical, 41/41 final routine hashes, 38 accounts before/after, 0 invalid indexes or foreign keys. Post-cutover catalog: 38 public profiles, 16 feed posts, 12 post comments; no public base tables without RLS.
- 16 aliases still present. Available logs after migration: 7 PostgREST and 6 PostgreSQL events, no matching error/legacy markers; previous 24h includes 145 Edge log alias matches. This is insufficient observation to declare all clients migrated. Recheck actual requests before retiring aliases.
- 35 Storage policies staged and tested in PR #494, not deployed: postgres lacks managed table owner privileges. Do not change ownership or grants to bypass this.
- VATRA-BETA unchanged.

Rollback requires the tested consolidated rollback SQL, subject to exact source/catalog guards and coordination with the client. Do not roll back live user rows. No live data is included in this history archive.

## Remaining identity sequence names

Production migration `20261201155655_normalize_remaining_identity_sequence_names` applied. Two sequences renamed: `admin_private.admin_audit-id-seq` and `public.communities_club-id-seq`. Both original names absent; identity dependencies, sequence properties, ACLs and values unchanged (44 and 6 respectively). First attempt failed before rename and rolled back; corrected scalar sequence-state read succeeded. No account or content changes. Archive now contains 40 applied migrations.
