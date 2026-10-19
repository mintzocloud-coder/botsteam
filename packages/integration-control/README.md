# Integration control plane

`createIntegrationHandler({db, resolvePrincipal, registry, bindVerifiedSlot, allowedReturnOrigins})` returns a Fetch Request/Response handler. `db` is a PostgreSQL Pool or dedicated Client; execute `integrationMigration` with the migration owner. Tables enforce tenant RLS; use a non-superuser runtime DB role. The resolver supplies the shared snake_case principal and current product rights. The root server owns same-origin CSRF protection before routing cookie-authenticated mutations.

The trusted registry is an admin publication snapshot: `{id,published,regions,adapter,tools:[{id,version,scope,published}]}`. Customer HTTP input cannot register endpoints. Adapters own authorization URLs, code exchange, secret vault persistence, identity observation and read-only tests. Callbacks require authenticated organization owner/admin, one-time state and ten-minute expiry. A browser-facing unauthenticated OAuth callback must be implemented by the root server as a separately bound session handoff, never by bypassing this check. Live connection finalization requires injected `bindVerifiedSlot`, executed inside the transaction, for billing's shared verified-identity slot constraints.

Routes under `/api/v1`: GET `integrations`, `connections`, `clients`, `tools`, `activity`; POST `connections` with integration_id/region; POST `connections/:id/reconnect`, `callback` with state/code, `observe`, `revoke`; POST `clients` with name/scopes/account_ids/tool_versions/expires_at (max 30 days); POST `clients/:id/revoke`; POST `connection-tests` with connection_id. Token appears once in client creation and only its SHA-256 hash is stored. `resolveIntegrationClient` checks current expiry, revoke state and every account before returning gateway authority. Publication changes must also be checked by the gateway at execution.

Revocation immediately removes local grants. It deliberately does not claim provider-side consent revocation, which requires a separately authorized account change. No marketplace write methods exist here. Fixture connections have state `fixture-connected`, never `connected`, with fixture evidence at every proof. No live OAuth adapter is currently published or proven.

Primary contract inspected 2026-10-18: https://developer-docs.amazon.com/sp-api/reference/getmarketplaceparticipations confirms GET `/sellers/v1/marketplaceParticipations`. Amazon regional fixed-origin read client is implemented; credentials are server callbacks. Official Flipkart listing docs could not be retrieved by the available browser tool: https://seller.flipkart.com/api-docs/listing-api-docs/ListingApi.html . Its candidate read client remains disabled unless explicitly supplied verified contract evidence, and must not be advertised as verified integration. DEP gates remain open.

## Official customer OAuth composition (Phase A)

Import `createIntegrationOAuth`, `createOAuthGrantStore`, `provisionPublicOAuthClient`,
`createMcpOAuthVerifier`, `createOAuthTokenActivityCheck`, and `oauthGrantMigration`
from `@botsteam/integration-control/oauth`.

`createIntegrationOAuth` replaces the customer Better Auth composition, using the
same customer database, secret, baseURL, trusted origins, UUID IDs and
`botsteam-customer` cookie prefix. Do not mount a second competing customer auth
instance. Configure HTTPS issuer such as `https://app.example.com/api/auth` and
one exact HTTPS MCP resource such as `https://mcp.example.com/mcp`. It exposes
only authorization-code grants; no DCR, refresh or client-credentials grants.
Public clients have exact registered redirect URIs, `none` endpoint auth and S256
PKCE (enforced by the official provider). Consent is never skipped.

Mount `handler` at `/api/auth/*` (matching baseURL). Mount
`authorizationServerMetadata` at
`/.well-known/oauth-authorization-server/api/auth` for that pathful issuer, and
`protectedResourceMetadata` on the MCP host at
`/.well-known/oauth-protected-resource/mcp`. Login and consent pages remain
application responsibilities: use official provider signed-query/consent APIs;
never replace them with an unsigned `redirect_uri` or custom authorization code.
Provider paths under the auth mount include `/oauth2/authorize`, `/oauth2/token`,
`/oauth2/revoke`, `/oauth2/introspect` and `/jwks`. HTTP client registration and
management paths are blocked; use the server-only provisioning helper after
current owner/admin authorization. It creates a public client, persists a grant,
then binds its immutable client ID and grant ID in server-controlled metadata.
Partial provisioning fails closed and should be cleaned up by the operator.

