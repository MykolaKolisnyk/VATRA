# Redundant object removal gates — 2026-12-01

User direction: remove genuinely unnecessary database objects, not merely rename them.

## Current read-only audit
- No pairs of valid ready indexes with matching table, access method, uniqueness/null treatment, keys, opclasses, collations, options, expression and predicate were found in the audited application schemas.
- 21 base tables have estimated live tuple counts of zero; all have recorded scans. The media cleanup queue, poll tables, member blocks, stories and saves also have recorded write/delete activity. Statistics can be reset or approximate; absence of rows or scans is not a proof of disuse.
- 13 documented compatibility views and 17 legacy public RPC aliases remain. These are deliberate transitional objects, not extra copies of underlying data.
- 60 base-table columns match the broader legacy-name rule in the audited schemas; original 63-column scope also included canonical view columns. Transitional view columns must not be counted as new migration targets.
- Presence trigger function has one actual trigger dependent; report-photo helper has a storage policy dependent. Neither is redundant. The platform RLS event-trigger function must not be removed.
- Managed Data API schema exposure has not been verified; admin_private and session_api have authenticated USAGE.

## Removal requirements
1. Confirm feature retirement or redundancy from live dependency metadata, stored routine bodies, policies, triggers, jobs, deployed Edge code, and all supported clients.
2. Verify current deployment and authenticated REST/browser behavior; indexed repository search alone is insufficient.
3. Record exact object identity, grants, dependencies, and guarded rollback. Prefer RESTRICT to CASCADE. Preserve user data, integrity rules, and security controls.
4. Remove transitional endpoints only after all deployed clients stop using them. No BETA changes or release deployment in this branch.
5. No live DROP was justified by this audit.
