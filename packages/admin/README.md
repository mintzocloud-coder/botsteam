# Privileged administration service

`adminMigration` is idempotent PostgreSQL SQL. Provision grants out of band: no HTTP self-enrollment exists. `createAdminHandler` accepts Fetch Requests under `/api/v1/admin`. Use a dedicated admin identity resolver; customer sessions must never be adapted to admin principals. Every request also reads a current active `botsteam_admin.grants` row. Grant permissions are `section:read`, `section:write`, plus `customers:support`, `registries:review`, `operations:review`, and `section:review` for re-enablement.

Supply a dedicated connection per request or `db.transaction(async client => ...)` backed by a checked-out connection. Do not use a bare shared connection concurrently. The resolver takes a Request and returns `{userId,audience:'botsteam-super-admin'}`. Root identity configuration must independently authenticate this audience.

Registries support immutable release lifecycle draft → review → validated → published → revoked. POST a collection creates a draft with explicit release `version`; update a draft with PUT and `expectedVersion`. Review, validate, publish and revoke are POST actions with optimistic revision checks. Validation and publication require another actor, review permission and `verifyEvidence` returning exactly true for persisted independent proof records bound to the release. The default verifier denies. Raw credential fields are rejected; use vault reference fields such as `credentialVaultRef`. Published release data cannot be edited.

Customers, subscriptions, staff and operations store auditable lifecycle records; subscription reads come from the injected authoritative `subscriptionLookup`. Payment writes are not implemented or simulated. Account lifecycle records require consumers to enforce their status. Customer diagnostics require an expiring support grant specific to both admin user and customer; grant TTL is at most one hour. Diagnostics are redacted and impersonation is unavailable.

Operational contain/cancel/resume calls must be backed by `runtimeControl`; its default denies with 503. Resume needs independent review and evidence. Incident recovery requires evidence. All successful mutations append redacted audit events in their transaction. Audit HTTP writes are forbidden and SQL triggers deny update, delete and truncate. Production enablement is denied in this non-production implementation. Database superuser, external proof verification, production identity provisioning and runtime enforcement remain integration responsibilities.

Targeted tests use embedded PostgreSQL (PGlite), including independent release review, optimistic conflicts, customer-audience denial, support-grant scoping, revocation and immutable audit.

## Isolated admin login and durable controls

`createAdminIdentity({database,baseURL,secret,trustedOrigins})` creates official Better Auth at `/api/admin-auth`, cookie prefix `botsteam-super-admin`, with public signup disabled. Give it a separate identity database/schema and secret. Forward its `auth.handler(Request)` only at `/api/admin-auth/*`. POST `sign-in/email` with email/password; POST `sign-out` to end session. `createAdminPrincipalResolver({auth,db})` returns fresh admin grants; GET `/api/v1/admin/session` returns only user ID, audience and allowed actions.

`bootstrapAdminIdentity` is startup-only and has no HTTP route. It runs only with `BOTSTEAM_ADMIN_BOOTSTRAP=operator-authorized`, `BOTSTEAM_ADMIN_EMAIL`, and `BOTSTEAM_ADMIN_PASSWORD` (at least 16 characters). It provisions through the official server API, or authenticates the existing bootstrap account, and inserts the grant without overwriting a revoked existing grant. Remove bootstrap environment settings after provisioning. It returns no password or session token.

`createEvidenceRegistry({db,authenticateVerifier})` supplies server-only `record` and `verify`. The verifier credential authenticator must identify an authorized CI/proof runner. Persisted immutable evidence binds kind, release ID, canonical release digest, proof digest, verifier and expiry. HTTP users submit evidence IDs only; posted passed/digest fields confer no authority. Set handler `verifyEvidence: evidenceRegistry.verify`.

Set handler `runtimeControl:createRuntimeControls()`. It persists global, tenant or job containment in the same transaction as the action audit. Before every gateway/tool/staff dispatch, call `assertRuntimeAllowed(db,{organizationId,jobId})` and fail closed on any error. Reads are current; no cached kill-switch authority. Resume requires a different admin, review permission and independently verified evidence. No production enabling is available.

Development runtime composition lives in `services/api/admin-runtime.mjs`. Call
`createDevelopmentAdminRuntime({dataDir, baseURL, secret, customerDataDir,
customerSecret, trustedWebOrigins, env})` with independent admin storage and secret.
The optional customer values enforce equality guards; the composition must supply
those values when mounting alongside customer authentication. This fixture only
accepts loopback URLs and never claims production deployment readiness.

Mount with `if (await admin.nodeHandler(req, res)) return;` before customer routes.
The handler consumes `/api/admin-auth` and `/api/admin-auth/*` using official
BetterAuth, and `/api/v1/admin` and `/api/v1/admin/*` using the domain handler.
It returns `false` for other routes. The Fetch equivalent is `admin.handle(request)`
(returning `null` when unmatched). Domain writes require an explicit trusted Origin.
Public signup is disabled. The only provisioning path is process startup with
`BOTSTEAM_ADMIN_BOOTSTRAP=operator-authorized`, `BOTSTEAM_ADMIN_EMAIL`, and a
`BOTSTEAM_ADMIN_PASSWORD` of at least 16 characters. Never expose these values in UI.

The returned `evidence` registry is server-only, with a default-deny verifier;
provide `authenticateVerifier` for trusted evidence recording. Release transitions
use its persistent verifier. Operations use transactional kill switches; dispatch
must call the returned `assertRuntimeAllowed({organizationId,jobId})` each time.
`diagnosticsLookup` and `subscriptionLookup` are optional read adapters. `db` is the
isolated admin connection; `close()` releases it.

Typed incidents: create `/api/v1/admin/incidents` with `{id?,title,summary,severity,scope,communications?}`; severity is `critical|high|medium|low`, scope is `global|tenant:<id>|job:<id>`. Communications contain only `{audience,subject,body}` and persist as drafts with delivery disabled. Lifecycle is `open --ack--> acknowledged --contain--> contained --recover--> recovered --resume--> resumed --close--> closed`. Every action requires `{expectedVersion,reason}`. Containment invokes the current transactional runtime adapter for the incident's immutable scope; failed or inconsistent confirmation rolls back runtime changes. Recovery leaves runtime containment in force. Explicit resume invokes the adapter separately.

Recovery and resume require current `incidents:review` grants, independent reviewers, and server-verified `evidence:[{id}]`. Resume requires a different actor from recovery. Trusted SQL proof kinds are `incident-recover` and `incident-resume`; their `release` is the exact current `{version,state,body}` and includes all nested prior evidence. The verifier must differ from reviewer, author and prior operational actors. Pass the handler transaction `client` to verification to preserve one transaction. Close requires `postmortem:{rootCause,impact,correctiveActions:string[]}`. No incident action enables production or sends communications.

Incident containment additionally requires `operations:write`; explicit resume requires `operations:review`. Incident permissions alone never confer runtime control authority. Close checks the current incident scope and global containment under transaction locks and refuses while either remains contained, including containment introduced after this incident resumed. A postmortem records this incident's findings; closing it does not declare global recovery or change runtime controls.
