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

## Staged endpoint

The endpoint now exists in source but is disabled unless LINK_PREVIEW_ENABLED and LINK_PREVIEW_PINNED_TRANSPORT_VERIFIED are explicitly true. LINK_PREVIEW_ALLOWED_HOSTS is an exact hostname allowlist; default empty. Reuse REDIS_URL only when REDIS_ENABLED is true. The gateway rejects unverified users, blocked or deleted accounts, oversized JSON, non-VATRA origins and unapproved domains. It reserves a shared fixed-window budget (8 requests/account/minute, 60 globally/minute) before any metadata lookup. SHA-256 cache keys, positive/negative TTLs and a distributed lock reduce duplicate work. Redis failure means no external fetch. The adapter needs real hosted-runtime, Redis and Auth tests; all current gateway tests are synthetic. Do not set enable flags or deploy yet. Published cards still use URL-only fallback until persistence and coordinated client integration are complete.

## Staged persistence and editing

The candidate adds a nullable bounded JSONB field to existing personal, community and scheduled posts. Existing RLS is preserved; stored metadata is untrusted plain text, the visible source domain and destination are independently revalidated by the browser. The original typed URL (including casing, omitted trailing slash and tracking parameters) is retained; only the network request URL is normalized. Dismissal is an explicit small record. Removing the URL clears stale metadata; editing an unrelated part of the text does not need to discard a still-valid URL card. The scheduler patch is guarded by the reviewed live function fingerprint and copies the preview together with the scheduled publication. CI recreates the reviewed scheduler definition in a separate disposable PostgreSQL database and checks bounds, legacy posts, ownership, edits, dismissal and scheduled publication, including the blocked-author gate. Client metadata requests and storage remain disabled until release. An authenticated writer can supply bounded metadata; it is not a cryptographically verified publisher statement. Images and production activation remain out of scope for this package.

## Private image pipeline (not enabled)

The independent Node-compatible thumbnail candidate extracts og:image:secure_url, og:image or twitter:image from the bounded HTML head. Both the page and image host must be explicitly approved, the latter by a separate exact hostname allowlist. HTTPS, pinned public IPv4, TLS hostname verification, no redirects, no query strings or cookies, a 3-second retrieval deadline and a 1 MiB source limit apply. The current codec supports non-interlaced 8-bit RGB/RGBA PNG only, with CRC verification, at most 2 million pixels, bounded inflate output, and rejection of animation, unsupported critical chunks and trailing bytes. It reconstructs pixels, composites alpha on white, discards original metadata, and encodes an RGB PNG at most 192 by 108 pixels and 8 KiB. JPEG, WebP and other PNG formats fall back to text. This is not a public endpoint or a production delivery mechanism. The code is not called by the metadata gateway, does not persist images, and cannot be used to hotlink external content. Before enabling, review publisher rights, runtime CPU/memory and parser safety, add a vetted isolated JPEG/WebP codec, enforce image-specific request budget, persist thumbnails through a bounded VATRA-controlled delivery contract inheriting post visibility, and verify cache isolation and deletion. Run node --test _development/tests/smoke/link-preview-image-smoke.mjs. No new dependencies or paid services added.

## Staged image delivery integration

This package extends the earlier PNG-only prototype. On the server, a separate explicit image hostname allowlist and LINK_PREVIEW_IMAGES_ENABLED opt-in are required, in addition to existing metadata activation gates. The PNG pipeline returns re-encoded thumbnails. JPEG and static WebP inputs are restricted to 128 KiB and bounded header dimensions; compressed source bytes are delivered only to the authenticated composing client for native browser decoding. Source bytes may include original publisher metadata, so this path is only appropriate for explicitly approved public publisher images. They are cached for at most 60 seconds in the existing Redis budget, never persisted in posts or local drafts. The composer decodes using createImageBitmap and canvas, discards original bytes, and stores only bounded PNG base64 (8 KiB decoded, 192x108 maximum). Published cards accept only bounded PNG, never a publisher URL or executable markup; the image inherits post visibility and requires no extra Storage request. Invalid, oversized or unsupported sources fall back to text. Animated WebP, unsupported JPEG modes, and PNG variants not accepted by the decoder remain text-only. Server image retrieval shares the existing request budget and total resolver deadline. Confirm managed-runtime transport, real browser/SQL tests, publisher permission, memory/traffic measurements, and backup recovery before activation. No production settings were changed.

## Optional image timeout

A completed text preview is returned when optional image processing runs out of the resolver's internal deadline. A cancelled caller still receives no result. Image-enabled text-only cache entries expire after 60 seconds, rather than suppressing a later successful image for ten minutes. Tests use injected DNS and transport, not live publisher requests.

## Release catalog preflight and community privilege parity

Run `_development/supabase/link-preview-release-preflight.sql` before the staged migration; all checks must pass. The 2026-12-02 read-only catalog review found that community posts use the member-ID author column and authenticated accounts have SELECT/INSERT but no direct UPDATE privilege. The fixture now models that restriction and verifies owner-scoped insert and denied direct update. It does not grant new production permissions or implement community post editing. Personal/scheduled post update paths remain separate. The fixture is a simplified authorization model, not proof of the complete production policy behavior. A real backup, isolated REST/RLS tests and a fresh catalog preflight remain required.

Saved composer selections are retained during deferred feature loading only while the original text is unchanged. Once the preview module is available it validates the selection again; reset, disposal and changed text invalidate pending state. Explanations remain in development documentation, not browser runtime JS, per the existing CSS cascade audit.

## Postflight and recovery order

Before applying the staged SQL, capture the current scheduler function definition and ACL in the private recovery record; verify a restorable database backup and all preflight checks. After applying, run `_development/supabase/link-preview-release-postflight.sql` before enabling the browser storage or remote metadata flags. It checks the three nullable JSONB columns, validated constraints, body-update triggers, RLS and client privileges, invoker-only cleanup helper and the exact additive scheduler patch (reversing only the two reviewed substitutions must reproduce the previous definition hash). The disposable database test runs it before and after migration, then deliberately introduces and rolls back a community column grant and disabled trigger.

Activation must be separate from schema installation: verify authenticated REST reads and writes, scheduled publication, blocked-account denial and actual hosted pinned TLS/Auth/Redis behavior using isolated accounts and approved publisher hosts. Keep remote and image flags off until those gates pass. In a frontend incident, first disable remote and storage flags, restore the previous compatible client if needed, and retain the additive columns and patched scheduler so queued previews and existing metadata are not lost. Do not drop columns or restore the old scheduler while any queued or published preview depends on them. Any destructive rollback requires a separately reviewed export, restore rehearsal and coordinated scheduler pause. No production migration or configuration change is authorized by this document.

### Reposted originals

The shared-post renderer now selects the preview field only under the existing storage flag. It passes the original post body and stored selection to the shared lazy card renderer after authorized reads, preserving dismissals and the metadata-free fallback. It does not resolve publisher metadata for readers. Detached cards stop after awaited profile/community reads. No additional database relation or service is required.
