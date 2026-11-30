# Restricted account appeals — staged release

Scope: only a currently blocked account. General VATRA technical support is a different future feature. The form has no owner information section, no email field, no redundant category selector, and no email-code request.

The UI is deliberately not loaded by production login until the server proof gateway is ready. It consumes a scoped API with read/submit operations, never a regular social session. Do not accept an account ID from a browser. The existing `user_banned` response is not a proof of correct password. Do not unban an account temporarily or create a regular session to obtain details.

Backend stage: `vatra-restriction-appeals-staged.sql` stores one appeal per moderation decision, private/RLS-enabled, no direct anonymous or authenticated table access. Owner RPC is service-role only and must receive a server-verified identity. The admin review/list RPCs independently check the existing unlocked owner session. Reviewing a ticket does not silently unblock an account; use the existing administrative restriction actions separately.

Before release: implement and verify password proof compatible with the deployed Auth service, bounded abuse protection, short-lived restricted capability, no sensitive credentials in logs, proof binding to restriction version, owner-only details, safe private attachment validation/authorization and deletion, admin UI in VATRA-ADMIN, all eight UI translations, isolated database tests, browser accessibility and responsive tests. Enable the file picker only when private upload support exists. Test wrong password, other-user access, expired/revoked proof, parallel submissions and moderator revocation. Do not deploy this staging SQL yet.

One appeal per restriction is the proposed initial policy, to prevent duplicate spam. A ticket is not a guarantee of account restoration.
