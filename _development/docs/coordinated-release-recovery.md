# VATRA / VATRA-ADMIN — coordinated release and recovery

This is a release runbook, not proof of deployment or backup. All database operations in the current draft preparation remain read-only. Do not publish production changes until all relevant gates pass.

## 1. Recovery gate — mandatory

- Confirm the exact target project in Supabase Dashboard. The Free plan does not include automatic daily backups.
- Follow the official [CLI backup and restore guide](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore) for roles, schema and data exports. Check installed CLI help for the supported remote target flag and verify its target before running. Store the exports on an encrypted, access-controlled drive outside all Git working trees; never paste passwords or connection URLs into chat or commit a database dump. The dump contains private account data.
- Preserve Supabase-managed schema customizations (Auth and Storage triggers/policies), custom roles and their recovery procedure, extension/configuration inventory, private Edge Function settings, Vault recovery requirements and Realtime configuration. The generic schema dump alone may not include managed objects. Never log or export live secret values into the repository.
- Separately back up actual Storage objects, including previews and private buckets, not just SQL metadata. Compare object manifests, bytes and hashes, and test restoration. See [database backup limitations](https://supabase.com/docs/guides/platform/backups).
- Use a controlled write pause or consistent recovery strategy covering concurrent writes and media cleanup; document the recovery point. Run `_development/supabase/release-recovery-inventory.sql` against source and isolated restored database. Save the outputs privately. Compare critical counts, bucket counts, RPC fingerprints and Realtime configuration. Fingerprints are drift indicators, not proof of equivalence across different PostgreSQL versions; investigate differences.
- Rehearse restoring to a separate isolated target without live webhooks, mail, cron or production credentials. Verify actual data, Auth and Storage recovery, RLS, and existing application functionality. Record success and recovery point privately. A successful dump or matching counts alone is not a restore test.
- No production migration if the recovery rehearsal has not been verified.

## 2. Release matrix

Release independently, one feature at a time. Recheck current head and main, wait for all CI jobs, and reconcile shared files and cache revision hashes after each merge. Passing an isolated fixture is not proof of production behavior.

| Feature | VATRA | ADMIN | Order |
| --- | --- | --- | --- |
| Articles | #461 | none | preflight -> articles-staged.sql -> postflight -> REST/RLS tests -> compatible frontend |
| Appeals | #484 | #2 | preflight -> appeal SQL -> password-proof SQL -> postflight -> verified gateway -> client -> ADMIN |
| Notifications | #485 | #3 | preflight -> official notification SQL -> postflight -> inbox + Realtime -> ADMIN |
| Link previews | #505 | none | read-only phase check -> link-preview-staged.sql -> postflight -> isolated REST and Edge runtime tests -> enable storage -> enable metadata -> enable images |
| Video | #414 | none | exact engine source/license review -> mobile/CSP and codec tests -> frontend |

SQL paths are under _development/supabase/ in the corresponding PR. Preflight and postflight are read-only; every result must be true at its expected phase. Staged SQL is not an instruction to apply it blindly. Use the project's established migration-history workflow, verify each transaction and do not rerun an already applied script.

## 3. Acceptance and stop rules

- Articles: confirm normal feed and direct links, article privacy, draft revision and publish idempotency, cover/media storage, archive/delete behavior and cleanup protection. Do not restore the old cleanup worker while new drafts reference media.
- Appeals: validate blocked-account Auth compatibility and abuse protection, no credential logging, capability revocation, owner-only admin review, no implicit unban. Keep attachments disabled until the private storage contract is tested.
- Notifications: confirm ordinary notifications still work, read/delete permissions and session changes, verification event and Realtime. Test broadcasts only with synthetic isolated users; never send a test mass broadcast to production. Confirm dispatch receipt/retry in ADMIN and audit trace.
- Video: do not release based on passing CI alone; verify exact corresponding source, applicable licenses and codec patent obligations, real-device memory, worker behavior and cancellation.
- If a gate fails, stop subsequent releases. Prefer reverting compatible frontend changes and disabling entry points without deleting newly populated tables or media. Any database rollback needs a reviewed recovery plan that preserves new user data. Never drop live tables as a routine rollback.
- Run Supabase security/performance advisors again after each authorized migration. Private deny-by-default RLS tables need no broad policies merely to silence informational lints. Unused index statistics alone do not justify deletion.

## 4. Evidence

Record tested commit SHAs, CI run URLs, migration history identifiers, preflight/postflight results, REST/browser smoke outcomes and private backup/recovery reference. Do not record user data, passwords or storage object paths in the public repository. A missing result means not verified.


## 5. Local recovery evidence comparison

Use the official CLI database dump and restore procedures linked above, including separate migration-history exports and the managed Auth/Storage customizations. Keep connection strings and private dumps outside chat and Git. Restore only to a verified isolated target without production integrations. Do not use this utility to create backups.

On a private, access-controlled disk, prepare two distinct directories (source backup and isolated restore). In each, save the JSON result of release-recovery-inventory.sql as inventory.json and export actual Storage objects under storage/<bucket>/<object path>. Include empty directories for empty buckets, preserve names exactly, and export the restored objects independently from the restored target (never copy the source evidence into the restore folder). Use a compatible filesystem or manually validate keys that cannot be represented exactly. Collect both inventories and media during a consistent recovery point.

Run from the repository root with Node.js 22 or later:

    node _development/tools/verify-release-recovery.mjs "<private-source-directory>" "<private-restored-directory>"

The utility compares all required inventory fields and streams SHA-256 over every exported object; it rejects incomplete evidence, mismatched object counts, identical/nested directories, symbolic links and hard-linked inventory/media files. Only aggregate differences are printed, with a nonzero exit on failure. A different PostgreSQL version requires manual drift review rather than silently ignoring mismatches. Keep the evidence private. A passing result does not verify the database dump, role passwords, Auth/RLS behavior, application recovery, or completeness of the managed configuration. Independently verify all gates in section 1 before production release.

Synthetic tests: node --test _development/tests/smoke/verify-release-recovery.mjs

## 6. Link preview activation

Run `_development/supabase/link-preview-release-preflight.sql` before the authorized migration and require all 31 checks to be true. After migration use `link-preview-release-postflight.sql` and require all 20 checks to be true. The current production read-only check confirmed the expected schema and scheduler fingerprint, with no preview columns. Community posts have no general authenticated UPDATE grant: preserve that boundary. After the migration require every postflight boolean to be true; then verify the actual REST projection, owner visibility and scheduler with isolated accounts. The check is structural evidence, not proof of RLS behavior or backup recovery.

Keep `VATRA_LINK_PREVIEW_STORAGE_ENABLED` and `VATRA_LINK_PREVIEW_ENABLED` disabled until their dependencies are verified. Enable storage first after schema and REST verification, then the metadata resolver only after isolated hosted-runtime pinning, authentication, Redis limits and approved host validation. Images require a separate approval and configuration. Turning flags off must not drop columns or remove user data. Existing text and safe URL-only cards remain the fallback. See link-preview-resolver.md for transport and publisher requirements.

## 7. Frontend release switches

The integration candidate now defines all four release switches in the existing lazy feature loader, with false defaults. No new config fetch or global override is needed. Set articleStorage true only after article schema, REST and RLS tests, then articleWrite true to expose creation, draft workspace and post conversion. Keep articleStorage true after articles exist if disabling writes; turning it off would suppress article projections. Set previewStorage true only after link preview schema checks and then previewMetadata true after the hosted resolver tests. Metadata requires storage, and article write requires article storage. The switches are UI/read-projection controls, not an authorization mechanism; server RLS and function access checks remain mandatory. Never turn off storage projection after publishing articles or previews without assessing existing content and visibility. Keep approved image processing separately controlled by the server. Refresh asset revisions on every affected HTML page when changing the loader. All switches remain false in this candidate.

## Refreshed integration candidate (test only)

Updated independent article, video, appeal and link-preview changes without enabling the four release flags. Latest preview catalog checks: `link-preview-release-preflight.sql` and `link-preview-release-postflight.sql` (run separately in their intended phases). Preserve the existing combined database scenario and feature-specific isolated tests. This branch is not a release unit and is never merged into main. No live migration or broadcast.

The combined disposable SQL scenario also installs link previews alongside articles, appeals and official notifications. It uses the existing article feed RLS and the exact preview scheduler fixture, applies the preview preflight/postflight, and tests private preview isolation, blocked-user scheduling denial, scheduled metadata transfer, stale-preview removal and community write restrictions. This is test-only synthetic evidence, not a production run or a complete reproduction of production community RLS.

The recovery verifier requires the exact schema-qualified RPC signatures, not only matching function names. It rejects hard links even when their byte hashes match. This catches shared local files but cannot prove that two independent exports came from the intended remote projects. Keep the collection and restore records private.
