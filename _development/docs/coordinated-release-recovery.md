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
