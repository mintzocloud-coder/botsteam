# Business domain flows (non-production)

`BusinessWorkspace` provides source-backed manual/fixture flows for AC-D10–D15. It imports validated lead records (CSV parsing belongs to the ingestion adapter), flags duplicate/ambiguous identity, creates stage/follow-up drafts, builds provenance-constrained campaigns, triages order-linked support, drafts conflict/version-checked office edits, reconciles currency-separated source finance rows, and computes four industry outcomes.

Every draft has tenant, source revision, audit event, immutable read copies and a content digest. `snapshot()` exports versioned resumable state; constructor `snapshot` restores it with tenant checks. Storage encryption, transactionality and repository persistence must be supplied by the platform repository adapter. Source authorization is supplied by the trusted caller, not inferred from uploaded file contents.

`dispatch()` always returns `held` with no receipt. These domain functions never send communications, mutate calendars/CRM, perform marketplace operations or write finance. A real gateway must enforce authenticated exact-payload approvals, grants, resource read-back and idempotency before any dispatcher can be added. Draft digest is evidence only, not an authenticated approval.

Evidence: Node 24 `node --test packages/business/test/*.test.js` (domain, HTTP and PostgreSQL fixture tests). These are domain tests, not the master browser E2E scenarios or evidence of live provider support. All D10–D15 remain partially implemented: customer UI, PostgreSQL adapters, authenticated platform integration, retention/telemetry, real connector read/write proof and full acceptance evidence remain outstanding.

## PostgreSQL persistence

`BusinessRepository` accepts a `pg.Pool`, pinned `pg.Client`, or PGlite query interface and a **server-owned authenticated session resolver**. HTTP callers must never supply this resolver/context. Reads, updates, exports and restores scope tenant predicates; record/outbox/audit rows have composite tenant foreign keys. Updates use atomic optimistic revision comparisons. Record mutation, held outbox event and authenticated-actor audit event commit together. Export/restore retains source revision evidence; imported actor history is labeled `importEvidence`, while new audit actors always come from the session. No outbox worker or external dispatcher exists.

PGlite runs real PostgreSQL SQL in non-production WASM fixtures; this is not evidence of deployment against a hosted PostgreSQL service. Database-level RLS and protected SQL roles remain platform integration requirements; do not expose the database connection or repository constructor to request input. Snapshot checksums detect accidental/tampered changes but are not signatures or authorization. Manual source `authorized` fields are trusted-domain inputs pending integration with persisted source grants.

## Fetch HTTP adapters

`createBusinessHttpHandler` exposes POST `/business/leads/import`, `/business/leads/plan`, `/business/campaign`, `/business/support`, `/business/office`, `/business/finance`, `/business/industry` and GET `/business/export/:id`. It accepts only server-owned authentication, workspace and persisted-source-grant resolvers. Posted tenant/actor/scopes never confer authority. Both scopes and `ai-staff` product rights are mandatory. Default origin deny list protects cookie-based boundaries; the authentication adapter must additionally validate real credentials and applicable CSRF controls.

Source binding is mandatory: `resolveSource(principal, sourceId, {operation, contentHash})` must return an authorized source with its **stored matching contentHash**; never echo the requested hash in a real grant resolver. The hash is SHA-256 over UTF-8 `JSON.stringify(csvString)` for lead imports and `JSON.stringify({input,...officeCalendar})` for other routes (`officeCalendar` is `{calendar: [...]}` only for office). The HTTP fixtures explicitly simulate grants. This binds imported/proposed content to its persisted source evidence instead of allowing arbitrary claims to borrow a source ID.

Requests enforce actual streaming byte limits, UTF-8/JSON validity, bounded nesting, forbidden prototype keys, and bounded CSV records using `csv-parse`. CRM CSV import prevalidates all rows before mutation. Export uses JSON attachment/no-store/nosniff headers and redacts nested contact fields without `business:pii`. No send/publish/finance-write route exists. The lower-level handler resolves a workspace without saving it; `createBusinessService` below supplies durable composition. These handler tests exercise a fixture workspace, not browser E2E acceptance.

