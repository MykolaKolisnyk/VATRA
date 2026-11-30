# Restricted account appeals — staged release

Scope: only a currently blocked account. General VATRA technical support is a different future feature. The form has no owner information section, no email field, no redundant category selector, and no email-code request.

The draft login branch now loads the dedicated appeal module and invokes the staged vatra-restriction-access Edge Function. Do not merge or deploy before the staged SQL, password-proof security checks and browser regression have passed. It consumes a scoped API with read/submit operations, never a regular social session. Do not accept an account ID from a browser. The existing `user_banned` response is not a proof of correct password. Do not unban an account temporarily or create a regular session to obtain details.

Backend stage: `vatra-restriction-appeals-staged.sql` stores one appeal per moderation decision, private/RLS-enabled, no direct anonymous or authenticated table access. Owner RPC is service-role only and must receive a server-verified identity. The admin review/list RPCs independently check the existing unlocked owner session. Reviewing a ticket does not silently unblock an account; use the existing administrative restriction actions separately.

Before release: verify the staged password proof against the deployed Auth behavior, gateway log redaction and abuse controls, concurrency and token expiration, safe private attachment validation/authorization and deletion, admin UI integration, all eight UI translations, isolated database and browser tests. Enable the file picker only when private upload support exists. Test wrong password, other-user access, expired/revoked proof, parallel submissions and moderator revocation. Do not deploy this staging SQL yet.

One appeal per restriction is the proposed initial policy, to prevent duplicate spam. A ticket is not a guarantee of account restoration.

The staged proof uses only supported bcrypt 2a hashes; it fails closed for verified MFA factors, SSO, anonymous users, unsupported credential formats and passwords longer than 72 UTF-8 bytes. Those accounts need a separately reviewed authentication path. No Auth ban/session is changed. The 10-minute bearer capability is held only in browser memory, never local storage. Deployment order: tested appeal SQL, proof SQL, Edge Function, then compatible frontend and admin. Old OTP endpoint is retained for old cached clients until retirement is safe. Attachments are intentionally disabled until private storage is implemented.
