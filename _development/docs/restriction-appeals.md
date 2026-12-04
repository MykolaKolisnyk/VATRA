# Restricted account appeals — staged release

Scope: only a currently blocked account. General VATRA technical support is a different future feature. The form has no owner information section, no email field, no redundant category selector, and no email-code request.

The draft login branch now loads the dedicated appeal module and invokes the staged vatra-restriction-access Edge Function. Do not merge or deploy before the staged SQL, password-proof security checks and browser regression have passed. It consumes a scoped API with read/submit operations, never a regular social session. Do not accept an account ID from a browser. The existing `user_banned` response is not a proof of correct password. Do not unban an account temporarily or create a regular session to obtain details.

Backend stage: `vatra-restriction-appeals-staged.sql` stores one appeal per moderation decision, private/RLS-enabled, no direct anonymous or authenticated table access. Owner RPC is service-role only and must receive a server-verified identity. The admin review/list RPCs independently check the existing unlocked owner session. Reviewing a ticket does not silently unblock an account; use the existing administrative restriction actions separately.

Before release: verify the staged password proof against the deployed Auth behavior, gateway log redaction and abuse controls, concurrency and token invalidation, safe private attachment validation/authorization and deletion, admin UI integration, all eight UI translations, isolated database and browser tests. Enable the file picker only when private upload support exists. Test wrong password, other-user access, revoked or superseded proof, expired restrictions, parallel submissions and moderator revocation. Do not deploy this staging SQL yet.

One appeal per restriction is the proposed initial policy, to prevent duplicate spam. A ticket is not a guarantee of account restoration.

The staged proof uses only supported bcrypt 2a hashes; it fails closed for verified MFA factors, SSO, anonymous users, unsupported credential formats and passwords longer than 72 UTF-8 bytes. Those accounts need a separately reviewed authentication path. No Auth ban/session is changed. The scoped bearer capability is held only in browser memory, never local storage; there is no fixed 10-minute lifetime or automatic UI timeout. Sign out closes the restricted notice, clears local access and requests server revocation. Closing the page is best-effort revocation; an interrupted network request cannot guarantee server revocation. A new successful proof replaces the old token; changes to the password, eligibility or moderation decision invalidate it, as does the end of the restriction. The token never grants a regular VATRA session. Deployment order: tested appeal SQL, proof SQL, Edge Function, then compatible frontend and admin. Old OTP endpoint is retained for old cached clients until retirement is safe. Attachments are intentionally disabled until private storage is implemented.

## Gateway body lifetime

The staged Edge Function rejects oversized advertised Content-Length before reading, retains the actual 16 KiB streamed limit, and cancels incomplete request bodies after five seconds or client abort. The reader lock and timer are released on every read path. The mock regression verifies timeout, cancellation, misleading lengths and split UTF-8 data without contacting production. This is request resource protection, not a substitute for real Auth compatibility, abuse controls, recovery or isolated deployed-gateway verification.

## Confirmed ticket continuity

Within one restricted notice, the browser retains the last confirmed appeal receipt in memory when navigating back to the restriction details. Refresh must not replace an accepted ticket with null, a different identity or statement, or a contradictory terminal response. Failed or contradictory refreshes preserve the last confirmed status and permit retry. Closing the notice clears the retained receipt and draft with the scoped capability. No browser persistence or additional background polling is introduced.


## Absolute deadlines and transport cancellation

The staged gateway checks its five-second body deadline before parsing even if a delayed timer has not fired, combines the caller abort signal with the bounded RPC transport signal, discards a late response and cancels unused response bodies. Client cancellation cannot guarantee rollback of an RPC already accepted by PostgreSQL; uncertain appeal submissions still require reconciliation. Login proof also checks its absolute deadline before dispatch and acceptance of a capability. A late successful proof is never displayed and its token is sent for best-effort revocation. The gateway and UI independently reject database-incompatible Unicode. Mock tests use synthetic credentials and no external requests. All deployment, Auth compatibility and recovery gates remain open.


## Bounded and internally consistent gateway receipts

The staged gateway now streams RPC JSON under a separate 64 KiB advertised and actual response limit, aborts/cancels unused data, rejects malformed UTF-8/JSON, and keeps the existing RPC deadline. A proof requires parseable, ordered restriction dates. Ticket UUIDs, text bounds, valid dates and pending-versus-reviewed response fields must agree with the staged SQL contract. A null receipt is valid for reads, not successful submissions. Synthetic tests include a maximum-size supplementary-plane Unicode statement and response; no live gateway requests were used.

## Distinguish RPC uncertainty from a confirmed denial

A cancelled/expired RPC transport or body read returns 408; malformed or failed upstream RPC returns 503. A valid explicit `ok:false` remains a logical denial. Reviewed receipts must not predate creation. The isolated gateway regression cancels a stalled response body after fetch resolves, verifies reader release, and rejects malformed upstream envelopes. A 408 or 503 still does not establish whether a submitted appeal committed; reconciliation remains necessary.

## Exact receipt chronology and private UI teardown

Gateway and appeal UI require ISO timestamp receipts with timezone and up to six fractional digits. Compare the full microsecond timestamps without rounding through a JS Date. The frontend retains the confirmed creation timestamp and the immutable terminal review timestamp, rejecting contradictory receipts even within the same millisecond. On replacement or closure, clear detached statement and response text nodes as well as the form. No appeal data is persisted locally.

## Restriction notice and stale view isolation

The login notice independently checks ISO proof chronology at microsecond precision and rejects invalid Unicode. On close it clears private reason, description and date nodes. An appeal mount owns a generation-scoped request and back callback, so a detached view cannot read or submit using the capability of a newer view or overwrite recovered draft state.

The appeal view displays locally formatted submission and review timestamps in all eight supported locales. Detached timestamp text and machine-readable dates are cleared along with other private receipt fields.

The draft form reports trimmed Unicode code points against the 3000-character limit, exposes invalid state to assistive technology, and clears detached counters and evidence filenames on teardown.

Ticket chronology validates real calendar dates and clock/offset ranges before comparing exact microseconds, rejecting normalization of impossible dates.

In the optional evidence-enabled form, an eight-locale clear-selection action resets the native picker and all in-memory selected files, returns focus to the picker, and is unavailable during submission. This does not enable evidence in the restricted gateway or modify storage policy.
