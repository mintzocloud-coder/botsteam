# Governed gateway

Node 24 ESM. `node --test services/gateway/*.test.js`.

Official `@modelcontextprotocol/sdk` 1.32.1 (MIT) and zod 4.3.6 (MIT) are exact pins. `mcp-http.js` exercises the SDK's stateless Web Standard Streamable HTTP transport. It injects an authentication adapter; a missing adapter fails startup, missing/failed principal denies before protocol handling. Only explicit approved Origins pass when Origin is present. This is not an authorization server or OAuth conformance claim. Host names default to loopback; deployments must configure their exact allowlist. Declared and streamed request bodies are bounded at 64KiB before strict JSON parsing; duplicate JSON keys are rejected. Buffered JSON responses are bounded at 1MiB. Issuer/audience/PKCE/discovery and named client compatibility remain DEP-03.

Gateway trusts server-owned context, tool registry, approval decision and reconciliation inputs. Never expose those methods as unrestricted customer endpoints. Context must be assembled by authenticated API services, with ACL/product/provider/source/budget policy already evaluated. Tool grants are intersected with tenant, principal, slot, exact tool/schema, channel product and revocation. Finance writes always deny. Ajv 8.20.0 (MIT) validates explicit registry-owned JSON object schemas without type coercion, defaults or stripping. Tool versions cannot be overwritten; revoke and publish a new version.

Protected write approvals import shared BT-APPROVAL-JCS-1 policy canonicalization. Requests supply a complete immutable intent snapshot; tenant/slot/tool/schema/payload/intent/connector/policy bindings are rechecked. Journal records effect-recorded on provider return, never verified-live. Unknown dispatch requires reconciliation before retry; observed/absence results require independent trusted evidence. Snapshot imports turn interrupted dispatch markers into unknown-effect.

Journal/approvals are currently in-memory with explicit snapshot export/import, not transactional PostgreSQL storage or distributed leases. Snapshot persistence must be wired before cross-process execution. These are fixture-tested components; no production verification claim.

`PostgresExecutionJournal` now provides a durable SQL implementation and can be injected into `Gateway` as `durableJournal`. Apply `migrations/001_execution_journal.sql` using a migration role; provision least-privilege schema/table grants separately for the non-owner runtime role. Each operation checks out a dedicated pg.Pool connection, uses a transaction and sets tenant context. Tenant+logical effect uniqueness, row locks, lease token fencing, immutable canonical snapshot/digest and current persisted policy/approval callbacks govern dispatch. Reopened expired dispatches become unknown-effect; retries require trusted independent absence observation and approval/current policy checks again. Adapter receipts remain effect-recorded until trusted independent observation matches.

SQL tests use PGlite 0.5.10 PostgreSQL WASM with a serialized transaction pool shim and a non-owner RLS negative check. They exercise restart/lease uncertainty, concurrent logical key, scope/digest immutability, revoked policy/approval, forged caller observation rejection, and gateway integration. A real multi-connection pg server/load/worker-crash test remains required. Production approval callbacks must atomically reserve/bind persisted approval consumption on the supplied transaction connection; readback callbacks must provide genuine connector evidence. Default callbacks do not exist; construction fails closed without them. The simple in-memory Gateway remains a test component when no durableJournal is supplied.

### Persisted approval composition

`createTrustedGateway` in `trusted-service.js` composes the foundation SQL approval
store with the execution journal on one checked-out transaction. Apply foundation
`001_trust.sql`, gateway `001_execution_journal.sql`, then gateway
`002_approval_binding.sql`. An approval consumption and dispatch marker either
commit together or both roll back; this composition never starts nested transactions.
The approval ID is immutable alongside the exact canonical intent and logical effect.
Proven-absence retries revalidate the original approver, current actor membership,
registry version and current policy, and reuse the existing consumption.

The injected `evaluateCurrentAuthority` is a trusted server adapter, not request data.
It must query current scoped grants, slot assignment, provider consent, source
freshness, spending caps and kill switches using the supplied transaction client.
Its `policyVersion` must match the reviewed intent. The injected `observeEffect`
must use independent provider evidence. Tests exercise real PostgreSQL SQL with
PGlite and fixture policy/readback adapters; they do not establish live marketplace
or production authorization integration evidence.

`createCustomerMcpService` in `customer-mcp.js` composes a fixed HTTPS tenant/slot
resource with the official MCP transport and signed, resource-bound OAuth verifier.
Supply server-owned published read descriptors, registry, SDK read adapters, and a
transactional `loadCurrentAuthority({client,organizationId,userId,slot,grant})`.
The loader must read current membership, billing and provider consent and return
`{membershipActive:true, productRights:['hosted-mcp'], providerAuthorized:true}`
only when each check passes. OAuth grant account IDs are connection IDs; the
service resolves current immutable slot bindings in SQL. It repeats token and
current authority checks immediately before calling each SDK adapter. Read results
retain adapter evidence; this service does not label injected results as live proof.
Writes must use the separate trusted gateway journal/approval composition and are
not published by this read resource.

`marketplace-read.js` supplies the concrete read-only hosted descriptor
`amazon.marketplace-participations.read@1` (`marketplace:read`) and its exported
registry contract. Publish that contract and pass the factory's tools to
`createCustomerMcpService`. Its resolver receives only the current server-owned
organization, connection, provider, region, seller and marketplace identities;
production resolvers can use `createAmazonReadClient` with a vault token callback.
The adapter rechecks the grant, bound live-read connection/assigned slot, current
membership, product rights, provider consent and published version before invoking
that resolver. After credential resolution it rechecks authority and the exact
server binding in a new transaction. Both transactions commit and release their
connection before SDK network IO; no database transaction spans a provider read.
Results include only the bound marketplace and preserve the SDK's
evidence level. Signed-token tests use fixture SDK results and establish no live
provider evidence or marketplace writes.

Operational reads are explicitly selected with server-owned `toolIds` in
`createMarketplaceReadTools`; default selection remains participation only. Every
selected contract must already be published in the registry. Available additional
exports are `amazonInventoryReadContract` (`amazon.inventory-summaries.read@1`,
`inventory:read`, optional boolean `details`) and `amazonListingReadContract`
(`amazon.listing-summary.read@1`, `catalog:read`, required bounded `sku`). No
request field selects a seller, marketplace, endpoint or SDK method. The injected
resolver supplies `inventorySummaries(payload)` and/or `listing(payload)` from the
operational SDK as appropriate; it can combine those methods with participation
`test()`. Current grant scope/version, SQL binding and policy are rechecked for the
specific selected tool before and after resolver IO. SDK result shape and bound
marketplace are checked before response; fixture evidence remains fixture.

Hosted composition now requires `readMetering` with `reserve` and `finish`; no
unmetered production fallback exists. Use `createMcpReadMetering({db,resolvePolicy})`
after applying `005_read_metering.sql`. The trusted policy callback must read current
hosted product/tool rights and supply an explicit version, rolling window and call
limit. Missing policy, revoked membership, unassigned slots and exhausted quotas
deny dispatch. Reservations commit before provider IO and remain counted on failures,
timeouts and restarts. Outcome records contain no tool inputs or provider results.
The fixture accounting objects in HTTP tests are explicitly injected; persistent
quota concurrency and isolation are separately exercised against SQL.
