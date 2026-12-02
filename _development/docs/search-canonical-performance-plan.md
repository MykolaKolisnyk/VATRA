# Canonical search optimization — 2026-12-02

## Status

Staging candidate only; do not execute on production. The live canonical function definition was inspected read-only. It currently casts public_profiles.member_id to text for exact ID comparison, although the bigint primary key is already present. The historical search-site.sql file uses legacy names; keep it for legacy fixtures.

## Candidate

search-site-canonical-candidate.sql preserves the seven existing result categories, wildcard escaping, category limits, existing marketplace predicates, SECURITY INVOKER, empty search_path and authenticated-only execution. Exact numeric and text matching are disjoint branches. The bigint cast is guarded against overflow. No new index is proposed.

The optional restricted_people array calls the existing public search_restricted-members wrapper under the caller's identity. IDs are serialized as decimal strings to preserve bigint precision. The frontend uses the array when present and otherwise calls the existing wrapper as before. For a new uncached phrase at p_limit=20, this permits one HTTP RPC instead of two; the database still performs the restricted lookup. Do not claim 50% less database CPU. Existing clients that do not consume the array would continue their second request, so deploy the compatible frontend first and review older clients before enabling the SQL candidate.

The client caps distinct active searches at three per Supabase client; duplicate phrases share one operation. A 12-second combined client deadline covers both legacy requests. After a timeout, new uncached searches are paused for 15 seconds. No automatic retry is scheduled. Cancellation is cooperative: underlying server work may outlive a browser abort.

## Required release checks

1. Capture the exact live function definition, ownership and ACL before any release; verify backup and isolated recovery first.
2. Use an isolated canonical-schema database with owner/non-owner, blocked, restricted, anonymous and moderator fixtures. Run the old and candidate functions with identical authenticated identities and inputs. Compare all seven existing category arrays, including order, and compare restricted_people against the existing standalone wrapper. Include malformed/overflow IDs, exact ID, wildcard literals, Unicode names, empty results, private profiles, blocked relations and suspended sellers. Check bigint precision and ordering of restricted results; adjust the candidate if any difference is found.
3. Run EXPLAIN (ANALYZE, BUFFERS) on staging only with representative data, and confirm index eligibility. No production stress test or production query-plan execution.
4. Confirm frontend and database tests in full CI, then review the rollout and recovery plan. Do not deploy until all gates pass. Measure comparable-window API call counts, execution time and egress after deployment. Do not reset pg_stat_statements.
5. If rolling back, restore the captured original canonical function and ACL; the compatible frontend automatically uses the legacy second RPC.

Targeted synthetic client checks passed for legacy/combined result parity, three active requests, deduplication, timeout, cooldown, recovery and auth cancellation. SQL has only static inspection so far; no execution or measured performance gain.