## Durable HTTP service

`createBusinessService({repository, resolvePrincipal, resolveSource})` composes the Fetch routes with PostgreSQL persistence. `repository` can be a server-owned factory from an already authenticated principal or a request-scoped `BusinessRepository`; its authenticated actor and tenant must match the request. Every request reads tenant state and rehydrates a fresh workspace. Successful mutations save a versioned PostgreSQL snapshot with its authenticated audit and held outbox in one transaction. Concurrent writers use revision CAS and return HTTP 409 without overwriting another draft. Storage failure returns 503 rather than acknowledging an unsaved draft. Response/export reads survive creating a fresh service instance. The internal source `internal:business-workspace` labels snapshot storage; each contained draft retains its actual authorized input source/revision.

Snapshots are bounded to 10 MiB by default. This initial durable composition serializes each tenant's workspace into a JSONB record; it is intentionally a correctness foundation, not a claim of production-scale row-level query performance. PostgreSQL JSONB key ordering is handled by canonical sorted-key draft checksums. Fixture coverage includes real loopback `fetch` HTTP transport, PGlite SQL persistence, restart, tenant-denied export, optimistic concurrency, principal mismatch, and failure without partial save. No external send route or worker is enabled.

Typed reads: `GET /business/leads` and `GET /business/leads/:id`; `GET /business/{campaigns,support,office,finance,industry,records}` and the corresponding `/:id` return durable workspace records. Lists return `{items:[...]}`. Reads require `business:read` and `ai-staff`; contact fields require `business:pii`.

CRM mutations: `POST /business/leads` accepts `{sourceId,input:{name,email}}`; `POST /business/leads/:id/update` accepts `{sourceId,input:{expectedRevision,changes}}`; `POST /business/leads/:id/archive` accepts `{sourceId,input:{expectedRevision}}`. Changes may contain `stage` (`new|qualified|proposal|won|lost`), nullable `assignee` and UTC `dueAt`, `archived`, and `followUps` (`{note,assignee,dueAt,status:'pending'|'done'}`). Updates increment lead revisions; stale edits return 409. Server source grants bind the exact route operation and SHA-256 of `JSON.stringify({input})`, and updates require the lead's original source ID/revision. Snapshot CAS persists the complete mutation and audit evidence atomically. These local CRM changes never dispatch outreach or write to financial systems.

Draft revision edits: `POST /business/{support,campaigns,office}/:id/update` accepts `{sourceId,input:{expectedRevision,changes}}`. The same routes can be addressed under `/business/records/{kind}/:id/update`, with typed lists/details at `GET /business/records/{kind}[/id]`. Support edits allow `response`, `lifecycle` (`draft|escalated|resolved`), `assignee`, and nullable UTC `dueAt`. Campaign edits allow `content`, `subject`, and `status` (`draft|review|archived`). Office edits allow `title`, `body`, `subject`, `status`, UTC `start`/`end`, and `timezone`; event intervals must remain valid. Financial records cannot be edited. Identity, source evidence, and verified facts remain fixed; the exact record revision increments, digest is recomputed, and an audit event is persisted. Source hashing uses the exact requested route and `{input}` as above. `POST /business/office` also accepts message drafts (`kind:'message'`, `subject`, `body`, `timezone`, and verified `participants`); these have no delivery action.

When source grants have immutable hashes, configure server-owned `resolveRecordSource(principal,{id,revision})` on the HTTP handler/service. Updates use a new command `sourceId` authorized against the update's exact content hash; the handler independently loads the original record provenance and revalidates it through this callback. The callback must return `{authorized:true,id,revision,tenantId}` only for a still-authorized persisted grant in the principal's tenant. Original provenance stays unchanged; update evidence records the new command grant. Without this callback, legacy same-source updates still require the command grant's identity to match original provenance.