Apply `001_integrations.sql`, then `002_oauth_grants.sql` as migration owner.
Apply `003_official_oauth_identity.sql` for the pinned official JWT/provider
models in the existing `identity` schema. `oauth-schema.mjs` provides matching
Drizzle tables; merge these with the existing identity schema when constructing
the Drizzle adapter. Both files are reproducibly generated by
`node packages/integration-control/generate-oauth-schema.mjs` from the actual
official 1.7.10 plugin schema, including references and compound indexes. Review
and version an additive migration when upgrading the provider; this initial
CREATE-only migration does not alter older plugin tables. Never point the composition at an in-memory adapter in
production. No root lockfile is changed by this package.

`authorizeGrant` is mandatory and must read current active membership,
`hosted-mcp` entitlement, connected account ownership, published tool versions and
scope permissions every time; accept only literal `true`. Grant resolution
additionally requires each account to have production `connected` state (fixture
connections cannot authorize real OAuth tokens). Local grant revocation and
connection disconnection take effect on the next MCP request and token issuance.

For MCP, pin trusted issuer/JWKS, exact resource and trusted endpoint organization.
Supply `tokenActive=createOAuthTokenActivityCheck(...)` to
`createMcpOAuthVerifier`. The official resource client forces online introspection
so OAuth token revocation and customer-session invalidation are checked as well
as local tenant grant revocation. Provision a confidential resource-server client
linked to the resource, with no client-credentials authority; its introspection
credentials stay on the server. Missing credentials are an explicit deployment
blocker. DPoP-bound tokens are rejected by this bearer-only gateway.

Verification here is local PostgreSQL-compatible fixtures and signed-token tests,
plus official package import/composition. Amazon/Flipkart credentials, production
OAuth database migration, real browser interoperability, resource-server
introspection credentials and live MCP client interoperability remain **blocked /
unverified** until deployed with real configuration. No live evidence is claimed.

`createFixtureOAuthIdentity` in `fixture-oauth.mjs` accepts an existing PGlite
`client` or a `dataDir`, applies the customer + provider tables, merges both
Drizzle schemas and returns the complete composition plus `client`/`close`.
Its targeted diagnostic signs up a real fixture customer, signs in, provisions
a real official public client, persists metadata and reads official discovery.
Provisioning requires customer-session `headers` and an
`authorizeClientManagement(context)` callback checking current owner/admin
membership; it defaults to deny and is shared with resource administration.
No anonymous provisioning bypass is added.

Explicit nonproduction `allowLoopbackDevelopment: true` permits HTTP only on
localhost, 127.0.0.1 and ::1 for the issuer/resource. Cookies then omit Secure.
It cannot permit remote HTTP hosts. A real loopback Node HTTP server diagnostic
verifies official signup cookie transport and discovery. The PostgreSQL diagnostic
also runs authorize → signed consent → S256 PKCE code exchange, rejects missing
PKCE, and rejects authorization-code replay; these remain fixture evidence.

Apply `004_connection_slots.sql` after the foundation trust migrations and integration
migrations. Wire `createVerifiedSlotBinder({loadEntitlements})` into the callback;
`loadEntitlements(client, organization_id)` must read current billing authority on the
provided transaction connection. Callback fixture evidence never consumes slots.
OAuth `account_ids` continue to name integration connections. Use
`loadCurrentAccountSlots({client, organization_id, account_ids})` inside the current
tenant transaction to resolve their immutable foundation slot bindings. Missing,
revoked, unassigned, fixture, or identity-mismatched mappings return no authority.

`credentials.mjs` exports `createScopedMarketplaceReadClientResolver`, an independent
server-only vault boundary. It accepts current transactional policy/reference
loaders, an injected vault reader, and an SDK factory (for example a wrapper around
`createAmazonReadClient`). Policy must return `published`, `readAllowed`, and
`regions`; the reference loader returns `{binding,reference,refVersion,revoked}`.
The vault reader must return the exact `{binding,reference,refVersion}` plus
`accessToken` and an explicit `expiresAt`. Binding contains organizationId,
connectionId, provider, region, sellerId and marketplaceId, all from server routing.

Each SDK token callback checks the current connected live-read identity and
published provider policy before vault access, then repeats those checks after
vault IO and rejects reference rotation, expiration, reconnect or revocation.
Transactions and SQL checkouts end before vault/SDK IO. Tokens remain only in the
server SDK callback; sanitized errors contain no vault exceptions. This module
does not implement OAuth exchange, vault storage/rotation, or token refresh. Those
adapters and live provider proof remain deployment requirements; tests use fixtures.
