# External link metadata — staged resolver

Refs #462 and #505. Existing VATRA URL-only cards remain the no-request fallback.
The resolver is a private, Node-compatible candidate for an isolated service; it is
not an enabled public Edge Function. It accepts the cleaned HTTPS request URL
from the preview controller, independently rejects ambiguous/private URLs,
resolves IPv4, rejects any non-public result, and connects to the selected
numeric address while retaining the original hostname for TLS/SNI and Host.
No automatic redirects, credentials, cookies, compression, external image URLs,
or raw HTML are returned. The response is limited to 256 KiB and the operation
to 6.5 seconds by default. Metadata is limited to plain title (200) and
description (320) code points. Failures return null.

Before enabling a server endpoint:
- Prove on the actual hosted runtime that numeric-address connection, original
  TLS identity verification, and cancellation behave as intended. A Node test
  of request options is not proof of the managed Deno transport.
- Require verified authenticated active accounts, durable per-account/global
  request limits, bounded public metadata cache and in-flight deduplication.
  Fail closed if budget/cache infrastructure is unavailable. Never log raw URLs.
- Check publisher terms, content rights and robots policy; keep unsupported sites
  as URL-only fallback. Do not copy publisher images without a reviewed delivery
  and rights policy. No hotlinking or visitor requests to third-party images.
- Wire the existing composer controller to this authenticated endpoint only
  after it is ready; preserve dismissal, original destination and normal post
  submission. Persist bounded previews with post visibility, drafts and
  scheduled posts using a reviewed schema and recovery plan.
- Re-run isolated tests and verify live behavior using synthetic accounts
  before production activation. No paid service or unrestricted external proxy.

Run synthetic checks with Node 22+:
    node --test _development/tests/smoke/link-preview-resolver-smoke.mjs