Finance Phase A: `POST /business/finance/reports` accepts the existing
`{sourceId,input:{period,taxBasis,rows}}` input and returns the persisted
`finance.report` envelope (ID, revision, digest, versioned source and payload).
The existing `POST /business/finance` retains its payload-only response.
`GET /business/finance/compare?baselineId=...&currentId=...` requires read
permission and a server `resolveRecordSource` resolver authorizing both stored
source IDs/revisions for the current actor on every request. Comparison is never
persisted and performs no financial writes. Equal tax bases are required;
actual and estimated minor-unit deltas remain separated by currency, with no FX
conversion. Duplicate references are excluded from totals and reported;
missing costs remain explicit uncertainties. Unsafe input totals and subtraction
overflow are rejected. The comparison includes both reports' record/source
revision and digest lineage, anomalies and uncertainties.

Support case lifecycle: `POST /business/support/:id/resolve` and `/reopen`
accept `{sourceId,input:{expectedRevision,reason}}`. Each command requires its
own exact input content grant plus a current `resolveRecordSource` grant for
the original case provenance. Resolve changes an open/escalated case to
`resolved`; reopen changes a resolved case to `draft`. Repeated or stale
transitions return 409. Original source identity remains unchanged; typed audit
events retain the reason and command source. These operations record internal
case state and do not deliver messages or trigger financial actions.
Support assignment via `/update` additionally requires a server-owned
`resolveMember(principal,id)` returning `{id,tenantId,active:true}` for a current
member of the actor's tenant. Absent or inactive membership is rejected.

Industry pack configuration API (version 1): `GET /business/industry/packs`,
`POST /business/industry/packs/:packId/configurations`, and
`GET /business/industry/configurations[/:id]`. Supported IDs are `wholesale`,
`manufacturing`, `agency`, and `service`. Create with a source-authorized
`{sourceId,input:{confirmed:true,profile,goal,nextAt}}`; profile and goal are
nonempty strings and nextAt is UTC. Configurations are immutable records.

`POST /business/industry/configurations/:id/run` accepts
`{sourceId,input:{configurationId,configurationRevision,rows}}`. The grant binds
that exact `{input}` including target ID/revision. Each run also rechecks the
configuration's original source grant. Rows must have unique IDs and the pack's
explicit metrics: supplier/minor/currency, available/ordered, spendMinor/clicks,
or endsAt, respectively. Runs persist calculated findings and review plans,
input rows, configuration digest/source lineage and run-source evidence. Service
completion uses the recorded asOf clock. Results permit no provider or financial
writes. The original `POST /business/industry` workflow remains available.

Office scheduling: `POST /business/office` accepts `input.kind:'schedule'`, an IANA `timezone`, verified unique `participants`, `durationMinutes` (1–1440), a UTC `window:{start,end}`, and explicit `availability:[{participantId,start,end}]`. Optional `calendar` rows require `{id,participantIds,start,end}`. All intervals use strict UTC timestamps; local wall times, impossible dates, unknown participants and malformed intervals reject. The computed `analysis` intersects each participant's availability, subtracts calendar blocks and returns the earliest duration-sized candidate in each remaining interval (at most 20), localized display strings, input indexes and calendar IDs. Missing availability produces `no-common-availability`; it never implies permission or free time. Exact source content hashes cover input and calendar together. Schedule evidence/timezone changes require a fresh proposal; revisions can still edit descriptive draft fields. Existing calendar event, document and message drafts remain compatible. No calendar or communication provider writes occur.

Event drafts retain their exact `calendarEvidence` and compute detailed `conflicts` with source calendar index/ID and UTC overlap boundaries. Changing an event interval recomputes findings and `CALENDAR_CONFLICT` against the retained evidence under the existing revision/source checks. This analysis describes the authorized source revision; it does not claim to refresh a live calendar.
