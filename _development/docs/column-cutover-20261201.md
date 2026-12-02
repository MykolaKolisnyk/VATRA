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

## Compatibility API retirement

Production migration `20261201160528_retire_final_18_compatibility_aliases` applied after consolidated catalog/HTTP CI, source and dependency checks, and about 30 minutes of post-cutover observation (423 events, 7 canonical name matches, zero legacy matches). This is not proof that every previously opened tab has upgraded; refresh may be needed. Exact restoration SQL retained. All 11 canonical relations and 7 canonical RPCs remain, 18 compatibility objects absent, 38 accounts and profiles, 16 feed posts, 12 comments, no invalid indexes or foreign keys, no public base tables without RLS. Restriction notice and managed event trigger excluded. Archive contains 41 applied migrations.

## Published canonical-first client and final catalog audit

VATRA main `90288fa62a236c13db38e25fc526de8474085e09`, Pages run 46688447730 successful (build, deploy, status). ADMIN main `ece52e4d57de04fe01aee451b5179520d8579a98`, installer CI 46687748488 successful. public-profile-names v9 ACTIVE with JWT required and verified source. Canonical-first client browser, SQL/HTTP, scale, artifact build and Windows checks passed; repeat macOS run pending, earlier macOS passed on identical production code. Production authenticated browser session was not directly exercised.

Run `_development/supabase/final-cutover-audit.sql` read-only to check the 18 removed APIs, canonical targets, application names, RLS, views, ordinary-role access, indexes and foreign keys. All nine checks returned zero violations on December 1. The seven RLS-enabled tables without policies are closed to anon/authenticated; do not add permissive policies merely to silence informational lint. Eight unused-index notices are not evidence of redundancy; exact-duplicate catalog check returned none. Keep these indexes until representative workload evidence supports a change.

Remaining exceptions: 35 Storage policies (managed owner unavailable), restriction-notice RPC (separate Edge deployment authorization unresolved), managed RLS event trigger routine. Supabase advisor warning: leaked-password protection disabled; configuration requires an authorized dashboard change. Do not bypass ownership, widen grants, or recreate managed objects. The 41-migration archive remains unchanged. Historical clean-project replay of the entire chain is not certified.
