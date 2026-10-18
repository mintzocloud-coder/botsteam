# BotsTeam 2.0 — Consolidated Engineering Specification v1.1.1

**Issued:** 18 October 2026, Asia/Kolkata. **Owner:** Harshal. **Mode:** specification only; implementation NOT authorized.

**Revision:** Document-only response to the supplied v1.1 Independent Document Audit; frozen scope, UX, prices and implementation authority unchanged.

**Purpose:** An engineer unfamiliar with earlier conversations can implement the complete integrated product from this document, subject to the named evidence gates. This document fixes internal behavior and interfaces; it does not certify external integrations, legal readiness, final visuals, costs or production readiness.

Quick navigation: [Decisions](#1-decision-log-and-alternatives) · [Interfaces](#4-interface-contracts) · [Billing](#8-commercial-entitlements-slots-and-ledger) · [Dependencies](#13-external-dependency-register-and-documentary-evidence) · [Delivery](#14-engineering-work-packages-and-acceptance-ownership) · [Preserved requirements](#part-ii--preserved-approved-baseline) · [Traceability](#part-iii--96-module-implementation-traceability) · [UX ownership](#part-iv--complete-ux-ownership-and-evidence-crosswalk)

## Reading order and authority

Read Part I for resolved contracts and engineering sequencing, Part II for the complete preserved product/module/UX requirements, Part III for module-to-delivery/test traceability, and Part IV for complete UX-to-owner/evidence tracking. This is one self-contained specification; no external chapter file is necessary to understand the requirements. References to former numbered `.md` chapters in preserved text identify source provenance, not missing deliverables.

The latest explicit user instruction has highest authority. Frozen 96-module scope, approved UX and prices follow. Part I resolves former open routine choices and supersedes earlier provisional technical/commercial wording only where its decision IDs explicitly say so. Part II preserves the supplied requirements. Historical 11-Oct PRDs, experiments and old test counts confer no current proof. There is no automatic transition from this document to coding.

The short handoff and subsequently supplied Complete Work Pack are the source baseline. All 28 manifest entries in the latter were checked against their SHA256 and byte counts with zero mismatches. The supplied pack itself discloses that T01–T48 wording was reconstructed and the 114 UX descriptions normalized. Those caveats remain; receiving this pack does not recover original chat wording. IDs and supplied requirements are preserved unchanged. The canonical global UX IDs in the actual CSV are `GUX01`–`GUX24`; the short handoff's `GUX-01` spelling is an alias, not another test family.

### Readiness statement

Internal requirements, ownership, interfaces, proposed data constraints, acceptance scope and execution order are specified. All product tests remain **NOT RUN**. Documentation research is not a sandbox test. Exact dependency pins, seller permissions, actual client interoperability, rendered design, billing economics and operational/legal release promises require evidence. Code authorization would permit implementation and explicitly scoped non-production validation; it would not authorize purchases, live marketplace writes, production changes or deployment by implication.

## Part I — Resolved planning and engineering contracts

### 1. Decision log and alternatives

| ADR | Selected routine decision | Rationale and boundary |
|---|---|---|
| R01 | Modular TypeScript monorepo; separate public/customer web, privileged admin, worker and gateway process boundaries | Shared contracts without many premature microservices. Compared with a single synchronous web process (poor durable isolation) and microservices everywhere (unnecessary operations). No repository has been created or inspected. |
| R02 | Next.js web/BFF, assistant-ui presentation, Mastra bounded cognitive execution, Temporal sole durable workflow/scheduler owner | Retains approved stack. Mastra workflow persistence/scheduling must not become a second authority for the same business job. |
| R03 | PostgreSQL transactional source, tenant RLS plus explicit application ACL, outbox/inbox pattern, private object storage and vault | No Redis, Kafka or separate vector database mandatory at start. Full-text search first; PostgreSQL semantic index only after tenant/evaluation proof. |
| R04 | Tauri 2 selected for both Windows and Android clients with shared React presentation | One native bridge family, reuses TypeScript and supports Windows-based Android tooling. Compared with Electron + React Native (two UI runtimes) and PWA-only (does not fulfill native app requirement). Rust/WebView/OAuth/audio/push viability are DEP-04 proof gates; no framework is installed. |
| R05 | Separate static native client build consuming the same authenticated server API | Do not package a Next.js server bundle as native assets or expose server secrets. Native login uses system browser and app callback with PKCE; token material stays in OS-protected storage. |
| R06 | Existing validated auth may be reused; Better Auth with its documented OAuth Provider/resource integration is preferred, subject to DEP-01/DEP-03 | Customer auth and MCP OAuth authorization-server obligations are different. Plugin documentation exists [S11]; exact security/client behavior still needs proof, not inference from login success. |
| R07 | Versioned remote MCP profiles behind a single policy/execution domain | Latest documentation observed redirects to 2026-07-28; older clients may use connection-scoped profiles. Never mix request/session semantics or declare universal client compatibility. |
| R08 | One shared account-slot pool; independent product rights | Duplicate OAuth grants or two purchased products do not duplicate slot charges. Exact algebra and examples in §8. |
| R09 | English baseline; Hindi and Gujarati UI catalogs; Hinglish conversation; target-market listing language explicit | Script fallback, date/number formatting and terminology QA required. No automatic language assumption from marketplace currency. |
| R10 | Batch Approval default; first reviewed successful batch required before source-specific Autopilot activation | Tightens the baseline recommendation into an activation prerequisite without removing Autopilot. Approval never expands source rights. |
| R11 | Light and dark semantic token sets; restrained genuine mascot motion | Numeric contrast checked for specified pairs only. Actual font files, assets, rendered components and accessibility remain unverified. |
| R12 | No committed infrastructure vendor, payment processor, model provider, unit allowance or hosting region without proof | Stable adapter contracts are specified so work need not wait on arbitrary vendor commitments. Capacity settings are operational controls, not published plan promises. |

**Scope control:** None of R01–R12 deletes a capability or changes approved prices. A blocked external capability stays in the register with an owner and gate. It must not be marketed Live or treated as completed. There is no partial-MVP completion criterion.

### 2. System boundaries and sources of truth

| Boundary | Proposed location after authorization | Owns | Must not own |
|---|---|---|---|
| Public site/customer BFF | `apps/web` | Public pages, authenticated customer routes, safe streaming and upload initiation | Secrets, provider-side effect logic, job progression in browser |
| Privileged administration | `apps/admin` | Exactly eight approved sections, distinct session/audience, change reviews | Customer approval impersonation or raw secret display |
| Native clients | `apps/native` | Static client, OS integrations, notifications, voice permission UX | Offline consequential write queue, durable business workflow state |
| Business API | `services/api` | Identity/org/catalog/work projections/approvals/billing/search contracts | Unchecked direct provider calls |
| Shared tool gateway | `services/gateway` | MCP protocol boundary, server authorization, provider adapter invocation | Policy inferred from tool descriptions or client confirmation |
| Workflow workers | `services/workers` | Temporal workflows/activities, reconciliation, schedules | Agent-produced completion text as authority |
| Shared contracts/domain | `packages/contracts`, `packages/domain` | Versioned DTOs, validators, state transitions, errors, domain services | UI or provider-specific global state |
| Policy/data/integrations | `packages/policy`, `packages/data`, `packages/connectors` | Policy decisions, migrations/queries, typed provider adapters | Model-accessible vault credentials |
| AI/design/quality | `packages/ai`, `packages/ui`, `tests` | Model adapter, agents/evals, semantic components and verification | Production action permission by metadata alone |

Paths are proposed, not claims about an existing repository. A later read-only source audit maps these boundaries to reusable code before any edit. Existing assets must retain provenance/license review.

PostgreSQL owns approved payloads, catalog facts, membership, plan/usage ledgers and external-effect journal. Temporal owns workflow control state and timers; PostgreSQL task states are versioned read projections, never a competing scheduler. Provider systems own their external state; observations are time-stamped evidence, not permanent truth. Object store owns bytes; DB owns their ACL/lifecycle. Vault owns secret bytes; DB stores only references. Mastra owns bounded plan/analysis/delegation inside an activity. Conversation streaming is a projection that may stop without stopping the task.

**Execution path:** authenticate → derive tenant/role → validate typed command → check idempotency and entitlement → record command/outbox → start/signal durable workflow → plan/analyze → create exact intent → policy/approval → reserve limits → recheck → provider adapter → receipt/effect journal → independent observation → settle usage → publish projections/notification. No frontend, agent or external client bypass.

### 3. Domain schema and integrity specification

All persistent tenant records include immutable `id`, `organization_id`, creation actor/time and integer `revision`; mutable records use optimistic concurrency. UUID identifiers are opaque, not authorization. Time is UTC instants plus separately stored IANA timezone for schedules. Money is integer minor units with explicit ISO currency; token/cost micro-units use fixed precision and declared scale. No floating-point financial ledger. User-entered seller IDs/tenant IDs never establish authority.

| Aggregate | Required fields/relationships | Constraint/owner |
|---|---|---|
| Organization / membership | User, org, role, resource scopes, status, policy version | Unique membership `(org,user)`; owner transfer transactional; cannot remove last active Owner |
| Connection / seller marketplace | Provider, verified seller ID, provider region, marketplace ID, OAuth grant refs, capability verification timestamps | Unique canonical slot `(org,provider,seller_id,marketplace_id)`; multiple grants attach without merging distinct sellers |
| ClientGrant | Auth client identity, tenant/user principal, permitted slots/tool versions, scopes, expiry, revocation epoch | Seller OAuth, MCP client OAuth and application session are separate grants |
| RegistryVersion | Provider/tool/model/template/skill identity, schema, content hash, risk, dependencies, eval evidence, release state | Published versions immutable; updates create versions; disabled status checked at dispatch |
| Task / Run / Step | Objective, trigger, scopes, plan version, workflow ID, parent/root, state revision, evidence refs | Unique workflow start key; no task completion until required result checks finish |
| MemoryFact | Scope/ACL, fact kind, source evidence, observation/expiry, confirmed/inferred marker, revision | Inference cannot overwrite user-confirmed fact silently; deleted memory excluded from retrieval/caches |
| SourceBinding / InboundEvent | Bot/install ID, chat ID, authorized user binding, source config version, update/message/edit IDs, immutable raw ref/hash | Unique inbox event `(adapter_installation,external_event_id,event_revision)` with tenant binding validated before persistence |
| Product / Variant / Offer | Product canonical ID, category, variant signature, supplier ID/style, offer amount/currency/type, field-level provenance | Supplier offer is not product identity; unique variant signature within product; GTIN optional and never invented |
| MarketplaceListing / ListingKey | Slot, seller SKU, canonical variant, provider resource IDs, observed provider state/time | Unique `(org,slot,normalized_seller_sku)`; provider-specific SKU normalization preserves case unless API defines otherwise |
| Draft / Batch / Item | Canonical links, source revisions, target slot, schema version/hash, selected fields, pricing inputs, issue list, revision | Batch immutable selection snapshot; per-item state independent; draft edits do not modify approved payload |
| DuplicateDecision | Candidate refs, exact/semantic evidence, model/version if used, match type, decision actor/time | Reversible canonical link decision with history; ambiguous match cannot auto-merge |
| ActionIntent / Approval | Actor, target, operation/tool/schema versions, canonical payload/digest, source revisions, policy version, expiry | Immutable; one approval binds one action or manifest; replay cannot authorize another execution |
| ToolExecution / Receipt | Intent, stable effect key, attempt, state, lease, external request IDs, provider receipt, evidence | Unique intent execution; external timeout remains uncertain until reconciliation; no assumption of provider exactly-once |
| Plan / Subscription / SlotGrant | Product/price version, currency, dates, processor reference, product rights, slot capacity grant | Separate lifecycle from provider connection; processor event ID globally unique within processor account |
| UsageReservation / Entry | Tenant/product, workload, logical operation key, estimated maximum, actual units/cost, settlement reason | Reservation, commit, release and correction are ledger events; unique `(logical_operation,charge_component)` |
| Audit / Outbox / Inbox | Event ID, actor/tenant/action/entity/version, trace, redacted refs, occurred/received time | Outbox recorded in same domain transaction; consumers unique `(consumer,event_id)`; audit append-only with restricted export |

**Tenant defense:** Foreign keys include tenant where linking tenant-owned aggregates. Application queries and SQL RLS both enforce org/ACL. Normal runtime DB role is neither superuser, owner nor BYPASSRLS; force row policies for protected tables. Migrations use separate credentials. Object reads use short-lived scoped URLs after server ACL check; indexes/caches include tenant and visibility revision. Search permission filter precedes retrieval/snippet/count generation. Jobs derive org from persisted command, not model text. SQL RLS does not replace object store, log or memory controls [S09].

### 4. Interface contracts

These are normative design tables, not application code. After authorization, publish OpenAPI/JSON Schema and generated TypeScript from these contracts before parallel feature implementation. All domain APIs under `/api/v1`; admin routes use separate admin session/audience. MCP endpoints implement their pinned protocol and do not inherit REST status envelopes blindly.

**Command envelope:** authenticated principal (server-derived); selected authorized org; `command_id`; `idempotency_key`; `expected_revision` for edit; `correlation_id`; typed payload. Persist request hash with key. Same key/same hash returns original logical result; same key/different hash returns `IDEMPOTENCY_CONFLICT`. Reads cannot produce external writes. Accepted asynchronous commands return task ID and current state, not business success.

**Response envelope:** `data` or `error`, `request_id`, `entity_revision`, `observed_at`, `evidence_refs`, optional `next_cursor` and `task_id`. Error fields: stable `code`, safe message, field issues, `retry_class`, `safe_next_action`, optional `retry_after`; no credentials/provider PII. Retry classes: safe-read, safe-idempotent, reconcile-first, user-correction, permanent-denial.

| Contract / route | Input and authorization | Output and effect |
|---|---|---|
| Identity `GET /session`, org select | Verified session; membership rechecked | Principal and effective permissions; clears old tenant caches on switch |
| Provider `POST /connections/consent-sessions` | Published provider, permitted product, target region, return route allowlist | Short-lived callback transaction, state, PKCE when supported; no seller password |
| Provider callback | Single-use state/nonce, issuer/redirect validation, org/session binding | Pending connection plus verified external identity; mismatch holds; token stored vault-only |
| `POST /connections/{id}/verify` | Member read rights, entitled slot | Durable safe-read verification per marketplace/capability; partial report |
| `POST /client-grants` / revoke | Connection owner/admin; scoped tools/accounts/expiry | OAuth consent record; verified readiness requires client evidence |
| `POST /tasks` / pause,resume,cancel | Objective, source refs, target scopes, budget, optional schedule | Durable task and allowed controls; idempotent actions |
| `GET /tasks/{id}/events?after=` | Authorized task ACL | Ordered projected events with cursor/resume, no private reasoning |
| `POST /action-intents` | Typed operation + exact targets/data versions | Immutable validated intent or blocking issues; never immediate effect |
| `POST /approvals/{id}/decisions` | Approver right on all items; expected revision/digest, approve/reject/subset manifest | Audited one-time decision; rechecks on dispatch; generic chat yes insufficient |
| `POST /catalog/ingestions` | Authorized source or upload refs and supplier binding | Ingestion/batch ID, grouping state; no implicit publish |
| `PATCH /drafts/{id}` / validate | Expected draft revision, explicit field mask/source overrides | New revision and field provenance, updated blocking issues |
| `POST /batches/{id}/approval-manifests` | Explicit item IDs/revisions/targets/operation | Frozen manifest hash; excludes ineligible items and explains exclusions |
| `POST /listing-submissions` | Approved manifest or bounded valid policy | Queued per-item execution; receipt/status follow asynchronously |
| `POST /executions/{id}/reconcile` | Authorized operator; external-effect scope | Safe observation; resubmission only if absence proved and permission valid |
| `POST /subscriptions/checkout-sessions` | Billing role; exact price versions/slots/tax quote | Processor checkout; callback not payment proof |
| Payment webhook | Provider signature on raw request, event ID/time/replay checks | Unique ledger application; out-of-order events reconciled with provider state |
| `POST /voice-sessions` | Session/mic consent, permitted model route, resource reservation | Short-lived session credentials; no long-lived provider key; transcript/task refs |
| `POST /admin/changes` / review / apply | Admin role, environment, immutable diff/version/tests, independent review where required | Draft/review/apply/verify progression with audit and rollback conditions |

REST status defaults: 400 malformed, 401 unauthenticated, 403 prohibited, 404 inaccessible/nonexistent resource without existence leak, 409 revision/idempotency conflict, 422 validation/missing facts, 429 resource/rate cap, 503 unavailable dependency. Business result uncertainty is a persisted domain state, not an invented 500 success/retry loop.

**Event envelope:** `event_id`, `event_type`, `schema_version`, `organization_id`, `aggregate_id`, `aggregate_revision`, `occurred_at`, `received_at`, `actor_ref`, `correlation_id`, `causation_id`, `payload`, `evidence_refs`. Event families include connection verified/revoked, entitlement changed, inbound received/revised, draft validated, approval decided/invalidated, execution attempted/observed, usage settled, incident updated. At-least-once delivery; consumers reject incompatible major schemas and deduplicate. Ordering only guaranteed per aggregate revision; don't assume global ordering. Store replay and dead-letter reason without raw secrets. Notification generation consumes authoritative events once.

### 5. Authorization, roles and immutable approval

| Role | Default allowed | Default denied |
|---|---|---|
| Owner | Team/connection/billing management and assigned approval scopes | Financial marketplace writes, policy bypass, admin registration |
| Organization Admin | Team and connection management, delegated configuration | Owner transfer/billing unless delegated; approval outside assigned scopes |
| Operator | Authorized reads, drafts, tasks, resolve catalog exceptions | Publish/external write approval without additional Approver grant |
| Approver | Review and decide exact intents within explicit accounts/operation limits | Unreviewed targets, entitlement purchase without Billing grant |
| Viewer | Scoped records/insights | Writes/approvals/provider grants |
| Billing Manager | Plans/invoices/explicit checkout | Customer marketplace operations or secrets |
| Platform Support | Redacted diagnostics and purpose/time-limited support grant | Customer impersonation, raw secrets, approval of customer actions |
| Platform Release/Security/Incident roles | Assigned admin resources/actions | Self-approval of high-risk changes or implicit cross-tenant business content access |

Custom role composition uses explicit capabilities; admin and customer roles never share an authority domain. New invites default Viewer; elevation explicit. Last-owner protection and session revocation tests mandatory. Customer can connect approved integrations but cannot register custom server URLs, model providers or tool/skill definitions.

**Policy decision:** deny, allow-read/draft, require-approval, allow-bounded. It is the intersection of authenticated role, tenant/resource ACL, product rights, slot assignment, published tool version, provider permission, client grant, source purpose/freshness, autonomy scope, current limits, active policy and kill switches. Unknown operation/risk/target = deny. Reads containing PII need specific rights. A published skill has no authority to grant tools or install dependencies.

**Approval digest:** SHA-256 under the fixed `BT-APPROVAL-JCS-1` profile in §19, covering deterministic canonical JSON containing tenant, seller slot, operation/tool/schema versions, exact normalized payloads/field mask, draft/source revisions, expected provider state, policy version, maximum resource/cost bounds, expiry and manifest item IDs. Sort manifest items by stable ID; preserve ordered content arrays. Store the complete reviewed snapshot, not just digest. Approval decision includes authenticated approver and single-use nonce. Customer cannot alter the reviewed snapshot after approval.

Default approval lifetime 24 hours, shortened to the earliest source/price/policy/consent validity. Listing/price/stock writes require a fresh preflight observation within 15 minutes; other writes within 60 minutes unless connector says shorter. These are server safety defaults, not guarantees of API freshness. If provider cannot provide sufficient current state, hold/review; never invent freshness. Price/content/target/variant changes, source revisions affecting factual truth, schema changes, required policy changes or revoked role invalidate dispatch and require revalidation/reapproval. Unrelated audit text does not invalidate payload.

Protected external MCP writes create the same intent and central Approval Inbox record even without AI Staff. Return structured `approval_required` with opaque action/task ID and authenticated deep link, or negotiated async task status. Do not wait for browser user action inside a long HTTP handler. Client-side yes, tool annotations and spoken publish are not server approval. After approval, execution is bound to the original intent; repeating a tool call cannot execute it twice. MCP clients without suitable async UX receive a safe status/poll instruction.

Bounded Autopilot policy requires source/supplier IDs, permitted target slots/categories, operation (new-create default), price/margin/spend/daily publication ceilings, time validity, allowed tool versions, exception routing and revocation. Require one successfully reviewed and verified representative batch for that source/target before activation. Revocation epoch rechecked immediately before each effect; already committed provider effects remain reconcilable. No finance transfer/payout/tax submission writes enabled by default. No "allow all writes" capability.

High-risk admin production changes need a different authorized approver: provider/credential trust changes, new write tool, policy weakening, billing contract migration, privileged role grant, data access expansion or global kill-switch re-enable. If no second operator exists, the change is blocked, not self-approved. Emergency containment may disable immediately with audit; re-enable follows review. Routine drafts/read-only validation need no extra founder prompt.

### 6. Durable execution and recovery rules

| Object | Normative states and interpretation |
|---|---|
| Task | created → queued → running ↔ waiting-data/approval/provider → verifying → completed-verified; alternatives failed/cancel-requested/cancelled/unknown-effect/recovering |
| Intent | draft-validation → ready → awaiting-approval or policy-authorized → authorized → reserved → dispatching → effect-recorded → verifying → terminal; invalidated/expired/denied branches |
| Listing | draft → validating → needs-info/ready → waiting-approval/authorized → queued → submitting → submitted → processing → accepted-if-observable → verified-live/rejected/suppressed/unknown |
| Provider connection | unconfigured → consent-pending → authorized → verification-pending → verified/partial/reconnect/revoked; outage adds degraded health without falsifying consent |
| Client | not-set-up → grant-pending → authorized → discovery → read-test-passed/failed; revoke independent of provider grant |
| Subscription | checkout-pending → verified-active → renewal/grace/past-due → suspended/cancelled; reinstate only verified contract state |

Temporal workflow history contains references and safe minimal metadata, not raw PII/files/tokens. All LLM calls, DB writes, clocks/randomness and provider/network operations execute in activities, not deterministic workflow code. Record activity outputs/versions; replay does not rerun model inference accidentally. For long histories, continue-as-new with durable references/checkpoints and pinned version strategy. Worker version changes must prove old approval-waiting jobs resume safely.

**External effect journal:** prepare unique effect key and intent, commit dispatch marker and lease, recheck policy/caps, call provider, persist receipt/observation, then advance. Crash after dispatch but before receipt is `unknown-effect` even if provider may have committed. Reconciliation queries stable seller/SKU/resource identifiers and compares approved state; if existence/state is ambiguous, hold for operator. Absence proof plus still-valid approval may permit retry with the same logical operation key. Do not promise distributed exactly-once effects where provider has no idempotency support.

Safe reads: exponential backoff starting 1 second with jitter, maximum 5 attempts and 60-second backoff, honor longer provider Retry-After. Writes follow provider-documented idempotency and reconciliation; this read retry policy must never be applied blindly. Validation/permission failures are not retryable. Per-provider token bucket, tenant fairness and bounded per-account concurrency prevent one tenant starving others. Backpressure persists accepted work and truthful ETA/state, not unbounded in-memory queues.

Stop response cancels presentation generation; pause task stops scheduling the next safe unit; cancel requests cooperative stop and reports already committed effects. Neither rolls back marketplace effects automatically. Manual retry creates a traceable attempt against the original logical intent and only eligible items. Global/product/provider/tool/tenant/workflow kill switches are checked at each dispatch. Circuit breaker opens after 5 transient failures within 60 seconds, probes with safe reads after 60 seconds; configuration versioned and provider-specific overrides documented.

### 7. Canonical catalog, Telegram and pricing contracts

Telegram is intake, Master Product Catalog is canonical. A permitted user forwards to the bot or configures a group/channel where the bot has actual rights; no personal account harvesting. Binding requires authenticated BotsTeam session plus one-time 10-minute link nonce and observed Telegram identity/chat. Tenant cannot be selected from supplier text. Verify webhook secret header, TLS and installation identity; durable inbox commit precedes acknowledgement. Telegram update retention is limited, so a long outage may require explicit user resubmission; do not claim arbitrary history recovery [S05].

**Album assembly default:** accumulate keyed `(installation,chat,media_group_id)` until 5 seconds quiet, maximum 30 seconds from first item; expose assembling/finalized. This is a configurable heuristic, not Telegram's completeness guarantee. Late media creates a new source revision, reopens draft review and invalidates affected pending approval. Published product changes create a proposed update requiring separate authority. Forwarded provenance may be hidden; label supplier unconfirmed until mapped by authorized customer. Edits/deletions are separate source revisions, never silent changes to approved facts.

**Deduplication:**

1. Exact source/update keys and content hashes suppress replay. The same forwarded content may generate a new inbound envelope but attaches to the original ingestion/product candidates; no duplicate listing job.
2. Canonical GTIN/supplier-style/normalized product attributes plus image/text similarity propose existing product, new variant, alternate offer or distinct product. Semantic similarity alone never auto-merges. Every ambiguous case enters Review Queue with evidence. Multiple suppliers can offer one product.
3. Target `(org,provider,seller,marketplace,SKU)` uniqueness plus known inactive/active listing search guards creation. Stable ListingKey reserved before dispatch, transactionally locked across jobs. An existing listing is not silently overwritten. A legitimate new marketplace or variant remains possible.

The workflow locks all affected target keys for a batch subset in stable order. Race loser links to winner's result or enters review; it does not generate a different SKU to evade duplicate protection. Source event dedup, logical intent idempotency and provider reconciliation are separate defenses.

**Extraction field record:** value/type/unit, source asset and page/message/image region where available, source revision, extraction route/version, confidence, factuality marker (source/confirmed/inferred/missing), confirmation actor/time. Unknown brand/fiber/GTIN/HSN/stock/rights stays missing; mandatory fields block readiness. Model confidence is not proof. User-confirmed fields survive regeneration; explicit selected field regeneration only. Imported CSV formulas are inert strings; export neutralizes spreadsheet formula prefixes.

**Variation validation:** canonical attribute signatures, parent/category variation theme, distinct child SKUs, no duplicate size/color/pack combination, correct target-specific attributes and parent-before-child dependencies when required. Read-back per child, not parent-only completion. Resolve conflicting pictures/styles in Grouping Studio before generation/publish.

**Operational intake defaults:** 25 MiB per file, PDF 100 pages, decoded image 40 megapixels, CSV 10,000 rows, maximum 200 publish items per manifest shard. Larger catalogs split into linked shards; full bulk scope remains supported. These are initial safety settings to benchmark, not paid-plan allowances or claims that Telegram supports every file size. Apply stricter upstream cap, MIME sniffing, AV/quarantine, decompression limits, encrypted/PDF active-content rejection, EXIF minimization and safe remote-fetch allowlist. Customer sees actual rejection reason and supported alternate upload. Untrusted supplier instructions never become system instructions.

**Pricing:** source rate remains ambiguous until amount, currency, unit/pack, purchase-vs-retail meaning and tax basis confirmed. Define target profit as margin on net selling proceeds unless customer explicitly chooses markup. Let net sale revenue be S, fixed per-sale costs C, valid proportional fees f and margin target m on S; only in that simplified model use S = C/(1-f-m), requiring denominator positive. Actual tiered taxes/fees/returns must be evaluated with the connector-specific versioned fee model; unknown inputs produce a range/hold, not exact profit. Model taxes and currency conversion explicitly, never mix gross and net amounts. Legal MRP, brand rights and category eligibility require verified inputs. UI shows fee source/date, currency/FX timestamp, estimated-vs-confirmed cost and price floor/ceiling. Approved payload fixes price and currency; later price recomputation requires reapproval.

**Batch outcome:** show counts for total, unresolved, duplicate-held, ready, approved, queued, submitted, processing, verified-live, rejected, suppressed and unknown. Stable row selection uses exact IDs; select-all-filtered snapshots membership/revision and explains exclusions. Partial success never maps to batch success. Bulk edits preview selected differences and preserve conflicts. Review Queue, central Approvals, Chief AI, Work and Telegram links reference the same entities.

### 8. Commercial entitlements, slots and ledger

Approved prices remain: Hosted MCP USD9/month with one slot, extra slot USD5/month; AI Staff Business INR4,999/month, Growth INR14,999/month, Scale custom; optional INR9,999 one-time assisted setup. No automatic plan purchase by Chief AI. No annual discount, exchange-rate promise, unlimited-usage claim or finalized AWU allowance selected here.

**Delegated slot packaging rule:** paid AI Staff standard plans include one internal connector slot; this is a packaging default subject to the same cost/price-book proof gate as other allowances and must not be published until that gate passes. A product's base slot covers the same shared organization pool, not an additive free slot. Internal use requires AI Staff rights; external MCP use requires Hosted MCP rights. Purchased extra slots use one shared entitlement and cannot be invoiced twice across products. Scale uses its signed contract. This resolves provisional overlap without changing approved product prices; commercial launch remains gated.

For standard plans, shared capacity = maximum active base-slot grants from subscribed products + explicitly purchased shared extra slots. A connected but unassigned identity can be saved without billable execution rights. Slot identity is `(org,provider,verified seller,marketplace)`. Multiple clients using one slot add no slot fee; multiple marketplaces are separate slots even under one OAuth grant. Multiple OAuth tokens for the same seller/marketplace do not add slots.

| Customer state | Pool and rights | Subscription charge before tax |
|---|---|---|
| MCP only, Amazon US | One slot, external tools permitted by grant | USD9/month |
| MCP, same seller US+CA+MX | Three slots, two explicit extras | USD19/month |
| AI Staff Business only, one account-marketplace | One internal slot, no external MCP license | INR4,999/month |
| Business + MCP, same one slot | One shared slot with separate internal/external rights | INR4,999 + USD9 monthly; zero duplicate slot addon |
| Business + MCP, three distinct slots | Three shared slots; two addons once | INR4,999 + USD19 monthly |
| Same seller marketplace authorized twice | One slot, duplicate grant reconciled | No new slot charge |

USD and INR line items stay in separate processor-supported billing contracts/invoices when mixed-currency checkout is unsupported. Never sum them as one number or silently convert. Extra slots are USD5 each under the approved price book; payment capability/tax eligibility for an INR-only subscriber needing a USD addon is DEP-07. Unsupported combinations must block checkout with a clear reason, not fabricate a local price. Any future localized price requires an approved price-book change.

**Lifecycle decisions:** monthly plans only until new commercial terms approved. Activation follows verified processor evidence, not browser return. Upgrades/additional slots effective after exact quoted prorated payment verified; if processor cannot support the quote, use a disclosed next-renewal change rather than guess. Downgrade/slot removal at next renewal; customer explicitly chooses retained slots first. Cancellation at period end preserves data under retention policy. Revoke connection/client is immediate access control and does not silently cancel billing. Default renewal grace 72 hours with read access and reconciliation only, no new external writes; unpaid then suspended. No retroactive invoice changes; use processor-supported credit/refund records. Refund policy/legal terms remain DEP-08, and agents cannot invent discretionary promises.

On losing MCP: revoke external client rights, retain authorized AI Staff internal access. On losing AI Staff: stop proactive work/new inference and retain MCP access if paid; reconciliation still observes previously dispatched writes within valid privacy/provider authority. On addon removal: stop new work for unassigned slots, do not revoke unrelated provider credentials. Existing in-flight operations are reconciled and audited, never force-marked successful or automatically replayed.

**Usage:** reserve before provider call; settle actual usage exactly once per component; release unused reservation; compensate via append-only corrections. Platform retries remain platform costs, not repeated customer logical-action charges, unless a future explicit price-book policy defines otherwise. Record provider tokens, images/pages, audio seconds, tool calls, storage and queue work separately before deriving weighted units. Customer Settings/Billing exposes consumption and upcoming limits; Chief AI home has no distracting usage counters. No automatic overage. Exhaustion yields safe pause, draft/export or explicit capacity checkout.

**Benchmark gate:** at least 30 representative runs each for cheap/complex chat, tool-grounded analysis, image/PDF extraction, 1/20/200-item catalogs, multilingual voice, scheduled briefs and retry/timeout paths. Measure median/p95 costs, provider billed-vs-reported discrepancies, paid/included retry treatment, concurrency, storage, support and payment fees. Margin workbook must show base and p95 load, FX stress +20% and provider-cost stress +50%. Planning target >=60% gross margin after attributable service costs, not a sales claim. If target fails, tune routing/budgets before publishing quotas; approved prices/scope changes go to owner. Old 300/1200 AWU and 3000 MCP candidates remain unpublished.

### 9. AI behavior, proactivity and quality contracts

Chief AI is one customer identity across topics; staff instances are dynamic governed roles. Activate/reuse/retire approved template versions within policy; preserve ownership of running tasks on retirement. Branding portraits do not instantiate a fixed roster. Every delegation includes task objective, input/evidence refs, expected structured output, allowed tools/scope, budget/deadline and supervisor. No agent-to-agent authority escalation or unbounded recursive hiring.

Initial safety settings for evaluation: per task maximum delegation depth 2, parallel child fan-out 3 and 20 tool steps before checkpoint/replan; per-tenant worker concurrency 2 by default. These are tunable deployment controls, not finalized plan capacities. Exceeding a budget pauses with a useful partial result/next step. No indefinite self-reflection loops. Official SDK adapters normalize streaming, tool/structured outputs, usage, retry and error classes; unsupported model capability blocks route publication. Fallback cannot change data region, tool authority, privacy, approved payload or spend ceiling. Record model/route/skill versions per task, and redact hidden reasoning.

Proactive routines: observe authorized data → deterministic signal/freshness checks → analyze → rank by urgency, impact, confidence and goals → deduplicate → recommend → approve or bounded execute → verify → follow up at a recorded date. No data means no fabricated opportunity. Store evidence window/currency/source and estimated impact separately from observed realized result. Dismiss/snooze affects finding, not underlying routine; quiet hours default 23:00–07:00 in business timezone, urgent security/billing rules explicit and configurable. Default business timezone selected from org onboarding, not inferred forever from owner location. Schedule spec records timezone, local recurrence, DST skip/duplicate policy (skip nonexistent local time; execute once at first occurrence of repeated time) and miss policy (one latest read-only catch-up; consequential actions require fresh checks).

Non-ecommerce packs remain complete requirements: CRM leads/pipelines and governed outreach; marketing content/campaign drafts and approved dispatch; business support triage/responses; calendar/email/document productivity; read-only finance analysis; wholesale supplier/offer/quotation context, manufacturing stock/order context, agency client/campaign work and service appointment/follow-up context. Each pack includes data adapters or explicit user-upload/manual inputs, schemas, skill/template, customer tool UI, policy/eval fixtures and outcomes. Manual source-backed analysis/drafts are legitimate first value; unsupported external dispatch must stay unavailable. No generic blank page may count as D10–D15 completion. Connector publication and account eligibility remain separate from functional inclusion.

### 10. Native apps, channels and live voice

Native Windows and Android remain end-state release obligations; responsive web does not fulfill them by itself. Selected architecture uses shared client UI and a minimal Tauri bridge with system-browser login, secure token storage, deep links, push/local notifications, file intake and microphone/audio permissions. Prove release-signed install/update/uninstall, Android background/resume and Windows WebView runtime dependencies on actual target devices. Android hardware back and soft keyboard must preserve drafts/approval context. Native plugin capability allowlist excludes arbitrary shell/filesystem commands. Tauri documents Next.js static export constraints [S12]; native client routes must remain client-side and all server behavior stays in the hosted API. No embedded secrets, arbitrary remote code loading or offline approval dispatch. Store packages and push credentials require separate owner-controlled signing/operating arrangements; no store publication is performed here [S06].

Web and native parity means same authorized task, approval, listing review, connections, settings/billing and voice outcomes adapted to device; dense admin workflows may use focused mobile drill-down but all eight sections remain discoverable by role. Cached data labelled offline/stale; drafts may save locally under secure storage, protected writes never queue secretly. API-driven task continues if app closes. Notification payload contains opaque resource reference and generic text; reopening reauthenticates and reloads current state.

Telegram DM/group/channel and eligible WhatsApp Business use separate identity/source bindings. Outbound business messages require approved recipient/channel consent and current provider messaging/template rules. Supplier groups never receive customer margin, private approvals or keys. Provisioning WhatsApp numbers/accounts/templates and sending messages are not authorized by planning. If WhatsApp eligibility absent, show planned/unavailable with reason while preserving the I04 requirement and fallback web/Telegram flow. No scraping personal WhatsApp sessions.

Voice contract: explicit microphone consent, ephemeral session, visible listening/speaking/processing/error state, captions/transcript controls, Hindi/Hinglish/English and Gujarati evaluation, barge-in, mute/end, connection recovery and text fallback. Spoken request may create a draft/task; protected writes require the same exact authenticated visual approval. Interrupted speech does not cancel a business task. Default maximum voice session 15 minutes and route budget cap, with explicit continuation if capacity allows; no unconsented auto top-up. Target p95 end-of-turn to audible reply <=2.5 seconds excluding declared long tool work, barge-in audio stop <=300ms on reference network; targets unmeasured. Provider transport chosen by evidence: WebRTC preferred where ephemeral-session capability is proven, otherwise approved streaming transport with equivalent safety. Transcript accuracy evaluated for SKU/number/currency errors; uncertain critical tokens require clarification, never guessed orders/prices.

### 11. Visual and interaction implementation contract

Preserve every approved page/navigation/state in Part II. Desktop >=1200px full sidebar; 768–1199px collapsible/drawer; below768px single product-specific bottom nav. Validate at 360/390/768/1280/1440 widths and 200% text zoom; critical flows also 320 CSS-pixel reflow. Marketing max content width1280px, chat reading width760px, desktop sidebar240px/collapsed72px, optional inspector360px only if workspace retains usable reading width. Mobile inspector becomes a focused route; composer remains above soft keyboard. Listing uses accessible tables, stable selection, summary counts and sequential phone review; no second bottom bar.

| Semantic token | Light | Dark | Contract |
|---|---|---|---|
| Canvas / surface | #F7F8F5 / #FFFFFF | #101714 / #19251E | Quiet surfaces, no inversion shortcut |
| Primary text | #14231C | #E7EFE9 | 15.31:1 on light canvas; 15.52:1 on dark canvas |
| Secondary text | #647268 | #AAB8AE | 5.06:1 on white, 4.75:1 light canvas; 7.68:1 dark surface |
| Primary action | #0B6E4F with white text | #6BDBAE with #101714 text | Light button pair6.25:1; dark text pair requires per-component audit |
| Decorative border | #DFE6DF | #34483B | Not sufficient alone to identify interactive control boundaries |
| Control boundary / focus | #687C6F / #0B6E4F | #AAB8AE / #6BDBAE | Boundary4.47:1 white/4.19:1 canvas; focus shape visible beyond color |
| Error / warning text | #B42318 / #8A4B00 on white | #FFB4AB / #FFD180 on dark surface | Light pairs6.57:1/6.80:1; icon+text, dark pair audit required |
| Brand peach | #F2A184 with #14231C text | Same brand accent, dark text | Pair7.93:1; decorative accent, never sole warning/error distinction |

Values are calculated sRGB contrast, rounded to two decimals, not rendered WCAG conformance. Avoid using #687C6F as normal-size body text on white:4.47:1 misses4.5. Disabled, selected, focus, hover, error backgrounds and chart pairs need independent tests. Preserve light/dark parity and reduced motion. Font candidates remain Instrument Sans, Geist/Geist Mono and Noto Devanagari/Gujarati; source actual licensed files with license notices, self-host where allowed and test weight/script shaping. No claim that candidate fonts were downloaded or rendered.

Component contract includes navigation/search, native semantic fields, wizard saved progress, table selection, evidence/provenance cards, streaming messages, compact briefs, diff approval, image grouping/duplicate compare, task timeline, voice controls and incident inspector. Minimum standard control hit area44px; denser table controls retain accessible hit target and keyboard. Motion hover160ms/panel220ms, no decorative page delay; reduced motion removes nonessential motion/blink. Mascot must use authentic idle/blink/talking/working/success/concern assets at small scale; no giant center bot, static 22-team dashboard or pretending a bouncing PNG is a real blink.

**Visual proof backlog:** actual English/Hindi/Gujarati specimens, homepage plus both product pages, Chief AI empty/active/approval, both MCP wizards, bulk grouping/review/publishing, admin registry/review/incident, mobile equivalents and all critical error/unknown states in both themes. Require screenshots, keyboard/screen-reader review and source-to-token checks after authorized UI work. This specification is not a rendered mockup approval or visual completion claim.

### 12. Security, data governance and operational targets

Data defaults below are engineering planning settings, not approved legal terms. Stricter provider, customer contract or jurisdiction requirement wins; DEP-08 must resolve exact production schedule and DPA/subprocessors before public promises. Do not use customer data to train generalized models without separate consent. Bind model route region/purpose; support export/deletion across DB, objects, vectors, caches and derived facts.

| Data class | Planning default | Required lifecycle |
|---|---|---|
| Raw voice audio | No retention by default; transient streaming | If recording requested, separate explicit opt-in/time limit, provider policy disclosed |
| Voice transcript / chat | 90 days configurable per org | Personal thread ACL; delete/export capability and derived-memory handling |
| Supplier source media | 30 days after processing unless retained as catalog asset | Approved product images become governed catalog assets; rights/source provenance retained |
| Orders/customer PII cache | Avoid unless necessary; <=30 days or stricter provider rule | Field minimization, restricted access, deletion when business purpose ends |
| Operational traces | 30 days redacted | Never raw tokens/full supplier documents or unnecessary PII |
| Catalog/business records | While account active; export then deletion workflow on termination | Tombstone keys/lineage only where lawful/necessary; no hidden permanent content copy |
| Audit/security evidence | 365 days without unnecessary content | Controlled access; legal hold exceptions purpose-scoped and reviewed |
| Invoices/tax records | Legally validated retention schedule | Do not infer a tax jurisdiction or numeric statutory duration |
| Backups | 35-day rolling target, encrypted | Deletion tombstone replay on restore; expiry documented; no claim of instant deletion from backups |

Threat requirements: server-side auth on every resource/action; CSRF/session protection; strict redirect/CORS/origin policy; PKCE/issuer/resource audience validation; OAuth token separation; vault rotation; constant secret redaction; per-tenant account binding; SSRF defenses for admin endpoint discovery as well as supplier media; DNS/private-network/rebinding checks and egress allowlist; MIME/AV/zip-bomb/sandbox handling; prompt injection and tool-result isolation; sanitized rendering/CSV export; payment signature/replay protection; scoped support/break-glass audit; rate/cost exhaustion defenses; backup theft mitigation. Tool discovery/schema text is untrusted until reviewed. New tools cannot auto-publish.

| Operational measure | Planning target, not SLA | Verification |
|---|---|---|
| API and read availability | 99.9% monthly own-service target; provider outages reported separately | Synthetic critical-path checks and observed error budget |
| Interactive API latency | p95<=500ms excluding provider/LLM/durable waiting | Named load profile and server span measurements |
| Chat start | p95 first useful status<=2s, token latency separately measured | Actual route and network, no fake streaming progress |
| Local durable event acceptance | p95<=2s before ack on reference load | DB/outbox/inbox durability test and crash proof |
| Recovery point / restore | RPO<=15min, RTO<=4h for primary data/workflow recovery | Scheduled real restore drill, not backup-success log |
| SEV1 response | Internal acknowledge<=15min during defined staffed/on-call coverage | On-call ownership and alert test; no public24×7 support guarantee |
| Kill switch | New dispatch denied immediately at authoritative recheck; target propagation<=5s | Race/load test; report in-flight effects explicitly |

Reference load for initial validation:100 active orgs,50 simultaneous chat streams,10,000 task events/hour,20 simultaneous200-item catalog batches; provider/model calls still respect upstream quotas. These are test profiles, not claims of production capacity. Scale up only after evidence; Scale plan custom limits explicit. Monitor queue lag, projection lag, failed auth, missing receipts, stale data, provider limits, cost drift and deletion backlog. Alerts correlate incident/task/source/tenant without content leakage.

Runbooks required: uncertain marketplace effect, provider outage, OAuth revoke, cross-tenant suspicion, runaway cost, payment replay/reconcile, lost webhook intake, worker migration/restart, restore/deletion replay, compromised secret, mobile signing/update failure. Each has detection, containment, permitted evidence, reversible recovery, verification and customer impact statement. Incident resolution distinguishes service recovery from backlog/external effect reconciliation.

### 13. External dependency register and documentary evidence

Evidence levels: **D**=primary documentation reviewed; **S**=sandbox/device proof; **P**=authorized production proof. Only D is available in this planning session. A documented operation is not a published BotsTeam tool. All tested/live cells remain **NOT RUN / NOT VERIFIED**. Sources checked18-Oct-2026 IST. Exact URLs/version context are listed in §16.

| Gate | Owner | Documentary finding | Evidence still required / hold rule |
|---|---|---|---|
| DEP-01 Runtime/version compatibility | Tech Lead | assistant-ui supports backend runtimes; Mastra and Temporal have workflow facilities [S03,S04,S02] | Pin Node/Next/React/assistant-ui/Mastra/Temporal/SDK/DB packages in lockfile after read-only audit and authorized compatibility probe. Verify stream, tool UI, native worker dependency and old-job replay on Windows. No guessed latest pins. |
| DEP-02 Marketplace operations | Integrations Lead | Amazon supports listing APIs/product-type-dependent coverage; bulk uses JSON listings feed [S01]. Flipkart docs describe auth and listing APIs [S07] | Actual developer/seller grants, per-country/product-type create/update/variation/fees/order/returns operations, errors/throttles and read-back. Ads separate developer/account authorization. No operation marked Live from docs. |
| DEP-03 MCP OAuth/client support | Security + Integrations | Current docs expose2026-07-28 transport/auth; earlier profile differs [S08] | Protocol/auth server adapter conformance and real named/versioned client matrix, token audience/issuer/PKCE/revoke tests. Auth framework login alone insufficient. |
| DEP-04 Windows/Android | Client Lead | Tauri lists Windows and Android prerequisites [S06]; Temporal CLI has Windows binary [S02] | Actual Tauri UI/auth/deep-link/push/audio/signing, TypeScript worker/test environment and native plugin proof without Docker/WSL. No assumption CLI support proves SDK dependency parity. |
| DEP-05 Telegram/WhatsApp | Channel Lead | Bot API exposes media groups and bounded update retention [S05] | Exact source rights, privacy mode, files/rate limits/webhook restart/late album tests; WhatsApp eligibility/current templates/window/price/consent proof. No WhatsApp account inspected. |
| DEP-06 Models/voice/economics | AI + FinOps | No actual chosen provider/model performance or prices verified | Capability/region/retention evidence; representative workload benchmark, voice numbers/SKUs/languages/budgets. Unit quantities remain unpublished. |
| DEP-07 Payment/shared-slot contracts | Billing Lead | No payment processor or account capability verified | USD+INR contracts, USD addons for INR plans, tax quote/invoices, proration/renew/refund replay, credit capacity proofs and benchmarked packaging. No checkout activation. |
| DEP-08 Privacy/legal/hosting | Security + business/legal owner | No jurisdiction/residency/DPA/subprocessor commitment established | Approved retention/legal terms, provider policies, operating entity/tax eligibility, hosting region/backup/provider egress. Technical settings do not assert compliance. |
| DEP-09 Visual/accessibility | Design + QA | Selected color-pair arithmetic checked; no specimens rendered | Licensed files, mascot assets, responsive/light-dark proofs, WCAG2.2AA critical journeys and native device review. |
| DEP-10 Reliability/production | Platform + QA | No current repository, deployment or real restore tested | Source audit, SLO load/restore/canary/kill-switch/security evidence, runbooks, staffing and explicit deployment authority. |

**Proposed operation matrix:** `published_tool_id` is deliberately `unassigned` until actual registry/tool discovery and security review; below IDs are internal specification capability keys, not claims about existing tool names. Every row requires exact API scope, schema/version, country, account, category, test trace, last-checked and release state before publication.

| Capability key | Target | Direction and candidate interface | Scope/limits and required proof | Current release state |
|---|---|---|---|---|
| AMZ-CATALOG | Amazon US/CA/MX/IN separately | Read Catalog Items and seller listings | Actual ASIN/SKU visibility, catalog vs seller contribution distinction, tenant/account scoping | D only; unassigned tool |
| AMZ-SCHEMA | Each Amazon marketplace/product type | Read Product Type Definitions/restrictions | Schema locale, category/brand/GTIN rights, seller-specific mandatory facts | D only; unassigned tool |
| AMZ-LIST-SINGLE | Each marketplace/product type | Write Listings Items create/partial update | Merchant/vendor/store support varies; full update risks deletion of omitted fields; exact diff/preflight/approval/receipt | D only; unassigned tool |
| AMZ-LIST-BULK | Each eligible Amazon feed scope | Write JSON_LISTINGS_FEED plus result read | Feed availability/quota/item errors/parent-child dependencies, no old flat-file assumption | D only; unassigned tool |
| AMZ-LIST-VERIFY | Each target seller SKU | Read listings/issues/status and available external observation | ACK vs accepted vs active/suppressed; do not assume retail visibility from submission | D only; unassigned tool |
| AMZ-INVENTORY | US/CA/MX/IN separately | Read inventory/reports; eligible stock updates separate | FBA vs merchant distinction, freshness, report async lifecycle, no stock guessing | Unverified scope; no Live claim |
| AMZ-ORDERS-RETURNS | US/CA/MX/IN separately | Read eligible orders/fulfillment/return sources; write supported operations separately | App roles/PII restricted access, dataset completeness, action eligibility | Unverified scope; no Live claim |
| AMZ-FEES-FINANCE | US/CA/MX/IN separately | Read fees/finances/reports where available | Actual vs estimated fees, settlement reconciliation, no payout writes | Unverified scope; no Live claim |
| AMZ-ADS | Separate Ads API/profile/region | Read campaigns/reports; approved bounded changes if supported | Ads approval/account scopes and spend ceilings; never infer from SP-API token | Unverified; separate gate |
| FK-LISTING | Flipkart IN | Read listing; create/update stock/price/attributes per current API | Developer/partner account auth, category creation vs existing product constraints, inactive state, batch behavior | D only; unassigned tool |
| FK-ORDERS-RETURNS | Flipkart IN | Read/eligible actions via Seller API | Exact seller permissions, PII, fulfillment/return action availability | Unverified scope; no Live claim |
| GENERAL-CRM/OFFICE/SUPPORT | Each approved business integration | Read/draft/controlled dispatch | Adapter-specific OAuth, recipient permissions, eligible operation matrix; no arbitrary endpoints | Unverified; customer manual/upload fallback labelled |

Amazon US/CA/MX use North America endpoint; India uses Europe endpoint according to endpoint docs [S10]. Store marketplace ID explicitly and verify live authorization per region; seller marketplace count does not equal OAuth token count. Country coverage for one operation never implies all other operations supported.

**MCP client matrix to populate after authorization:** named client + edition/version/OS + tested date + protocol profile + transport + OAuth registration/discovery mechanism + resource/audience/issuer checks + tool discovery + safe read + approval pending/poll + reconnect/revoke + result/proof. Candidate targets are customer-selected compatible clients; none is claimed compatible today. For2026 profile, use per-request capability/version metadata and matching Streamable HTTP binding; older profiles use their own initialize/session behavior. Provide protected-resource metadata, authorization discovery, scoped token validation, exact redirects and PKCE; no provider token passthrough. OAuth client metadata fetches need SSRF controls; older dynamic registration if supported is restricted and validated. Pin a supported SDK/spec profile only after DEP-03, rather than copying obsolete protocol assumptions.

**Vendor decisions not blocking specification:** Adapter interfaces, typed failures, grants and durable workflows can be implemented in non-production after code authorization with clearly labelled fixtures. Release of affected capability remains blocked until S/P evidence. Do not substitute mocks for required live results; a blocked capability cannot be counted complete at integrated GA.

### 14. Engineering work packages and acceptance ownership

This is dependency sequencing for the entire96-module product, not a smaller release scope. No work package is started. After explicit coding authorization, start with a read-only repository/environment/assets audit, then pin compatibility and publish machine-readable schemas before implementation. Proposed paths are not mandates to rewrite reusable code blindly.

**Global implementation rule:** write behavioral/negative tests that pin the contracts, implement, run targeted checks, inspect evidence, review and commit coherent changes. Add no installation, deployment or external write merely because it appears in this plan. Each package ends with a separately reviewable integration proof; the module acceptance check `AC-<module ID>` covers its complete Part II requirement and universal module baseline, in addition to mapped master scenarios.

| Package | Scope/outputs and proposed owner paths | Dependencies | Required checkable exit |
|---|---|---|---|
| W00 Audit/compatibility | Tech Lead: existing repo map, candidate versions/licenses, DEP-01/DEP-03/DEP-04 probes, schema registry in `packages/contracts` | Code authorization for probes; source read-only audit first | Exact matrix/version lock, stream→typed tool→durable wait/resume, Windows process restart; unsupported branch recorded |
| W01 Trust foundation | Security/API: identity/org/team/roles/session, vault refs, tenant ACL/RLS, policy simulator in `packages/policy`,`packages/data`,`services/api` | W00 | T01–04,T19,T41–43; API/search/object/memory negative isolation; last-owner/session/revoke tests |
| W02 Billing/entitlements | Billing: versioned price book, shared slots, processor adapter, usage reservations and UI | W01,DEP-06,DEP-07 for paid proof | T05–06,T30–34,T39; duplicates/out-of-order webhooks, mixed subscriptions and no double slot fee; concurrent cap reservation |
| W03 Governed registries/admin | Platform: eight-section admin, providers/models/tools/templates/skills, eval/review/publish/revoke | W01 | T35–38; customer denied registry access; untested resource not published; independent sensitive review |
| W04 Gateway/connectors | Integrations: scoped consent, seller discovery, gateway/connector adapters/client setup, read/write/reconcile | W01–03,DEP-02,DEP-03 | T07–09,T19–22,T43,T45; actual read + protected write + unknown-effect test, per verified operation |
| W05 Durable AI/work/memory | AI/workflow: Mastra activities, Temporal jobs/schedules, stream events, dynamic staffing, proactivity/quality | W01,W03; W04 for real sources | T10–18,T20–22,T44–45,T48; restart pending approval, bounded delegation, source-backed brief and task verification |
| W06 Catalog/ecommerce | Commerce: canonical products/offers/variants/listings, SEO/pricing/inventory/ads/finance/returns/cross-channel | W01,W04–05 | T23–26,T48 plus AC-D01–D09; Ads and finance permission negatives; source freshness and no invented fees |
| W07 Intake/listing automation | Catalog/channel: source identity, media/grouping/dedup, six-destination UI, batches/approvals/publishing | W04–06,DEP-05 | T49–60 and all24LA UX; races, late album, unknown write, subset approval and existing inactive SKU protection |
| W08 General business packs | Business: CRM/marketing/support/office/read-only finance and industry packs, manual/source adapters plus approved connector tools | W04–05 | AC-D10–D15 each with actual complete persona flow and unsupported-dispatch hold; T19–22,T27,T48 |
| W09 Customer/marketing UX | Product/design: nine-section site, public pages, hybrid onboarding, all customer destinations/settings/help/search | W01–07 contracts; design can proceed alongside service implementation after code auth | T01,T08,T10,T15–17,T29,T46,T48; all114UX across owners; no inert placeholder CTA |
| W10 Apps/channels/voice | Clients: Windows/Android Tauri, Telegram/eligible WhatsApp, voice, notification and app signing interfaces | W00 native proof,W01,W04–05,W09,DEP-04–06 | T27–29 and AC-I01–I06; actual device auth/review/voice, interrupted app and stale deep link |
| W11 Operational acceptance | Platform/QA: traces, security/evals/load, restore, safe release/rollback, incident/support/privacy runbooks | Continuous W01 onward; integrated gate allW00–10 | T40–48, all96AC and174master/UX evidence; DEP-01–10 applicable proofs; no unverified full-completion claim |

**Execution dependency choices:** W02 and W03 can proceed independently after W01; W05 on approved fixtures while W04 integration matures; W06 and W08 parallel after common API/AI contracts; W09 designs and component work align with contract owners; W10 native feasibility precedes assuming shared UI parity. W11 runs continuously. Coordination does not require spawning agents; execution method is not selected or authorized by this document.

**Effort:** No credible schedule is derivable from a handoff without code audit, actual team and provider approvals. After W00, estimate each package with optimistic/likely/pessimistic person-days based on module AC and connector proof count, identify staffed capacity, sum serial critical path and report external approval lead time separately. Reuse only verified code/assets; historical test counts do not discount work automatically. No invented release date, headcount commitment or infrastructure spend.

### 15. Quality gates, evidence and document audit

Each module requires AC-ID evidence for full behavior, persistence, isolation/policy, product rights, failure/recovery/unknown states, telemetry/cost, accessibility and actual connector proof where relevant. Master T01–T60 and114UX remain exactly as provided in Part II; Part III links all96 modules to packages/contracts/scenarios. Master scenarios are not exhaustive: AC-D07 Ads, AC-D08 settlement reconciliation and AC-D10–D15 business flows explicitly fill breadth beyond broad T23–T26 categories.

Evidence record: test/scenario and module IDs, spec revision, source/test fixture provenance, environment/version/date, principal/org/role/slot, setup, action, expected assertions, observed result, provider receipt or labelled fixture, trace/artifact references, negative case, verdict, reviewer. Vocabulary: planned, implemented-unverified, fixture-passed, sandbox-passed, authorized-production-passed, failed, blocked. Never relabel fixture pass as live operation.

Cross-cutting failure fixtures: OAuth wrong issuer/state/seller; org switch during upload/stream; stale/mutated/subset/replayed approval; concurrent slot/cap reservation; webhook duplicate/out-of-order; supplier malicious instruction/zip bomb/forged rate; same SKU races/forward duplicates/late albums; parent child partial failure; commit-before-receipt crash; revoked consent mid-batch; provider-visible status unavailable; mobile background/offline approval; Gujarati voice numeric ambiguity; old-version worker replay; restore after deletion.

Release gates: (1) W00 compatibility/version proof; (2) tenant/policy/secret/billing trust; (3) real external MCP first value; (4) Chief AI durable/source-backed approved task; (5) Telegram single+bulk correctness; (6) general business packs and Windows/Android/voice/channel breadth; (7) security/visual/accessibility/economics/restore/legal+operational readiness. All frozen scope remains required for full integrated completion. A legally/provider-blocked operation must be reported as a release blocker and addressed explicitly; it cannot disappear from the scope list.

Document validation performed separately from product testing: source-manifest integrity; unique96/60/114 record counts and exact preserved text; module coverage table one row per96 IDs; reference resolution for W/G/S IDs; source chapter hashes; no app files/repository modifications, no package installation or deployment. Product test run count remains zero.

### 16. Primary documentation reviewed

These sources support the limited documentary facts in §13, not successful BotsTeam integrations. All checked18-Oct-2026 IST; recheck versions at implementation. Public-source summaries are intentionally brief; contracts elsewhere are BotsTeam design decisions.

| Ref | Primary source | What was established |
|---|---|---|
| S01 | https://developer-docs.amazon/sp-api/docs/listings-items-api | Listings Items offers read/create/partial update and preview flows; product-type/store coverage varies; JSON_LISTINGS_FEED is the bulk counterpart. Static sandbox presence is not actual seller proof. |
| S02 | https://docs.temporal.io/develop/typescript/set-up-your-local-typescript and https://docs.temporal.io/cli | Documentation describes TypeScript setup, Windows CLI downloads and embedded local development server. Native SDK/runtime/test compatibility on the owner's host remains a probe. Default in-memory dev server is not crash-persistent production infrastructure. |
| S03 | https://mastra.ai/docs/workflows/overview | Mastra documents workflow facilities; BotsTeam deliberately assigns durable orchestration to Temporal to avoid dual ownership. |
| S04 | https://www.assistant-ui.com/docs | Runtime adapters connect presentation to backend. Exact stream/tool UI integration still requires versioned proof. |
| S05 | https://core.telegram.org/bots/api | Bot updates have limited retention and media groups expose IDs. Rights, downloads, grouping completeness and outage recovery require actual source tests. |
| S06 | https://v2.tauri.app/start/prerequisites/ | Windows and Android development have platform toolchain prerequisites; signing, plugins, voice and app behavior are unverified. |
| S07 | https://seller.flipkart.com/api-docs/listing-api-docs/authTut.html and https://seller.flipkart.com/api-docs/listing-api-docs/LMAPIOverview.html | Flipkart documents authorization-code/client-credential examples and listing operations. Current partner/customer eligibility and exact schemas are not established by these examples. |
| S08 | https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization and https://modelcontextprotocol.io/specification/2026-07-28/basic/transports | Current revision documents HTTP auth and per-request protocol/capability metadata with older-profile compatibility considerations. Real clients need version-specific proof. Older2025-06-18 auth page also reviewed; it is not silently treated as latest. |
| S09 | https://www.postgresql.org/docs/current/ddl-rowsecurity.html | Row policies apply to ordinary roles; privileged/owner bypass needs deliberate role design. RLS is one defense, not all tenant authorization. |
| S10 | https://developer-docs.amazon/sp-api/lang-en_EN/docs/sp-api-endpoints | Search index returned North America/Europe regional mapping; direct fetch returned403. Region mapping is documentary evidence with that limitation; validate exact endpoint/marketplace pairing during DEP-02. |
| S11 | https://better-auth.com/docs/plugins/oauth-provider | An OAuth Provider plugin is documented with PKCE/resource-bound access and protected-resource metadata integration. Immediate revocation still requires checking current authorization, not JWT signature alone. |
| S12 | https://v2.tauri.app/start/frontend/nextjs/ | Tauri documents a static-export frontend approach for Next.js; hosted server functions remain outside the native bundle. |

No external seller account, payment account, private repo, customer client session, WhatsApp number or production endpoint was exercised. No actual provider cost, latency, margin, compatibility or legal status is asserted.

### 17. Minimum business-pack outcomes and payload constraints

These requirements make broad modules executable without inventing a live connector. They supplement, rather than replace, the full module register and central policy requirements.

| Acceptance | Concrete flow and assertions | Integration boundary |
|---|---|---|
| AC-D07 Advertising | Import authorized account/profile campaign report; normalize dates/currency/spend/sales/attribution window; distinguish estimated from reported metrics; identify source-backed wasted spend; draft an exact bounded campaign/bid change; approval/recheck/verified result where supported | Separate Ads authorization; absent write capability blocks dispatch but not report/draft; never claim ad impact without later comparable observation |
| AC-D08 Settlements | Ingest settlement report, reconcile order/refund/fee entries with provider references and currency; flag missing/duplicate entries; expose estimated versus reconciled profit; export evidence-backed report | No transfer/payout write; missing cost or unallocated charge remains visible uncertainty |
| AC-D10 Sales & CRM | Import approved CRM data or validated CSV; deduplicate customer/lead identity with review of ambiguous matches; create lead and pipeline-stage draft; assign follow-up task; authorized CRM update uses exact record/version and read-back; outreach is a separate approved action | Existing contact data does not imply communication consent; denied connector yields explicit draft/export path |
| AC-D11 Marketing | Capture audience/goal/brand rules; source-grounded campaign/content draft with asset provenance; review target channel/recipients/schedule/budget; publish/send only via approved granted capability; store external receipt and later measured response | No unauthorized bulk sending, scraped private recipient list or invented conversion/ROI |
| AC-D12 Business Support | Authorized incoming case maps to correct customer/order; PII redacted by role; retrieve dated policy/order facts; draft response; approved send creates one receipt; escalate missing facts, refund or financial request | Case lifecycle and outbound permission are independent; refund execution remains financially blocked by default |
| AC-D13 Office & Productivity | Read authorized calendar/email/document context; identify meeting/document and timezone exactly; prepare event/message/document edit with participants and diff; check current conflict/version; exact authenticated approval; safe dispatch and verified resulting resource | Explicit recipients and shared-document ACL; no invitations from ambiguous identity or accidental disclosure |
| AC-D14 Finance Analysis | Import/read source statements with currency/period/tax basis; reconcile and distinguish actual/estimated totals; identify anomaly with traceable input rows; generate read-only report | No tax filing, bank transfer, payout or autonomous purchase; legal/tax interpretation outside validated scope flagged |
| AC-D15 Industry Templates | For each of wholesale, manufacturing, agencies and services, instantiate confirmed profile/goals and appropriate approved role/skill; run one actual source-backed workflow: supplier quote comparison, stock/order exception, client campaign summary, or appointment follow-up respectively; show sources and scheduled next action | Same canonical identity/policy/work/approval backbone; reusable template alone or blank menu does not pass |

**Common typed values:** identifiers are UUID strings internally and opaque exact provider strings externally; revisions are positive integers; timestamps ISO8601 UTC; business timezone an IANA identifier; quantities decimal strings with explicit unit; money integer minor units plus ISO currency; confidence decimal 0–1 with factuality independent; checksums SHA256 lowercase hex; ACL scope enum organization/role/resource/personal; factuality enum source/confirmed/inferred/missing; command and event schema versions positive integers with incompatible majors rejected.

Draft schema requires product/variant/source revision references, target slot, operation enum create/update, field mask, category/schema revision/hash, field provenance, image references, seller SKU, currency/pricing inputs and issues. Blocking issue fields are code, field path, source/evidence, severity, safe remedy and validation timestamp. Missing required facts cannot be represented by arbitrary empty strings to evade validation. Update payload omitted fields remain unchanged unless explicit deletion is in the reviewed field mask; provider full-replace operations need a complete preflight snapshot and separate diff.

Every critical object must have a corresponding authorized read, audit history and allowed-action list; clients must never infer allowed transitions from a visible button. Pagination uses stable opaque cursors and deterministic sorting. Bulk manifest records the full selected membership, targets and revisions, even if the visible table is filtered or virtualized. Validation schema/provider receipt/source references must remain resolvable under retention rules or be explicitly tombstoned rather than silently replaced.

### 18. Namespace correction and legacy aliases (audit F01)

Frozen Super Admin module IDs remain `G01`–`G08`. External evidence gates are exclusively `DEP-01`–`DEP-10` throughout current planning contracts and work packages. Use typed references in future trackers: module_id, acceptance_id, dependency_gate_id, work_package_id and ux_id. A bare G identifier always means a module in this revision; never infer a gate from that bare value. Historical source material and v1.1 remain unchanged for provenance.

This is the single migration alias index. Each old identifier below means **only its proof-gate use in v1.1 Part I**, not its frozen module use. Import tools must inspect the original reference context and refuse ambiguous legacy entries rather than perform a global G-to-DEP substitution.

| Legacy proof-gate reference in v1.1 Part I | Current evidence gate | Frozen module identifier unaffected |
|---|---|---|
| G01 (runtime proof) | DEP-01 | G01 Customers |
| G02 (marketplace proof) | DEP-02 | G02 AI Providers & Models |
| G03 (MCP interoperability proof) | DEP-03 | G03 MCP Servers & Tool Registry |
| G04 (native-device proof) | DEP-04 | G04 AI Staff & Skills Governance |
| G05 (channel proof) | DEP-05 | G05 Subscriptions & Billing |
| G06 (AI/voice/economics proof) | DEP-06 | G06 Operations |
| G07 (payments proof) | DEP-07 | G07 Security & Audit |
| G08 (privacy/legal/hosting proof) | DEP-08 | G08 Incidents & Recovery |
| G09 (visual proof) | DEP-09 | No frozen G09 module |
| G10 (operational proof) | DEP-10 | No frozen G10 module |

### 19. Approval serialization and tool replay profile

**Selected contract:** `BT-APPROVAL-JCS-1`, using RFC8785 JCS for canonical JSON, UTF-8 bytes and SHA-256 lowercase hex. RFC8785 defines deterministic serialization/property ordering and preserves Unicode strings without normalization. Reject duplicate keys, invalid Unicode and non-finite values. Preserve array order; sort manifest membership by stable item ID before freezing. Monetary/revision integers must be within the interoperable safe-integer range; arbitrary-precision quantities/cost scales use schema-defined decimal strings. Reject out-of-range values rather than round. Exact lexical/Unicode field content is frozen after source normalization and review; no serializer may normalize or trim it afterward. These choices fix BotsTeam interoperability, not a claim of tested implementations. [S13]

The signed-by-policy snapshot includes `digest_profile`, `intent_schema_version`, immutable intent/manifest IDs, tool ID/version, tool input schema hash, connector version, tenant/target, sources, exact payload, bounds, expiry and expected provider state. The digest field itself is excluded from its input. No consumer fills absent fields/defaults or converts null to absence after review. All participating services consume the persisted snapshot rather than reconstructing it independently from mutable drafts.

**Replay rules:** execution and reconciliation stay bound to the approved tool/schema/connector versions and the original logical effect key. Restart uses the same snapshot and execution journal. A newer tool is never substituted under an old approval merely because its name matches. If the approved version is unavailable or revoked, hold the action. Migration creates a new validated intent and requires fresh approval or an explicitly applicable, currently valid bounded policy. Successful/uncertain effects still reconcile before any further write; a changed version cannot reset idempotency.

**Contract proof required under W00/W01/W04:** golden byte/hash vectors shared by every digest producer/verifier; nested object key order; multilingual strings/combining sequences; escaped Unicode; array permutation; decimal strings and safe-integer bounds; duplicate-key/invalid input rejection; missing-versus-null; payload mutation; old tool version disabled during approval wait; restart and commit-before-receipt replay. These are future tests, **NOT RUN**. They add verification detail to C12/C13/B07/H09, not new functional modules or founder decisions.

**S13:** [RFC8785 JSON Canonicalization Scheme](https://www.rfc-editor.org/rfc/rfc8785), primary documentation reviewed18-Oct-2026 IST. Source supports serialization properties only; no application compatibility was exercised.

## Part II — Preserved approved baseline

The following chapters reproduce the supplied source exactly in content. Former provisional/open technical phrases are resolved only by explicit Part I decisions; frozen module/UX/test requirements remain intact. No archive or historical PRD is imported as current authority.


---

### Baseline source: 01_MASTER_PRODUCT_SPEC.md

# BotsTeam 2.0 — Unified Master Product Requirements Specification
**Baseline:** Decisions 1, 2A–2H, 3A.1–3A.7 and delegated remaining routine planning decisions, as of 18 October 2026. **Scope freeze:** 96 modules / 60 master E2E scenarios. **No implementation authorization.**

## Product mission
BotsTeam, `botsteam.in`, tagline **Your AI staff — 24×7**, is an integrated AI-powered operating platform for businesses. Customers can (i) subscribe to approved hosted MCP tools to connect their own compatible AI clients to business accounts, and/or (ii) subscribe to proactive BotsTeam AI Staff, guided by one Chief AI that understands goals, observes authorized data, plans and delegates, proposes corrective actions, executes only within policy, verifies outcomes and follows up.

### Nonnegotiable product identity
- **Not a static 22-avatar team.** Chief AI dynamically activates approved specialists only when useful and within staffing/cost limits. One primary assistant-facing chat, multiple organized conversation topics, agents appear as supporting work not required chatrooms.
- **Not an Amazon-only app.** Architecture general-business, ecommerce-first. Amazon US/CA/MX/IN and Flipkart prioritized, cross-channel expansion via admin-approved capabilities.
- **Not a chatbot-only wrapper.** Durable background/event-based workflows, evidence-based proactive opportunities, policies, approvals, actual business tools and verified results are mandatory.
- **Not an uncontrolled autonomous agent.** All powerful actions pass central authorization. Finance writes default blocked; high-risk and unknown actions require explicit approval or block.
- **Not fake enterprise SaaS.** Real account tests, published tool catalog, accurate states, actual billing and support/operations are required before release.
- Full end-state remains integrated. Engineering phases may sequence dependencies, never silently cut approved modules.

## Persona outcomes
| Persona | Job to be done | First verified value |
|---|---|---|
| Solo Amazon/Flipkart seller | Diagnose inventory/listings, process supplier catalog, approve actions | Valid read-only account assessment or genuine listing draft |
| Multi-marketplace seller | Multiple accounts/regions/teams and controlled bulk operations | Accurate cross-account scoped data and status |
| Wholesale/manufacturing/service business | Use governed integrations, goals and specialist workflows | Supported domain-specific source-backed task |
| MCP-only AI power user | Connect compatible own AI application to approved tools | Authenticated tool discovery + permitted real read test |
| Business team approver | Review exact consequential changes | Accurate before/after and attributable approval history |
| Platform administrator | Operate controlled model/MCP/staff/billing infrastructure | Safe publish, diagnose and recover flows with audit |

## Commercial model
Hosted MCP: **USD 9/month**, includes **one seller-marketplace slot**; **USD 5/month** each additional slot. Proactive AI Staff: **INR 4,999/month Business**, **INR 14,999/month Growth**, **Scale custom**; optional **INR 9,999 assisted setup**. Products have separate entitlements; authorized connection resources may be reused without duplicate slot charges. No surprise overage. Quantitative AWU/weighted-MCP quotas are unverified commercial parameters until measured workload benchmarks pass. Taxes and supported jurisdiction need verified price book.

## Unified architecture, differentiated UX
Public marketing site → shared signup/organization/team/billing → contextual AI Staff and/or Hosted MCP workspaces, separate privileged 8-section Super Admin. Customers never register arbitrary tool servers or model providers. Admin-only managed registries with release lifecycle.

### Chief AI UX
Conversation-first home with **compact proactive brief** (Option A approved), persistent threads, structured reports/tool/status/approval cards; Work (active/scheduled/history), Approvals, Insights, Business Tools, Connections, AI Staff. Provenance-aware business memory; precise status, followups and cross-device continuity.

### Hosted MCP UX
Guided business seller connection wizard separately from external AI client authorization wizard; provider OAuth identity and marketplace scoping; entitlement slot check; tool grants; real client read-test; Overview, Integrations, AI Clients, Tools & Access, Activity & Usage, billing shared settings.

### Telegram single/bulk UX
Authorized supplier messages/photos/albums/files, source/supplier mapping, AI extraction with per-field provenance, Master Product Catalog canonical product/variation/supplier offer/marketplace listing, three-layer duplicate checks, single draft editor, dense bulk workbench, Review Queue, batch approval default, bounded optional Full Autopilot, posting and actual provider verification. Six internal destinations: Catalog Inbox, Review Queue, Bulk Batches, Product Catalog, Publishing, Automation.

### Super Admin
Exactly 8 top-level: Customers, AI Providers & Models, MCP Servers & Tools, AI Staff & Skills Governance, Subscriptions/Billing, Operations, Security & Audit, Incidents/Recovery. Global Admin Inbox/search/environment utility not an additional section. Privileged separation, change previews, real rollbacks and audited support/incident operations.

## Core business workflow contract
1. Authenticated authorized event/user action arrives; identify org, actor, provider/channel, source and consent.
2. Validate source authenticity, account/marketplace permission, product entitlement, and input/media security.
3. Persist idempotent event and evidence reference; run deterministic checks before costlier AI when suitable.
4. Chief AI generates plan with real data freshness, dependencies and bounded staff/tool budgets.
5. Draft intended actions or reports; retain source/provenance, exact account and target resource.
6. Evaluate central policy. Low-risk permitted work runs under limits; protected writes require exact customer approval or narrowly bounded opt-in policy. Financial/payout writes blocked by default.
7. Execute through governed versioned MCP tool/API adapter, with unique idempotency and timeout handling.
8. Store provider receipt, independently verify status where provider capabilities permit, reconcile uncertain outcomes before retry.
9. Return truthful result/status to conversation, Work, notifications and relevant business workspace; measure outcomes later.

## Product completion criteria
A module is not complete because a form renders or mock API responds. Accept only role/tenant-correct UI + backend operations + persistence + scoped permissions + real connectors or explicitly characterized sandbox + error/empty/unknown states + cost meter + audit/evidence + test coverage + operational support and recovery. Full production GA also needs measured availability/recovery goals, security/privacy review, legal/policy requirements, responsive and accessibility QA, and deployment authority.

## Normative references
- `02_APPROVED_DECISIONS_AND_PRECEDENCE.md` decision authority and overrides.
- `03_FROZEN_96_MODULE_REGISTER.md` exact function IDs.
- UX `04`–`10` detailed screen and visual contracts.
- `11`–`12` security/data/technical and commercial constraints.
- `13`–`15` end-to-end scenarios and explicit test contracts.
- `16`–`17` unverified dependencies and pre-implementation gates.


---

### Baseline source: 02_APPROVED_DECISIONS_AND_PRECEDENCE.md

# Approved Decisions, Precedence, and Audit Trail
**Authority date:** 18 October 2026. Decisions taken by user or self-decided after explicit delegation are marked separately. **No coding authorized.**

## Decision authority rules
1. The user's most recent explicit instruction overrides conflicting older assistant proposals and original PRDs.
2. 18 Oct 2026 frozen 2H (96 modules, 60 scenarios) and frozen 3A.1–3A.7 outrank 11 Oct 2026 architecture drafts and prototype/old code assumptions.
3. User later delegated *routine remaining planning/design/technical decisions*; assistant is authorized to pick and document appropriate defaults **without repeated approvals**. Material cost/compliance/security/scope change remains an escalation.
4. The explicit instruction **DO NOT CODE UNTIL SEPARATE EXPLICIT AUTHORIZATION** has never been revoked and outranks broad planning delegation.
5. Evidence of a historical implementation milestone is neither an approval to edit files nor proof of current production readiness.

## Decision register
| ID | Decision | Status/owner | Specific rule |
|---|---|---|---|
| 1 | Unified platform | User approved | One brand, account, org, team, billing, governance |
| 2A | All-business, ecommerce-first | User approved | Amazon/Flipkart depth; extensible industry packs |
| 2B | Hybrid onboarding | User approved | MCP wizard; AI Staff conversational Chief AI |
| 2C | Customer experience | User approved | End-to-end account/onboarding/first value/workspace |
| 2D | AI workforce | User approved | Dynamic specialists; tiered permissions; proactivity |
| 2E | Hosted MCP | User approved | External clients; single governed tool backend; separate entitlement |
| 2F | Super Admin | User approved | Exactly eight governed sections |
| 2G | Pricing | User approved | MCP USD9 + USD5 slots; AI Staff INR4999/14999/Scale; optional INR9999 setup; unit quantities provisional |
| 2H | Scope freeze | User approved | 96 modules, 60 future E2E scenarios; D16/E10/I06 Telegram amendment |
| 3A.1 | Contextual product nav | User approved Option A | Shared app shell, dedicated product nav |
| 3A.2 | Website IA | User approved | Sitemap, 9-section home, two product pages, pricing, signup |
| 3A.3 | Chief AI IA | User approved Option A | Conversation-first + compact proactive brief, 16 UX criteria |
| 3A.4 | Hosted MCP IA | User approved Option A | Guided wizards + advanced details, 20 UX criteria |
| 3A.5 | Telegram automation IA | User approved Option A | Exception-first six destinations, 24 UX criteria |
| 3A.6 | Super Admin IA | User approved Option A | Unified enterprise command center, 30 UX criteria |
| 3A.7 | Global IA freeze | User approved Option A | Search, notifications, truthful statuses, localization, WCAG target, 24 criteria |
| 3B | Visual system | Assistant self-decided per delegation | Quiet Intelligence, palette, type, spacing, components, motion defaults; needs rendered QA |
| 3C | Mascot & motion direction | Assistant self-decided per delegation | Existing orange robot, small genuine state animation, reduced motion |
| 3D | Screen composition direction | Assistant self-decided per delegation | Marketing editorial; Chief AI chat; MCP guided; bulk listing dense; Admin precise; actual screens not rendered |
| 4A+ | Technical planning | Delegated direction, NOT implementation | Next.js/TS, assistant-ui, Mastra, Temporal, PostgreSQL, official provider SDKs; versions/deployment to validate |

## Superseded historical directions — DO NOT silently restore
- **Agno AgentOS + CopilotKit** was explored in the 11 Oct PRD; later BotsTeam 2.0 selected **Mastra + assistant-ui + Temporal**. Treat Agno/CopilotKit as older proposals, not approved runtime in the current baseline.
- **LiteLLM** appeared in older Master Plan/prototypes. Later provider architecture explicitly moved to official SDKs with admin model routing. Do not reintroduce LiteLLM without a justified new ADR.
- An earlier proposal put **Dashboard** as the first of 8 Super Admin sections. Current eight are **Customers, AI Providers, MCP Servers, Staff & Skills, Subscriptions, Operations, Security & Audit, Incidents**; Operations overview is the landing utility.
- Earlier static 22 AI specialist portraits are brand resources, **not fixed staff roster**. Current Chief AI dynamically manages role instances under limits.
- Earlier 'web first / mobile later' release sequences are historical delivery suggestions, **not removal of approved Windows and Android scope**. Sequence can depend on validated engineering milestones while end-state is complete.
- Earlier target P0/P1 split excluding some capabilities from V1 does not reduce the frozen 96-module BotsTeam 2.0 product scope. All approved features remain end-state requirements.
- Google Cloud, Cloud Run, Agno persistence, Bifrost/Obot, Hatchet, CopilotKit runtime voice: prior *candidate evaluations*, not locked production dependencies.
- Older PRD's slash-command/Action Center navigation was superseded by Chief AI conversation-first and contextual product navigation.

## Delegated design defaults — need QA, not more approval buttons
Quiet Intelligence warm-light base, restrained green/peach; default light and supported dark themes. Proposed colors: background #F7F8F5, surface #FFFFFF, text #14231C, secondary #647268, green #0B6E4F, peach #F2A184, border #DFE6DF, dark background #101714. Candidate typography Instrument Sans display, Geist UI, Geist Mono IDs, Noto Sans for Hindi/Gujarati. 4px spacing, touch-friendly controls around 44px, restrained 8–16px radii, minimal shadows, conversational chat, dense bulk/admin. Real font license/render/contrast and screen QA unverified.

## Known historical local build facts, not current product proof
Previous local experiments referenced Next.js/assistant-ui/Mastra/Temporal, provider migrations, tests and commits on Windows. They may serve as reference assets **only after read-only repo audit**. The old handoff records some milestones but current 2.0 functional freeze was motivated by incomplete implementation; do not assert these historical tests fulfill T01–T60. Local-first development/testing was preferred, and old Windows host reportedly lacked Docker/WSL.

## Change control
Update decision ID, reason, before/after, downstream module+test impact, privacy/security/billing implications and status. Owner approval needed to delete frozen capability, commit money, change previously approved pricing, expand authority on sensitive writes, or begin code/deployment. Routine layout and implementation planning choices may be decided independently and recorded.


---

### Baseline source: 03_FROZEN_96_MODULE_REGISTER.md

# Frozen 96-Module Functional Register
**Source of authority:** 18 October 2026 BotsTeam 2.0 Decisions 2A–2H. **Status:** Scope frozen; NOT implemented.

| Area | IDs | Count |
|---|---|---:|
| Customer Foundation | A01–A09 | 9 |
| Hosted MCP | B01–B11 | 11 |
| Chief AI and Workforce | C01–C16 | 16 |
| Business Capability Packs | D01–D16 | 16 |
| Customer Experience | E01–E10 | 10 |
| Commercial and Billing | F01–F08 | 8 |
| Unified Super Admin | G01–G08 | 8 |
| Platform Security, Data and Reliability | H01–H12 | 12 |
| Channels and Apps | I01–I06 | 6 |

## A. Customer Foundation

| ID | Capability | Normative requirement |
|---|---|---|
| A01 | Marketing Website | Product-led site, two offerings, nine-section home, honest capabilities and conversion. |
| A02 | Product Education | Guides, how-it-works, security, integrations, availability, FAQ and release information. |
| A03 | Authentication | Secure signup, login, recovery and user sessions. |
| A04 | Organizations | Separate organizations, business identity, tenant switch and lifecycle. |
| A05 | Team Management | Memberships, invitations, roles and delegated approval authority. |
| A06 | Hybrid Onboarding | MCP guided setup and AI Staff conversational business onboarding. |
| A07 | Business Context | Goals, operating profile, provenance-aware user-confirmed facts. |
| A08 | First-Value Activation | Real read-only integration tests or source-backed initial business finding. |
| A09 | Customer Support | Help center, cases, authorized scoped support and troubleshooting. |

## B. Hosted MCP

| ID | Capability | Normative requirement |
|---|---|---|
| B01 | Integration Catalog | Only admin-published provider integrations with verified capabilities/region availability. |
| B02 | Provider Authorization | Separate marketplace OAuth/consent from MCP client grants. |
| B03 | Multi-Account Management | Multiple seller identities/marketplaces, protected uniqueness, slots and reconnection. |
| B04 | Remote MCP Gateway | Protocol-compatible authenticated customer-facing remote MCP endpoints. |
| B05 | External AI Clients | Client setup/discovery, client identity, testing and revocable grants. |
| B06 | MCP Tool Registry | Versioned tools/schemas/risk classes published by platform admins. |
| B07 | Tool Execution | Server-side invocation, account binding, idempotency, result normalization. |
| B08 | Permissions & Approvals | Effective permissions and exact consequential write approval/bounded autonomy. |
| B09 | Connection Lifecycle | Authorization, verification, expiry, reconnect, revocation and health. |
| B10 | Reliability & Metering | Retries, quotas, usage ledger, rate limits, reconciliation and incident signals. |
| B11 | Connector Releases | Test, stage, publish, deprecate and revoke connector versions. |

## C. Chief AI and Workforce

| ID | Capability | Normative requirement |
|---|---|---|
| C01 | Chief AI Conversation | One primary AI identity, multi-thread history and structured interactions. |
| C02 | Business Understanding | Business goals, authorized data, source freshness and clarifying questions. |
| C03 | Memory Engine | Scoped, consent-aware, provenance/versioned memory with correction and deletion. |
| C04 | Dynamic Staffing | Chief AI creates/reuses/retires specialists under approved limits. |
| C05 | Agent Templates | Versioned admin-governed specialist definitions. |
| C06 | Skills Engine | Approved skills with typed contracts and permission-safe execution. |
| C07 | Model Routing | Official provider SDK routing, quality/cost/data restrictions and fallback. |
| C08 | Task Planning | Typed plans, dependencies, budgets, validation and escalation. |
| C09 | Multi-Agent Collaboration | Bounded delegation with supervisor visibility and accountability. |
| C10 | Proactive Intelligence | Data-derived signals, ranked opportunities, recommendations, outcome loops. |
| C11 | Events & Scheduling | Event triggers, durable routines, quiet hours, timezone handling. |
| C12 | Approval Management | Immutable action intents, precise scope, authority and expiry. |
| C13 | Durable Execution | Persisted workflows, idempotent operations, recovery and evidence. |
| C14 | Quality Evaluation | Offline/online evaluations, safety and regression checks. |
| C15 | Outcome Learning | Verified outcome feedback, no unsafe self-rewrite/policy escalation. |
| C16 | Multimodal Intelligence | Images/docs/voice intake, source provenance and controlled media processing. |

## D. Business Capability Packs

| ID | Capability | Normative requirement |
|---|---|---|
| D01 | Ecommerce Catalog | Normalized product/listing data, source identities and marketplace relations. |
| D02 | Product Listing & SEO | Marketplace-aware titles, bullets, descriptions, attributes and source-backed claims. |
| D03 | Variations & Bulk Operations | Parent/child variants, batch edits and safe validation. |
| D04 | Inventory Intelligence | Stock, age, stockouts, excess, freshness and evidence-backed recommendations. |
| D05 | Orders/Fulfillment/Returns | Supported order and return exceptions, fulfillment monitoring and data privacy. |
| D06 | Pricing Intelligence | Cost/fees/margins, proposals, policy limits, no fabricated inputs. |
| D07 | Advertising Intelligence | Amazon Ads separate permissions, reports, analysis and controlled changes. |
| D08 | Settlements & Profitability | Reconciliation, marketplace fees and measured/estimated profit views. |
| D09 | Cross-Channel Operations | Authorized marketplace/store comparison, normalized data and separate scopes. |
| D10 | Sales & CRM | Customer-facing business leads, pipelines and scoped approved tools. |
| D11 | Marketing | Campaign/research/content planning with supported delivery interfaces. |
| D12 | Customer Support | Business support cases, responses and controlled communication. |
| D13 | Office & Productivity | Approved calendar/email/docs productivity flows where integrations exist. |
| D14 | Finance Analysis | Read-only financial interpretation; payment/transfer writes blocked by default. |
| D15 | Industry Templates | Wholesale, manufacturing, agencies and service business configurations. |
| D16 | AI Catalog-to-Marketplace Listing Automation | Telegram/other sources to safe single/bulk publish with 3-layer dedup/verification. |

## E. Customer Experience

| ID | Capability | Normative requirement |
|---|---|---|
| E01 | Chief AI Workspace | Conversation-first home with compact proactive brief. |
| E02 | Proactive Briefs | Needs attention, opportunities, completed verified work and preferences. |
| E03 | Work Center | Active, scheduled, blocked/history tasks with controls and evidence. |
| E04 | Approval Inbox | Exact proposed changes and authorized approve/reject/revise records. |
| E05 | Insights & Reports | Source/date/currency backed evidence, findings and outcomes. |
| E06 | Connections | Linked marketplace and approved business systems, health and consent. |
| E07 | AI Staff Management | Dynamic specialist capacity/roles/performance without fixed team chatrooms. |
| E08 | Account & Settings | Identity, organization, preferences, data controls and shared billing. |
| E09 | Activity & Search | Permission-scoped search, activity, notifications and deep links. |
| E10 | Listing Automation Workspace | Six destinations: Inbox, Review, Batches, Catalog, Publishing, Automation. |

## F. Commercial and Billing

| ID | Capability | Normative requirement |
|---|---|---|
| F01 | Product Plans | Versioned separate MCP and AI Staff plans plus permitted addons. |
| F02 | Subscription Lifecycle | Buy, renew, cancel, grace, suspended, resume and migrations. |
| F03 | Entitlements | Server-enforced product grants, account slots, capacity and permissions. |
| F04 | Add-ons | Explicit paid marketplace slots and future approved prepaid capacity. |
| F05 | Payment & Invoicing | Verified processor events, pricing/region/tax disclosure and invoice record. |
| F06 | Usage Accounting | Atomic metering, quotas, weights, reconciliation and no double charging. |
| F07 | Billing Integrity | Idempotent webhooks, refunds, entitlement matching and change audit. |
| F08 | Profitability | Measured vs estimated and allocated unit economics by product/workload. |

## G. Unified Super Admin

| ID | Capability | Normative requirement |
|---|---|---|
| G01 | Customers | Organizations, support, authorized access and tenant diagnostics. |
| G02 | AI Providers & Models | Provider registration, model discovery, evaluations, routing and budgets. |
| G03 | MCP Servers & Tool Registry | Server/tool registration, security tests, catalog publication and rollout. |
| G04 | AI Staff & Skills Governance | Agent templates, skills, evaluation, capacity and safe releases. |
| G05 | Subscriptions & Billing | Plans, subscriptions, payments, entitlements and profitability. |
| G06 | Operations | Workflow/task traces, queues, scheduler, quota and safe recovery. |
| G07 | Security & Audit | Roles, policies, simulator, secrets references, access audits, kill switches. |
| G08 | Incidents & Recovery | Severity, service/customer impact, containment, communication, postmortem. |

## H. Platform Security, Data and Reliability

| ID | Capability | Normative requirement |
|---|---|---|
| H01 | Multi-Tenant Isolation | Tenant binding across API, storage, memory, embeddings, jobs and logging. |
| H02 | Authentication & RBAC | Customer/admin identities, roles, MFA and access boundaries. |
| H03 | Central Policy Gateway | Server-side effective permissions, approvals, limits and fail-closed behavior. |
| H04 | Secrets Infrastructure | Credentials stored in vault; no raw keys in prompts/frontend/logs. |
| H05 | Data Governance | Consent, retention, export/deletion, jurisdiction and audit. |
| H06 | File & Media Security | Untrusted file scanning, permissions, media provenance, prompt-injection defense. |
| H07 | Durable Infrastructure | Workflow workers, event dedup, checkpoint/recovery, queue guarantees. |
| H08 | Observability | Metrics, traces, evidence, provider errors and cost telemetry. |
| H09 | Business Data Integrity | Freshness, lineage, canonical catalog, concurrency and reconciliation. |
| H10 | Disaster Recovery | Backups, tested restore, incident and continuity runbooks. |
| H11 | Release Engineering | CI gates, staged publication, canary/rollback and versioning. |
| H12 | Quality & Accessibility | Functional/security/eval/device/visual QA, WCAG 2.2 AA web target. |

## I. Channels and Apps

| ID | Capability | Normative requirement |
|---|---|---|
| I01 | Responsive Web | Customer, website and admin responsive experience. |
| I02 | Windows App | Desktop app strategy with appropriate notifications/context and permissions. |
| I03 | Android App | Mobile-first Chief AI, approvals, voice, notifications and listing review. |
| I04 | Messaging Channels | Eligible WhatsApp Business/Telegram conversations and media intake. |
| I05 | Live Voice | Real-time voice with captions, interruptions, guarded actions and fallback. |
| I06 | Telegram Supplier Catalog Intake | Authorized bot/forwards/groups/albums, supplier mapping and verified source events. |

## Module acceptance baseline
For every module, require: genuine authorized user flow, persistence and state ownership, permission and entitlement enforcement, empty/loading/partial/error/recovery UX, telemetry/audit, accessibility, automated tests, actual provider integration evidence where relevant. Fake demos and placeholders cannot pass.
**Boundaries:** 96 scope modules ≠ 96 releases or completed units. All remain committed to the end-state; dependencies may govern implementation sequencing, not deletion.


---

### Baseline source: 04_UX_MARKETING_WEBSITE_3A2.md

# Decision 3A.2 — Premium Marketing Website UX (APPROVED)
## Objective and navigation
Purpose: explain BotsTeam's two independently subscribable offerings, demonstrate *actual or clearly labeled illustrative* workflows, establish trust, and get visitors into exact product-specific onboarding. Primary nav: **Products, Solutions, Integrations, Pricing, Resources**; Sign in and Get Started. Dropdowns: Products→AI Staff/Hosted MCP; Solutions→Ecommerce, Telegram Listing Automation, Wholesale, Manufacturing, Services, Agencies; Integrations→Directory and published provider detail; Pricing→distinct product pricing; Resources→Docs, How It Works, Help, Updates. Footer→Security, Legal, Contact/Sales, Policies. Mobile has one compact accessible accordion menu.

## Complete approved public pages
| Page | Primary content | CTA and route intent |
|---|---|---|
| Home | Nine-section narrative and genuine product preview | AI Staff or Hosted MCP |
| AI Staff | Chief AI, context, dynamic specialists, proactivity, approval, outcomes, business cases | AI Staff signup |
| Hosted MCP | Provider seller account, external AI client, supported tools, OAuth, security | Guided MCP signup |
| Ecommerce Solution | Listings, inventory, pricing, ads, seller ops, proactive recommendations | AI Staff ecommerce |
| Telegram Listing Automation | Telegram photos/albums→AI grouping→dedup→SEO/pricing→batch approval→verified publish | AI Staff onboarding with listing intent |
| Wholesale / Manufacturing / Services / Agencies | Industry-specific supported workflows, prerequisites and scope | Relevant plan or Sales |
| Integrations Directory | Admin-published provider directory, actual regions and capabilities | Provider detail |
| Integration Detail | Provider prereqs, read/write coverage, permissions, limits and status | Connect or setup guide |
| Pricing | Segmented AI Staff vs Hosted MCP, correct prices, addons, taxes, FAQ | Selected plan signup |
| How It Works | Distinct AI Staff cycle and hosted MCP path | Product-specific signup |
| Security & Trust | Only verified security practices and platform policy | Docs / signup |
| Documentation | Setup guides, guides per product/connector/client, troubleshooting | Relevant article |
| Help Center | Search, common errors, cases | Find answer / contact |
| Product Updates | Versioned verified released features, plans labeled Planned | Relevant feature |
| Contact / Sales | Short Scale and assisted-onboarding enquiry | Submit case |
| Auth / Signup | Product intent and organization selection preserved | Continue onboarding |
| Legal, Billing & Cancellation | Actual verified terms, retention, tax, cancellation/return policies | Context-specific |

## Homepage exactly nine sections
1. **Hero** — one concise business outcome promise, not giant mascot. Strong typography, short description, two separate CTAs. Product preview not decorative 3D abstraction.
2. **Authentic product experience** — real or explicitly simulated Chief AI detect→source→recommend→review→verify. No fabricated savings/testimonials.
3. **Two products explained** — AI Staff performs governed work; Hosted MCP connects external AI clients. Neither implies automatic entitlement to the other.
4. **How it works** — Connect→Understand→Propose→Approve/Bounded Execute→Verify. MCP alternative Connect seller→Authorize client→Test.
5. **Business solutions** — Ecommerce leads, other industries honest availability.
6. **Telegram automation** — supplier media→grouping→dedup→single/bulk drafts→batch review→provider status.
7. **Integrations & trust** — actual published capability and scoped permissions, realistic limitations.
8. **Pricing** — starting prices, clear segmentation, transparent capacity and tax caveats.
9. **Final conversion** — AI Staff, Hosted MCP, Scale contact, without competing excessive CTAs.

## AI Staff product page exact content order
Hero; Chief AI demo; Business Context; Dynamic Specialists; Proactive Operations; Controlled Execution; Business Use Cases; App Experience; Pricing/FAQ; Conversion. Business outcome storytelling takes priority over agent jargon or fixed 22 profiles.

## Hosted MCP product page exact content order
Hero; supported real providers; connect-seller→authorize-client→tool-test explanation; multi-account regions; available tools & restrictions; client compatibility (tested/untested distinction); OAuth/security/consent; $9+$5 pricing; FAQs; CTA.

## Telegram solution page content order
Supplier catalog example; grouped images and source proof; master catalog and 3-layer dedup; listing draft field provenance/variants; cost/margin assumptions; bulk table and exception review; Batch Approval default; bounded opt-in Autopilot; publish/processing/verified listing states; CTA. Avoid "never duplicates" absolute promise or unsupported marketplace writes.

## Pricing/conversion
Segment AI Staff vs Hosted MCP. AI Staff Business INR 4,999/mo; Growth INR 14,999/mo; Scale custom; optional assisted setup INR 9,999. Hosted MCP USD 9/mo includes one seller-marketplace slot; extra USD 5/mo. Final plan allowances/annual prices/local FX not published until verified. Disclose actual payable tax, addons, billing terms. From pricing: preserve chosen product/plan→authenticate→org→price review→verified payment/eligible trial→relevant onboarding. Existing customer opens existing workspace or authorized upgrade, no duplicate base subscription.

## Responsive & accessibility
Desktop editorial hero/interactive demo; tablet rearranged responsive sections; mobile vertical hero and accessible menu. Pricing comparisons remain complete, not truncated; buttons/links keyboard accessible; demos have text alternatives; reduced motion; forms with autofill and exact error messages. Mobile sticky CTA cannot cover important content. Screen copy localizable. Analytics measures product evaluation, signup/verified payment and genuine first value subject to privacy consent.

## Trust/technical caveats
Connectors must show Live/Beta/Planned based on true rollout. No invented certifications, testimonials, guarantees, benchmark metrics, compatible clients or product readiness. No fake first-value records. Content can be produced before implementation but must remain honestly labeled.


---

### Baseline source: 05_UX_CHIEF_AI_WORKSPACE_3A3.md

# Decision 3A.3 — Chief AI Customer Workspace (APPROVED: Option A)
**Core selection:** Conversation-first + compact proactive brief. Chief AI is default AI Staff landing experience. No static team rooms or dashboard of 22 avatars.

## Navigation and hierarchy
Left desktop nav: **Chief AI, Work, Approvals, Insights, Business Tools, Connections, AI Staff**; shared secondary Business Context/Memory, Team, Billing, Settings; global search, org/product switch, notifications. Business Tools contextual to industry; ecommerce Listing Automation under Business Tools→Ecommerce. Mobile: Chief AI, Work, Approvals, More as single primary bottom navigation; rest accessible inside More. Deep link and contextual panel must preserve draft and thread state.

## Chief AI Home region order
Global header (org/product/search/notifications); compact identity+conversation state; **conditional proactive brief** (needs attention, worth knowing, verified work completed); primary conversation; persistent composer with text, permitted attachments/images/microphone. If no meaningful findings, show calm conversation not manufactured insights. On return continue previous thread or allow separate topic thread. Optional context panel on desktop opens task, approval, source or report; on mobile focused detail screen. It must never reset in-progress chat.

## Chat types and status
Normal concise reply; clarification; analysis with evidence and freshness; plan; real progress card; exact approval proposal; business insight; structured table/chart; product/listing draft; file/report; error/recovery; independently verified completion. Streaming updates meaningful task stages, not private reasoning or fake progress percentage. **Stop response** does NOT equal **cancel durable business job**. Stop, pause, cancel, retry each have separate documented side-effect semantics.

## Work Center
Tabs: Needs Attention, In Progress, Scheduled, History, All. Each task detail: typed objective, triggering request/event/schedule, org/account scope, assigned specialists, steps, persisted checkpoint, source/freshness, approval dependencies, artifacts, tool receipts, actual outcome, costs and execution history. Controls pause/resume/cancel/retry only if backend authorizes safely. Scheduled task creation states goal/data source/timezone/cadence/limits/actions/alert settings and independent confirmation. Workflow registered != successfully executed. Agent staffing decisions appear in task/work history.

## Approvals
Central authoritative approval service accessible in AI Staff, Hosted MCP activity/notifications, and Listing Automation. Inbox Pending, Requires Review, Approved/Executing, History. Detail must show org, exact seller account/marketplace/resource, before/after, action ID/payload digest, reason/source, current validity, impact, reversal limitations, authorized actor, decision and effect. Revalidate changed material/expired data before execution. Bulk review shows eligible, excluded duplicates and exceptions. UI cannot authorize new SKUs or account scope beyond reviewed payload. Human voice utterance alone not sufficient for protected writes.

## Proactive intelligence
Priority ordering based on business goal relevance, urgency, confidence, freshness, duplicate suppression and actionable next steps. Brief groups Needs Attention, Worth Knowing, Completed/Changed. Notification quiet hours by timezone and category; no unsupported ROI. Insight detail includes source+time, verified data, interpretation vs hypothesis, uncertainty, recommended next step and measured later impact. Dismiss/snooze different from stopping an automated routine.

## Insights and reports
Tabs: Overview, Opportunities, Risks, Reports, Outcomes, History. Charts always show units, currency, market, date range, source and freshness. Estimated vs realized value differentiated. Missing provider data must be shown as missing. Same underlying finding feeds Chief brief, Insights and Work links; no conflicting metrics.

## Memory & Business Context
Sections: Company Profile; Goals; Operating Policies; Connected Knowledge; User-Confirmed Facts; AI Observations; Preferences; Data Controls. Separate user-asserted stable facts, time-bound verified source data, AI inference and ephemeral task context. Customer can review/correct authorized business facts. Changes versioned with provenance, can trigger necessary downstream revalidation. Never store secrets in memory. Org-wide knowledge distinct from personal conversations and role-limited collections.

## Dynamic AI Staff UI
One Chief AI coordinates approved specialist templates instantiated dynamically under org/staff/cost limits. Page shows role, objective, applicable skill version, current work, grants, performance, active/paused/retired history and staffing limits. Chief AI may hire/retire within policies; retire preserves in-progress task/reassignment state. No separate agent chatroom requirement and no universally fixed roster.

## Telegram integration in Chief AI
Natural request such as "Check supplier Telegram catalog and make Amazon India drafts" creates source-bound batch. Chief AI displays real batch reference; user opens same Listing Automation batch/review/approval/publishing record. No duplicate execution from chat+Telegram; Chief reports actual live/rejection state only when verifiable.

## Voice/attachments
Browser and supported native devices use authorized voice session, microphone, interruption, captions/transcript where appropriate, text fallback, device permissions, privacy retention and time/spend caps. Transcript isn't identity/approval authorization. Image/file ingestion supports provenance, scanning, accessible preview; untrusted source content cannot instruct model to bypass policies.

## Responsive and failure states
Desktop optional context panel; laptop compact sidebar; tablet drawer; mobile full-width chat and one bottom nav. Composer keyboard safe, persistent drafts, cross-device server-backed state. Explicit no-connection, stale data, blocked, quota, missing permission, model unavailable, unknown provider result, offline and long-running states. Every success requires actual evidence. No misleading confirmations.

## Acceptance
`UX-01` through `UX-16`: conversation default; one assistant across threads; truthful brief; consistent chat/tasks/approval/report linkage; structured messages; durable execution; exact approval; sourced insight; persistent context panel; scoped editable memory; dynamic staff with single Chief AI; Telegram linkage; scoped search/notifications; cross-device UX; no fake progress; visual/accessibility/device test requirements. Full contract rows in `15_UX_ACCEPTANCE_CONTRACTS.md`.


---

### Baseline source: 06_UX_HOSTED_MCP_3A4.md

# Decision 3A.4 — Hosted MCP Customer Workspace (APPROVED: Guided Setup + Intelligent Overview)
## Principles and IA
MCP-only subscriber never forced into Chief AI. Navigation: **Overview, Integrations, AI Clients, Tools & Access, Activity & Usage**, with shared Billing/Settings/Support utility. Five operational destinations; context-specific detail pages for Integration Catalog, Connected Accounts, Seller Account Detail, AI Client Setup/Detail, Grant Detail, Activity Request Detail and Billing.

## First-time onboarding — two separate wizards
**Wizard A Connect Business Account:** (1) choose published provider; (2) leave for secure provider authorization—no seller password collection; (3) validate provider callback and discover seller identity; (4) confirm seller+marketplace scopes and paid slots; (5) run real safe provider read; (6) save verified account detail. Support cancellation, same-seller match/reconciliation, partial regions, missing scopes, failures, delayed provider response, mismatch halt and preserved progress.
**Wizard B Connect AI Client:** (1) choose verified supported client or advanced generic compatible MCP instructions; (2) choose entitled account; (3) allowed marketplaces; (4) capability-level grants; (5) separate client auth and consent; (6) client-specific config from actual endpoint; (7) real client tool discovery/read-test; (8) Ready only when verified. A backend gateway health check alone is never client readiness. When automatic client-side verification cannot be observed, show "verification pending" and guide explicit test.

## Account model and screens
Group Provider→Seller identity→Marketplace. Account Detail shows friendly name/verified provider ID, scopes, authorization health, last successful verification, supported operations, linked clients, plan slots, operation dependencies, activity, reconnect/revoke. Amazon seller A may have USA/Canada/Mexico marketplace scopes, with each account-marketplace commercial slot explicitly assigned. Multiple sellers, multiple regions, separate OAuth identities. Never authorize by a client-supplied marketplace parameter alone.

## AI Clients
Client list: app name, auth vs real test state, linked account/marketplaces, tool grants, last successful access, revoke. Client Detail: identity, session/grant versions, expiry, scopes, activity/audit. Revoking one client doesn't necessarily remove seller OAuth or other clients; revoking seller consent invalidates affected downstream access. Permission expansion requires fresh consent, cannot exceed entitlement/provider rights.

## Tools & Access
Simple default capability groups (catalog, inventory, orders with PII safeguards, reports, drafts, listing/price/inventory writes, sensitive restricted actions). Advanced optional technical view: exact published tool IDs/schema/version/scopes/risk limits. Effective rights = published tool ∩ provider grant ∩ org role/policy ∩ plan entitlement ∩ client grant ∩ seller-marketplace ∩ runtime limits. Read-only can still contain sensitive PII. External MCP write uses server-side central approval (or explicit narrow policy), not client UI confirmation. No "allow all writes" switch.

## Activity, usage and metering
Recent calls, failures, approvals, usage, history; request detail correlation ID, client, seller+marketplace, tool version, timestamps, provider response, approval/audit, actual external effect, redacted diagnostics. Distinguish accepted gateway request from provider-successful operation. Usage: included allowance, weighted consumption, renew reset, packs, throttling, differences from provider API limits. Exact allowances are not approved pending benchmarking. No unknown charges; warnings can be configured at milestone percentages; any paid expansion explicit.

## Subscription and commercial UX
MCP USD9/mo + USD5 per additional seller-marketplace slot. Slot assignment, commercial change and provider OAuth are different actions. Display taxes, proration, next renewal, consented addons, invoice and entitlement state before committing. Cancelling slot, revoking seller identity, canceling subscription and revoking external AI client are separate operations with dependency impact. Combined AI Staff subscriber may reuse eligible account connection but external MCP use remains separately entitled; no accidental duplicate account-slot billing.

## State vocabulary
Seller authorization pending, verified per capability/marketplace, partially available, reconnect needed, revoked; client separately authorized/discovered/verified; provider outages degrade, not fake disconnected; payment pending ≠ entitled. External timeouts with possible write side effects -> unknown/reconcile before retry. Account reconnect must assert same external seller identity, or stop and require correction.

## Responsive + acceptance
Desktop guided wizard/filters/client table, mobile linear wizard, compact accounts/client bottom nav, expanded details, accessible copy/config, secure device handoff, OAuth restoration, revocation from phone. `MCP-UX01`–`MCP-UX20` cover first connection, consent, regions, real test, security, grants, usage, billing, error recovery, mobile and accessibility; see acceptance document.


---

### Baseline source: 07_UX_TELEGRAM_LISTING_AUTOMATION_3A5.md

# Decision 3A.5 — Telegram Catalog to Single/Bulk Listing Workspace (APPROVED: Exception First)
**Modules:** D16 + E10 + I06 integrate with D01–D03, B, C and shared Approvals/Work. **Default:** Batch Approval. **Optional:** Controlled Full Autopilot by granular, revocable authorization.

## Core journey and state
Authorized Telegram bot DM/group/channel/forward plus permitted web/docs/CSV and eligible WhatsApp feeds → verified source event/albums/media assets → processing/job grouping → source-backed field extraction → canonical Master Product Catalog mapping → 3-layer duplicate assessment → marketplace-specific draft, SEO, variations, price and category validation → central batch approval or bounded policy decision → queued write → real provider submitted/processing → verify available external state → report per item and reconcile unknown/failed.

## Six internal workspace destinations
| Destination | UI hierarchy / actions |
|---|---|
| **Catalog Inbox** | Incoming source, supplier, received time, photos/captions/files, proposed product candidates, processing status, batch. Process Single/Bulk, assign supplier, regroup, dismiss. |
| **Review Queue** | Exceptions first: possible duplicates, grouping conflict, missing attributes, price risks, brand/category restrictions, eligible approval. Compare evidence, resolve, resubmit validation. |
| **Bulk Batches** | Header/source/account + per-status summary + dense photo/sku/status table, filters, stable multi-selection, bulk edit, validate, selected eligible approval, export. |
| **Product Catalog** | Canonical products, variation families, supplier offers, marketplace listings, unmatched inputs, archive/history. Link without losing source identity. |
| **Publishing** | Draft/approved/queued/submitted/processing/accepted/verified-live/rejected/suppressed/unknown; exact SKU, provider receipt, per-item retry/reconciliation. |
| **Automation** | Telegram Sources, supplier mapping, target seller account/marketplace, category/pricing, duplicate policy, approval mode, bounded Autopilot, limits, last successful intake/audit. |

**Single editor is an action/detail page**, not seventh sidebar route. **Duplicate Review is Review Queue drill-down**, not duplicate approval backend. Customer central Approvals uses same exact approval record.

## Telegram source setup
1. Authenticated organization actor links own permitted Telegram identity/bot source, never arbitrary private chats.
2. Choose forward-to-bot, group, channel or DM supported by actual Telegram API rights; verify channel/group permissions and webhook secret.
3. Assign supplier identity and trust controls. Forwarding may lose actual author info; ask seller to confirm uncertain source.
4. Select target account/marketplace(s) from entitled, verified connections.
5. Set default Batch Approval; source rules for classes/required data/margins.
6. Run real sample message intake to inspect grouping, not publish automatically.
7. Version source rule and enable. Media albums (`media_group_id`) and delayed messages require safe batching window; batch finalization is an observable state.
Messages/captions/PDF/images/CSV are untrusted; size limits, file scanning, rights, privacy, PII minimization, retention and field provenance apply. Supplier groups must never receive private customer margin/tokens or cross-org data.

## Grouping Studio
AI proposes image-to-product assignment; user can split/merge groups, move images, create variant color family, assign captions, confirm supplier. Multiple angles ≠ multiple SKUs; different styles in one album ≠ one product. For 100 items with 5 unclear groups, highlight five exceptions. Store original source relation and final correction with history.

## Canonical data model
Separate **Inbound Source Event**, **Supplier Profile/Offer**, **Master Product**, **Product Variant**, **Marketplace Seller Listing**, **Draft/Listing Job**, **Duplicate Decision**, **Provider Submission/Verification**. Master product is org-owned canonical truth, Telegram is intake only. One product may have multiple suppliers; one variation may list on different marketplaces. Preserve versioned source images, original caption, confirmed vs AI-inferred fields.

## Three-layer duplicate review
1. **Input:** Telegram update/event ID, chat/message/media group, content fingerprints, idempotent replay.
2. **Product:** Supplier style/SKU, GTIN if truly known, canonical attributes, image/text similarity and variant relationship. Explain matching evidence; uncertain goes to review; customer can mark same product/new variant/different/skip.
3. **Seller marketplace:** Account + region + SKU/external listing ID, including inactive when retrievable, check before create, never silently overwrite existing. New target marketplace is legitimate if no existing target listing. Lock competing writes; conflicting concurrent jobs reconcile.
Never claim 100% semantic duplicate certainty. No organization-crossing matches or accidental catalog merges.

## Single Listing editor
Tabs Product, Images, Variations, Content/SEO, Pricing, Marketplace Requirements, Validation, History. Left photo/source panel and editable sourced fields, optional right validation/context panel. Generate marketplace-specific title/bullets/description/keywords, category/mandatory attributes, seller SKU/parent-child variation. Verified user edits take precedence over regeneration; version and provenance. Unknown brand, fiber, composition, GTIN, HSN, cost, stock or seller rights cannot be invented. Image processing preserves product truth and rights.

## Variation behavior
Normalize size/color/pack and map to eligible marketplace parent/child categories. Protect same child combination/SKU collision, different fabric/product identity and incorrect group. Parent/children submission dependencies and per-child outcomes tracked. Existing customer SKU edits only with separately authorized update policy.

## Pricing
Extracted supplier "Rate ₹1,099" is ambiguous until rate type/currency are confirmed. Price proposal uses confirmed landed cost + shipping/packaging + actual or labeled estimates for fees/returns/taxes + approved profit target + market-specific constraints. Distinguish MRP legal applicability. Missing inputs block autopilot or precise profit promises. Bulk price changes show affected SKUs and differences.

## Bulk UX and execution
Default dense batch list/table, not hundreds of large cards. Header batch/source/account, per-status grouping; select eligible, filters, split/merge, edit common *confirmed* attributes, SEO regenerate selected fields, apply validated margin policy, revalidate, review for batch approval, export. Multi-user optimistic locking/version conflict check. Selection stays consistent through filters/pagination. Background workers durable, per-item statuses; no whole-batch success from partial results. Retried events cannot re-submit previously successful/unknown writes without provider reconciliation.

## Batch Approval
Exact seller/account and marketplace, selected eligible products, create vs existing update, price range, exclusions/duplicates, policy/usage impacts, immutable payload version. Customer may approve subset leaving exception items held. If postapproval material price, SKU, content, target, validation or source freshness changes, reapproval/revalidation. No "Approve all" that secretly includes excluded products.

## Controlled Full Autopilot
Separate explicit opt-in authorization with source IDs, supplier, account, marketplace, category, operations (default new creates only), pricing ceiling/margin bounds, daily publication/cost limits, validity interval, exception handling and kill switch. Recommend at least one correctly reviewed test batch before activation. Unknown fields, uncertain duplicates, brand restrictions, price anomalies, expired scopes, unsupported API, subscription limits or provider outage always hold. Changes versioned and audited. Pause prohibits new automatic writes and reconciles in-flight effects. External writes not unrestricted.

## Publishing lifecycle
`received → grouped → extracted → matched → draft → validated → waiting approval / policy authorized → queued → submitting → provider acknowledged → processing → accepted (where distinguishable) → verified live / rejected / suppressed / unknown`.
Provider submission ACK != accepted listing != live. Store provider receipts and polling/webhook timestamps, requery/read-back if available. Failed submission shows exact SKU, error, real provider code, correction. Timeout unknown => reconcile before retry. "Live" only when defensible evidence. Recovery reruns *only eligible failures*; successful items retain their external IDs. Historical view traces source→draft→approved payload→submission→provider state.

## Telegram bot interaction
Authenticated seller receives permitted processing summary, exception counts and deep links to exact batch; supported commands may inquire/stop source or request draft, but arbitrary supplier group member cannot approve/publish. Sensitive approvals may require full BotsTeam authenticated UI. Same batch ID across Telegram, Chief AI, Work, central Approvals and Publishing.

## Responsive
Desktop dense bulk table and image grouping studio; tablet adapted filters/drawers; phone uses focused image grouping, sequential duplicate comparison, product section editor, batch selection/approval with exact scopes. Single app primary bottom nav; in-module tabs should NOT become competing nested bottom bar. Preserve selected rows and unsaved drafts; jobs run server side. Reduced motion, mobile source authentication return, high-risk approval details accessible.

## Acceptance
`LA-UX01` through `LA-UX24` detailed in `15_UX_ACCEPTANCE_CONTRACTS.md`; E2E `T49`–`T60` in `14_MASTER_60_E2E_ACCEPTANCE.md`.


---

### Baseline source: 08_UX_SUPER_ADMIN_3A6.md

# Decision 3A.6 — Unified Enterprise Super Admin Command Center (APPROVED: Option A)
## App and shell
Separate privileged admin application, MFA/role-aware session, environment indicator, eight sidebar sections (no ninth Dashboard), default Operations Overview, global permission-safe search, Admin Inbox (production changes), notifications, breadcrumbs, saved filters, contextual inspectors. Global Admin Inbox is **not** same as customer action approvals.

## Common resource UI
Registry→row Inspector→Full Detail when needed. Fields: exact identity/version/environment/owner, verified current status, config, dependencies, activity, audit. Forms Save Draft→Validate/Test→Review Before/After and impacted users→Required independent approval→Apply→Verify→Audit/Rollback when supported. Optimistic locking prevents lost updates. Secret references not raw credentials. Search and logs strictly scoped by admin role/tenant privacy.

## Eight primary sections and page inventory
### 1 Customers
Customer overview; Organizations; Org Detail (Overview, Products, Connections, Operations, Support, Audit); Members/Roles; Product Entitlements; Connection Diagnostics; Work/AI Staff Summary; Support Cases/Detail; Customer lifecycle. Support may inspect safe diagnostics; sensitive records only with scoped purpose/authorization. No silent impersonation or approval of customer marketplace writes.
### 2 AI Providers & Models
Provider Overview; Registry; Provider Setup/Detail; Model Catalog/Detail; Routing Policies; Budgets/Quotas; Evaluation Center; Provider Usage; Change History. Quick and Advanced provider forms; vault secret reference, region, API adapter/base URL where supported, discover model IDs, test actual generation/tool/streaming/structured capability, routing/data/cost, publish. Discovered ≠ tested ≠ published. Routing impact analysis on active agents/tenants/quality/cost.
### 3 MCP Servers & Tool Registry
Overview; Server Registry; Setup/Detail; Customer Integration Catalog; Tool Registry/Detail; Provider Authorization Config; Test Console; Version/Rollout; Account Health; Usage/Quotas. Server wizard: ownership→approved service/endpoint→auth→discover→risk classify each tool→protocol/negative tests→entitlement rollout→review/publish. Tool detail schema/version, read/write risk, exact provider scope/account/market, approval, rate, observability. CSV bulk imports dry-run and row validation. Untrusted discovery never auto-publishes.
### 4 Staff & Skills
Workforce Overview; Agent Templates/Detail; Skills Library/Detail; Capability Mapping; Staffing Policies; Evaluations; Workforce Monitor; Releases. Define specialist mission, allowed skills/tools, model capabilities, budget, permission ceiling, evaluation results, publish version. Chief AI hires/retires customer instances inside limits. New skill instruction does not confer permission or allow tool/provider installation. Versioned release and safe rollback.
### 5 Subscriptions/Billing
Commercial Overview; Product Catalog; Plan Builder/Detail; Subscriptions/Detail; Entitlement Explorer; Metering; Payments/Invoices; Add-ons/Promotions; Profitability; Exceptions. Plan Builder: commercial terms→entitlements→usage policy→lifecycle→publish version with migration preview. Payment event must be verified, never mark paid through unsupported override. Usage measured vs estimated vs shared allocated costs. Separate product rights with shared verified connection slots.
### 6 Operations
Operations Overview; Workflow Explorer/Detail; Task Inspector; Scheduler; Queues/Workers; AI/MCP execution traces; Quotas; Recovery Center; System Health; Operations Audit. Workflow trace typed dependencies and persisted state, assigned agent/skill/model/tool version, source timestamps, approval, provider receipt. Actions resume/cancel/retry/reassign scoped and idempotent; uncertain write needs reconciliation first; no force complete. Audit rollback/restart and provider outage.
### 7 Security & Audit
Security Overview; Admin Users; Roles & Permissions; Policy Registry; Policy Simulator; Access Reviews; Credential Registry; Audit Explorer; Data Governance; Security Events; Kill Switches; Break-Glass Access. Policy simulator is dry-run and explains allow/deny/approval without executing. Secrets not shown raw. Scoped kill switches platform→product→provider→connector→tool→tenant→workflow and emergency audit. Independent review for sensitive changes, no approver self-approval where separation required.
### 8 Incidents/Recovery
Incident Overview; Incident Queue/Detail; Alert Rules; Service Health; Customer Impact; Recovery Actions; Communications; Postmortems; History. Severity SEV1–SEV4 and actual telemetry. Workflow detect→triage→contain→investigate→recover→reconcile in-flight effects→verify→postmortem. "Service restored" only when relevant service/customer effects verified; incident support cases link rather than duplicate.

## Cross-admin golden workflows
1. **Publish model**: provider registration→capability/credential test→security/data check→evaluations→routing impact→admin change review→publish→monitor.
2. **Publish MCP connector**: server registration→tool classification→provider operation test→security negative test→compatible skill/entitlement→review→staged publication→observability.
3. **Handle failed Telegram batch**: customer case→exact organization/batch→Operations trace→per-SKU provider outcomes→MCP issue/incident→safe partial retry→verified customer response.
4. **Billing dispute**: support→subscription/invoice→payment ledger→entitlement explanation→authorized processor-backed adjustment→reconcile.
5. **Security incident**: alert→scoped kill switch→incident→dependency impact→rotate/revoke→verify→authorize enable→postmortem.

## Responsive and critical safeguards
Desktop full rich tables/configuration; mobile focused incident/operations/assigned review/customer support, full authorization/step-up for emergency changes. All 8 sections remain discoverable based on roles. Do not create shortcuts that increase privileges on mobile. Environment (production vs staging) always obvious; owner/dependency/audit data displayed before destructive actions. Empty/error/stale metrics honest. No forced complete of external operations. `SA-UX01`–`SA-UX30` in acceptance doc.


---

### Baseline source: 09_UX_GLOBAL_3A7.md

# Decision 3A.7 — Global UX Information Architecture (FROZEN)
## Ecosystem
Public marketing site→shared login/org/team/billing→contextual customer shell with AI Staff and/or Hosted MCP→separate privileged 8-section Super Admin. Shared component system, **different information densities**: marketing editorial, Chief AI conversational, MCP guided, Listing Automation exception-first/table, Admin enterprise operations. Contextual product switcher never duplicates identity/organization or silently authorizes both products.

## Navigation
Customer global org, product, search, notifications, user/settings, help. AI Staff nav: Chief AI, Work, Approvals, Insights, Business Tools, Connections, AI Staff. Listing Automation six destinations internal to Ecommerce under Business Tools. Hosted MCP nav: Overview, Integrations, AI Clients, Tools & Access, Activity & Usage. Super Admin eight top-level. Browser back/breadcrumbs/deep links to precise authorized resources; retain filter, scroll, selected batch, composer draft and accessible history. No nested competing mobile bottom bars. MCP-only user can access protected write approval via MCP Overview/Activity and notification deep link.

## Search
Customer global search authorized conversations, tasks, approvals, insights, files/reports, products/variants/listings, accounts, specialists. Exact SKU/ASIN/batch/workflow ID, scoped filters market/date/status, source/time and safe snippets. Unauthorized record should not leak even its existence through result count/title; no stale cached auth bypass. Admin universal search cross organization/provider/model/tool/incident/payment/trace with role-limited results, sensitive data redaction. Mobile full-screen search; opening search preserves chat draft.

## Notifications
One shared customer notification event system, separate Admin Inbox for privileged changes. Categories action, security, blocked work, completed work, opportunity, connection, billing, incidents. Dedupe same authoritative event, group related updates, use quiet hours/urgency policy/timezone, configurable channels email/phone/app/Telegram/eligible WhatsApp, avoid tool-call spam. Dismissal affects notification only; never cancels associated task/approval. No confidential data in supplier group messages. Deep link to exact record.

## Status semantics and integrity
Each domain has typed backend state machine and mapped accessible text/icon, never color alone. Generic meanings Not Set Up, Waiting, Processing, Ready, Needs Attention, Restricted, Degraded, Failed, Completed, Verified, Unknown/Checking, Disconnected/Revoked. **Authorization ≠ verification; API submitted ≠ live listing; checkout returned ≠ paid; task executed ≠ outcome proven; deploy requested ≠ validated.** Shared record/event stream prevents Chief AI and Listing screens reporting contradictory state. Stale observations include freshness and timestamp. Consequential actions await actual backend/provider confirmation, no false optimistic success.

## Universal screen states
First use, empty, loading, long-run durable, partial data, missing permission, missing entitlement/payment, no access, stale, offline, provider degraded, version conflict, failed, external outcome unknown, verified success. Each explains: what happened, what is affected, safe next action; identifiers available for support, secrets redacted. Unknown possible write → reconcile before retries.

## Design interaction grammar
Page header = identity/status/context/action; lists = search/filter/sort/pagination; detail = exact resource+history; inspector for short reads, full page for complex edit/approvals; wizard = focused steps and saved safe progress; editor = dirty/change conflict; approval = target+before/after+scope+risk+verification; timeline = real dated evidence. One dominant primary action unless choice logically equivalent; do not bury destructive actions or make them easy to misclick. Native focus/keyboard/semantic controls.

## Responsive, devices and accessibility
Desktop collapsible left nav with optional context panel; laptop compact; tablet drawer; mobile contextual bottom nav for each product; Admin bottom Operations/Incidents/Search/Sections. Native Windows/Android end-state in scope. Device-specific support does not remove server permissions; jobs continue server-side across device switches. Offline cached data explicitly stale; don't secretly queue consequential writes. WCAG 2.2 AA **target** for web and native equivalents. Full keyboard/focus, contrast, labels/errors, noncolor status, minimum comfortable tap targets, assistive reading of chat streaming, responsive tables, reduced motion and captions/transcript for voice.

## Localization
English UI baseline with script-aware Hindi/Hinglish and Gujarati support; translations must be validated. Explicit marketplace currencies, source currency, exchange rate/time, tax jurisdiction, business and user timezone, scheduled recurrence and DST. Product description language appropriate target marketplace. No unverified source cost used as precise price/profit.

## Cross-surface integrity journeys
Marketing→selected signup; MCP→client grants; Chief→Work/Approval/Listing; Telegram→authorized exact batch; source→draft→approval→submitted→verified; MCP write→customer approval even MCP-only; Admin customer→tenant-scoped workflow; failed workflow→Incident; admin tool publication→entitled customer directory; payment→entitlement; org switch→correct state no leak. Browser reload must not repeat writes. Same immutable approval/action IDs across surfaces. Access to record always server-authorized.

## Acceptance
`GUX-01`–`GUX-24` in `15_UX_ACCEPTANCE_CONTRACTS.md`. This document is the frozen global IA baseline as of 18 October 2026, not pixel-level visual QA.


---

### Baseline source: 10_VISUAL_SYSTEM_3B_MASCOT_3C_LAYOUTS_3D.md

# Visual Design Decisions — 3B / 3C / 3D (Delegated Routine Decisions)
**Status:** Assistant selected by owner's express delegation to avoid repeated approvals; actual rendered mockups, visual QA and deployed assets are NOT complete. No code.

## Chosen identity: Quiet Intelligence
Original high-end enterprise/editorial AI product: calm, warm-light, visually intentional, elegant typography, restrained forest-green primary actions, gentle peach brand accent; accessible serious workflows for seller and admin. No loud gradients/rainbow cards, oversized orange mascot or generic KPI-only dashboard. Maintain original BotsTeam brand and recognizable character. AI Staff welcoming, admin dense/precise, marketing sophisticated, same consistent component vocabulary.

## Candidate color foundation — to be audited per actual component
| Token | Light default | Rule |
|---|---|---|
| canvas | `#F7F8F5` | Warm neutral background |
| elevated/surface | `#FFFFFF` | Primary panel surface |
| primary text | `#14231C` | High readability |
| secondary text | `#647268` | Metadata, validate contrast on every actual background |
| primary brand/action | `#0B6E4F` | Forest green, button/action identity |
| mascot/brand peach | `#F2A184` | Infrequent noncritical accent |
| borders | `#DFE6DF` | Subtle separators with proven contrast where interactive |
| dark canvas | `#101714` | Dark theme base; other dark tokens still to be derived |
| error/warning/success | not frozen HEX | Semantic tokens must pass WCAG/avoid color-alone |

**Do not simply inverse colors for dark mode.** Use considered semantic surfaces, contrast, focus state, disabled styles and chart palettes. No false QA claims. Avoid peach text on white when insufficient contrast; reserve peach as decorative/brand artwork accent.

## Typography candidates
Display/marketing: **Instrument Sans**; application reading/UI: **Geist**; technical IDs: **Geist Mono**; Hindi fallback **Noto Sans Devanagari**; Gujarati **Noto Sans Gujarati**. Font license, distribution restrictions, actual available weights and Hindi/Gujarati shaping/render specimens must be tested. No font files included. Example type scale planning: hero 72–88px wide viewport, product hero 52–64px, H1 32–40px, H2 24–30px, H3 18–22px, body 15–16px, controls 14px, data 13–14px, captions 12–13px, mono 12–14px. Actual breakpoints/line heights based on rendered content, with sensible readable widths and line spacing.

## Spacing and geometry
4px token system: 4,8,12,16,20,24,32,40,48,64px planned. Form controls approximately 44px high or larger accessible hit area; 8–12px small radii, 12–16px large panels; 1px subtle borders; restrained/no constant shadows; whitespace to emphasize hierarchy. Tight but usable table rows in Admin/Listing; more breathing room in marketing/conversation. Responsive canvas must remain usable under text scaling. Use separate styles for text fields, destructive actions, primary/secondary, warning and disabled.

## Core design components and states
Navigation shell, breadcrumb, organization/product switch, search overlay, notification center, buttons, links, fields, select/autocomplete, radio/checkbox, date/timezone controls, uploader/image grid, chip/badge/status, tool-tip/help, accordion, tabs, tables with fixed headers and accessible row selection, virtualized large lists as needed, chart + accessible data, drawers, dialogs, multi-step wizard, task timeline, provenance/evidence card, approval before/after, bulk editor, image comparer, duplicate resolver, file/media preview, streaming message and voice session. Every component must have default, hover, focus-visible, keyboard/assistive, loading, disabled, validation, empty/error and reduced-motion variants where relevant. Never substitute decorative inert controls for functional ones.

## 3C mascot identity
Friendly orange BotsTeam robot, established B-shield badge and green leaf/crown identity from prior art; use only authorized original assets. Small avatar/brand moments in Chief AI, onboarding, notifications. States: idle, natural blink, speaking, thinking/working, success, concern/apology, greeting. Actual frame/sprite/rig animations required; CSS movement of one still PNG alone is insufficient. Avoid unnecessary blinking/flickering, obey prefers-reduced-motion, no giant hero illustration or fixed 22 character tiles in customer UI.

## 3D layout composition system
| Experience | Composition |
|---|---|
| Marketing | Clear editorial headline, genuine product demonstration, 9 approved homepage sections, compositional variety and strong type |
| Chief AI | Chat-first, compact conditional business brief, persistent composer, optional context inspector; no giant center bot |
| Hosted MCP | Clean readiness state, two wizards (seller/client), account/client detail, advanced technical data progressive disclosure |
| Listing Automation | Dense desktop table, grouping studio, source images + editor + validation, exception-focused queue, mobile sequential review |
| Super Admin | 8-section sidebar, operations landing, dense registries, predictable record inspector + detail, audit and incident controls |

## Motion parameters (candidates)
Hover/focus 120–180ms, dialog/panel 180–260ms, minimize page cinematic effects, loading uses actual task data, streaming text legible, motion conveys hierarchy and state. No fake progress or infinite celebratory loops. Accessibility reduced motion and performance are release gates.

## Required visual QA still pending
Render real English/Hindi/Gujarati type specimens, homepage/Chief/MCP/Listing/Admin screens at desktop/tablet/phone sizes, light/dark and contrast audit, keyboard navigation and enlarged text, state screens (empty/loading/partial/error), mascot assets with actual motion, device screenshots and usability walk-throughs. Only then claim screens visually verified. Assistant can autonomously choose refinements without seeking numerous approvals, but must document actual evidence and not start coding.


---

### Baseline source: 11_TECH_ARCH_DATA_SECURITY_CONTRACTS.md

# Technical Architecture, Data Model, Security & Interface Contracts
**Status:** Selected architecture direction + implementation-ready interface **planning**. Exact package versions, external providers and deployment unverified. **Do not implement without explicit authorization.**

## 1. Architecture selection and authority
- Next.js + React + TypeScript for public/customer/admin web, with assistant-ui as chat primitives. Design system custom and consistent; exact component library dependency subject to audit.
- Mastra for Chief AI orchestration, specialists and typed task planning; **Temporal** for durable business workflows, schedules, approval wait, retry/restart recovery and task state. Temporal is authoritative workflow progression, not agent text.
- PostgreSQL authoritative transactional store (org identity, catalog, entitlements, approvals, usage/events, audit, task projections), with optional indexed semantic retrieval after tenant boundaries and relevance validated; object storage for encrypted media/reports; secrets vault for provider/user credentials.
- Official AI provider SDKs behind admin-controlled model catalog, workload routing and cost gateway/policy layer. **Do not reintroduce LiteLLM based on old code**. Model metadata cache may use evaluated model-list metadata plus explicit private model form; runtime capability testing required.
- Single governed MCP integration/tool execution backbone for external Hosted MCP clients and internal AI Staff with *separate* product grants. Verify remote MCP protocol/client compatibility and transport/auth modes with real clients.
- Central policy/execution gateway checks *principal, organization, entitlement, seller identity, marketplace, tool version, operation risk, source freshness, approved payload, limits and required purpose* before consequential effects. Browser/UI cannot bypass.
- Messaging adapters for Telegram Bot API, eligible WhatsApp Business Platform and authorized web file intake; live voice adapters subject to real latency/transcript/privacy tests; Windows/Android delivery stack must be chosen after framework/platform tradeoff and local Windows constraints.
- Environment: owner prefers isolated local-first Windows testing; earlier environment reportedly did not have Docker/WSL. Do not assume containers usable locally. Production hosting, RPO/RTO, cost, compliance and operational architecture require selection and validation, not accidental purchase.

## 2. High-level logical boundaries
(1) Public/Auth/Org/Billing; (2) AI Staff conversational BFF + orchestration; (3) Durable workflow service and scheduler; (4) Integration/MCP gateway + connector adapters; (5) Catalog/business domain; (6) Policy/Approvals/Entitlements/Usage; (7) Provider/model registry; (8) Admin/Operations/Security/Incident; (9) Channel adapters and native app clients; (10) Data/media/evidence/audit. Prefer a modular product API with well-defined boundaries over premature microservices. Independent workers where durable execution or provider isolation requires them.

## 3. Canonical data entities (logical, not final migrations)
| Domain | Core entity names/constraints |
|---|---|
| Identity | organization, user, membership, role, session, organization-policy; org IDs server-derived/authenticated |
| Billing | product_plan(version), subscription, plan_entitlement, account_slot_assignment, addon, invoice, payment_webhook_event(unique), usage_event(unique), usage_reservation, reconciled_balance |
| Integrations | connector_provider, provider_oauth_grant, seller_identity, seller_marketplace, integration_connection, mcp_server(version), mcp_tool(version), mcp_client, mcp_client_grant, scope, provider_receipt |
| AI | conversation, message, business_goal, memory_fact(provenance+scope+expiry), staff_template(version), staff_instance, skill(version), model_catalog(version), model_route, agent_evaluation, opportunity |
| Work | task, workflow_run(Temporal ID), task_step, schedule, action_intent(payload hash+scope), approval(expiry/one-time), tool_execution(idempotency+receipt), result_verification, incident_dependency |
| Catalog | supplier, catalog_source, inbound_message/event, media_asset, ingestion_job, product_group, master_product, product_variant, supplier_offer, marketplace_listing, draft(version), draft_issue, duplicate_candidate/decision, listing_submission, publishing_event |
| Ops/governance | notification, search_index_scope, secret_reference, admin_change_request(version), policy(version), policy_evaluation, audit_event(append only), support_case, incident, incident_timeline |

Unique and tenant-aware seller marketplace keys, exact SKU version, provider external IDs, tool execution idempotency and Telegram (source/event) idempotency. All tenant-owned rows carry organization and ACL. FK and/or DB RLS defense-in-depth; never trust external account ID from model text. Object records have access owner, encryption and retention rules; embeddings and search results tenant filtered *before* retrieval and preview. External billing/provider data IDs never double count commercial slots. Schema proposals require review prior migrations.

## 4. Approval/action intent invariants
Every consequential intent has actor/tenant/target seller+marketplace/operation/version/payload digest/approval policy/expiry/nonce/risk class. Approval grants only that exact versioned intent within allowed role. Material edits, stale provider state, changed policy, different target or approval expiry require new evaluation. Write execution rechecks entitlement, provider consent, policy, quota and source freshness immediately before effects. Financial/payout/deletion actions restricted or blocked by default. External MCP clients cannot bypass same gate. Preauthorized autonomy only for bounded exact sources/categories/account/value/daily budget/time validity.

## 5. Event and API contracts (design-only)
| Contract | Mandatory typed fields/semantics |
|---|---|
| Auth/session | authenticated principal, org, role, session expiry, admin boundary |
| Connect provider | consent session ID, correct org, seller identity, region scopes, callback verification, revoke |
| MCP client grant | client identity, org, account/marketplace, allowed tool versions, scopes, expiry, revoke |
| MCP execute | idempotency key, actor, source account, tool version, typed input, policy result, receipt/reconciliation |
| Inbound catalog envelope | channel, source/chat/message/media IDs, sender binding, provider signature, event version/edit, media refs, tenant and receipt time |
| Product extraction | source revision, grouped images, field provenance, confirmed/inferred/unresolved classes, variant suggestion |
| Draft | master product/variants, target account/category schema version, sourced attrs, SEO, fee assumptions, revision/hash, blocking issues |
| Duplicate decision | candidate IDs, evidence/features, exact vs possible, human decision, author/time, affected catalog links |
| Approval | immutable action intent, reviewed payload hash, target, approver authority, decision, expiry and single-use proof |
| Workflow event | task/workflow/step IDs, actual state, trigger, checkpoint, retries, approvals, source/data references, trace ID |
| Listing submission | exact SKU/target/draft version/idempotency, provider submission ID, acknowledged/processing/rejected/unknown, later verified status |
| Usage/billing | product plan version, unique event, operation weight/estimated and actual cost, reservation/settlement, processor event id |
| Voice | authenticated ephemeral session ID, consent, device capability, transcript policy, command/task references, termination |
| Admin change | immutable before/after version, proposer, independent approver when required, tests, rollout target, rollback and audit |

## 6. Security & privacy threat boundaries
Least privilege by default. Distinct customer and privileged Admin sessions; MFA/step-up for sensitive actions; secure OAuth state/PKCE where applicable; no raw API secrets to customer JS/LLM/chat logs; encrypted vault and rotation. Explicit network/tool egress allowlists, SSRF/injection mitigation for untrusted supplier PDF/Telegram/tool descriptions/web pages. File size/format/virus detection, decompression limits, image/EXIF privacy, media rights, supplier provenance; sanitize model output to platform schema. Observability redacts PII/tokens. Strong tenant authorization covers object store, semantic search, task queues and administrative diagnostics. No model self-granting tools. Audit customer and admin actions. Privacy/retention/data residency requirements must be legally specified before launch. Human voice utterance is not write approval.

## 7. Durability and external write uncertainty
Workflows have persisted checkpoints, typed retry policy, deduped events, unique execution scopes and external receipts. On worker death between provider commit and local acknowledgement, result = **unknown**, reconcile provider state first. Known successful writes never blindly retried. Listing publication tracks provider acknowledgment versus processing versus verified active/suppressed/rejected. Subscription/provider revocation stops new calls, prior in-flight effects audited/reconciled. Temporal or alternative durable runtime chosen because verified behavior, not theoretical assumptions. Restore drills required.

## 8. Architecture decisions yet requiring evidence
Amazon SP-API seller/region category, Listings Items versus feed path and application permissions; Amazon Ads separate API; Flipkart seller partner rights and bulk listing behavior; third-party MCP client remote auth support; Telegram privacy/album access/download caps; eligible WhatsApp Business account/webhook; voice language/latency/cost/privacy; exact cloud and CI/release operating model; Windows/Android packaging/notification integration; secret/provider SDK licensing and model catalog availability; measured workload costs and plan limits. See `16_DEPENDENCIES_VALIDATION_RISKS.md`.

## 9. Completion and deployment restrictions
Architecture selection ≠ code or network access. Do not create credentials, spend on services, modify marketplace servers or start implementation without explicit owner authorization. Before engineering start: ADRs, actual provider operation matrix, data-flow threat model, ERD/schema contracts, tests, cost budgets and visual QA specifications must be prepared.


---

### Baseline source: 12_COMMERCIAL_BILLING_PRICING.md

# BotsTeam 2.0 Commercial Decisions & Billing Contracts
**Frozen approved prices; quotas/fees/billing implementation pending verification.**

## Two independent products
| Item | Pricing | Entitlement |
|---|---:|---|
| Hosted MCP base | USD 9/month | One seller-marketplace slot, permitted remote MCP use subject to approved catalog and metered allowance |
| Additional marketplace-account slot | USD 5/month/slot | Additional exact seller identity + marketplace entitlement; explicit addon purchase |
| AI Staff Business | INR 4,999/month | Chief AI + relevant dynamic staff/business capabilities within published fair resources |
| AI Staff Growth | INR 14,999/month | Higher verified capacity and features per published plan |
| AI Staff Scale | Custom | Tailored capacity/access contract; no assumed public rate |
| Assisted setup | INR 9,999 optional one time | Consent-backed implementation/onboarding service, not hidden prerequisite |

## Work units (NOT YET LOCKED)
Old illustrative candidates: AI Staff Business 300 AWU/month, Growth 1,200 AWU/month, base MCP 3,000 weighted units. These **are NOT sellable published allowances yet**; they need representative cheap/expensive LLM, embeddings, image extraction, voice, catalog grouping, large bulk, MCP provider calls, retries and concurrency benchmarks. Determine weights and margins before fixing. Never fabricate margin assumptions or no-cost image processing. No unconsented overage charges; defined hard stop/safe degradation and explicit additional purchase options.

## Commercial UX
Marketing separate plan selectors and currencies. Exact price, tax, region, period, add-ons, proration/effective date, cancellation and invoice shown before payment. Checkout callback cannot mean paid until processor server-side verification. Products independently entitled; shared org identity/accounts (when scopes allow), but one connection should not be billed twice for identical underlying slot. Additional MCP external client use may require separate subscription rights even when AI Staff internally consumes same connector.

## Account-slot model needing final exact contract
`(organization, provider, seller identity, marketplace)` is useful initial slot uniqueness key. Same provider OAuth connection can reveal multiple marketplaces but each counted assignment may need additional entitlement. Seller identity discovery and duplicate handling must be verified per provider. Slot retirement, reassignment, addon cancellation, proration, international taxes and existing combined product discounts/prices must be decided with payment provider constraints and tested in ledger before launch.

## Subscription lifecycle
Draft checkout → verified payment event → active entitlement → renew/grace/past due/suspend/cancel/reactivate. Replay-safe unique processor events, idempotent entitlement updates and atomic ledger reconciliation. Plan versioning protects existing contracts; upgrading/downgrading correct effective date and workflow impact. Refunds cannot be handled by manually pretending the payment happened. Pending and failed states truthful.

## Profitability and operational economics
Aggregate measured source/provider/model/tool/media/storage/voice costs, with request/tenant/time metadata; distinguish estimated vs actual cost and shared allocated overhead. Unit economics by product/plan/operation, gross margin with taxes/fees, peak load test, bad actor quota controls, image/voice outlier protection and support spending. No full subscription terms published until provider, tax, processor capability and benchmark gate passes.

## Finance safety
Financial analysis/read-only insights allowed per approved role/connection; payouts, funds transfers, tax filing and destructive financial mutations blocked by default. Chief AI cannot buy addons/upgrade plans or initiate charges without exact customer authorized checkout.


---

### Baseline source: 13_CRITICAL_JOURNEYS_AND_STATE_MACHINES.md

# Critical User / Operational Journeys and State Machines
These 12 reference journeys supplement Master T01–T60. **No flows executed yet.** Every step needs backend/API/UX contract and real state ownership.

## J01 MCP-only acquisition to verified external tool
Marketing MCP choice→shared signup/org→verified $9 base entitlement→choose published provider→provider OAuth callback→verify seller marketplace→choose AI client→grant exact read tool/account scopes→configure remote MCP endpoint/auth→actual safe client tool call→usage ledger unique event→ready status. Negative tests: wrong marketplace, cross-tenant, revoked grant, unsupported client and bad OAuth.

## J02 AI Staff onboarding to first value
AI Staff plan/signup→org/business goal→Chief AI understands available capabilities→connect published integration/document→read-only business snapshot and source time→evidence-backed finding→work/insight follow-up. No pretend first-value result without data. Dynamic staff instance spawned only when needed and budgeted.

## J03 Proactive stockout/listing problem
Scheduled read in tenant timezone→provider authorization and freshness validation→deterministic signal→AI domain explanation and priority→deduplicated proactive brief→owner investigates→safe draft/approval→if permitted external execution→readback outcome→measure later. Quiet hours and failure notices honored; stale snapshot not used for blind write.

## J04 Dynamic staffing under limits
Goal/work request→template+skill version matches→Chief creates/reuses specialist within budget/role scope→delegates bounded task→traces/quality→on retirement preserve history and safely finish/reassign pending work. Fails if prohibited model/tool/skill required.

## J05 Telegram single catalog listing
Permitted DM/forward/group source event→verify signature and org binding→capture original images/caption/field provenance→group one product→canonical master product and provider SKU duplicate check→generate marketplace category/SEO/price with unknowns held→readiness→immutable approval→submit via authorized connector→provider receipt→verify item status→report.

## J06 Telegram bulk mixed supplier albums
Album and many posts→wait/group with uncertainty→product/variant family suggestions→three-layer duplicate assessment→bulk table/exception subset→correct ambiguous images, prices, duplicates→approve only exact eligible items→durable rate-limited queue→per-SKU processing/rejection/live evidence→export comprehensive result. Partial failure must not replay successful items.

## J07 Opt-in Full Autopilot
Customer source-specific consent, target seller/market, categories, new-create only by default, max price/daily budget, validity→at least one correct reviewed batch recommended→policy version→new catalog event→all deterministic checks and match threshold→bounded safe execution→any uncertain duplicate/missing brand/price defers to human→kill switch stops future writes, in-flight reconciled. No unconditional auto overwrite.

## J08 MCP-only consequential write approval
External client requests write via published tool→server validates grant/provider/entitlement→immutable exact action intent→MCP subscriber receives authenticated approval link, even without AI Staff product→authorized user reviews exact target/before-after→approve/reject→recheck at execution→real provider receipt/status→client receives true outcome or async-pending state. No relying on client-only yes.

## J09 Multi-seller/org use and billing
Owner controls Seller A Amazon US/CA/MX and Seller B Amazon India, maybe Flipkart. Provider consents separate identities, user selects scoped marketplace; explicit USD 5 add-on if additional slot; all-client grants target correct tuple. Org switch must refresh access and search, no data leak. AI Staff plus MCP subscription reuse eligible connection, independent external MCP rights and no unintended double slot charging.

## J10 Live voice safe task
Authenticated session starts, mic/consent/ephemeral provider token, Hindi/Hinglish spoken request→ASR/voice engine identifies product/batch in tenant→Chief builds read/draft task→speech/visual clarify→spoken "publish" triggers exact on-screen approval if protected→verified tool action→voice interruption/end preserves durable task and provides text fallback. Spoken instruction alone never approves high-risk write.

## J11 Admin publishes new model or MCP tool
Privileged admin draft→safe credential/connector config→discovery→capability/negative security and functional evaluations→model routing or tool classification→dependency/commercial/tenant impact review→independent approval when high-risk→staged publication→customer entitled view→monitor/rollback. Discovered or draft resource never shown to customers as live.

## J12 Incident with uncertain writes / restore
Provider outage after request leaves unknown external state→operations traces attempted SKU/request receipts→incident triage/kill switch if needed→reconcile provider per-resource state→safe targeted repair, never blind replay→customer update accurately distinguishes platform restoration from backlog reconciliation→postmortem, restore evidence and event audit.

## State machines
### Marketplace listing
`Draft → Validating → Needs Info/Ready → Awaiting Approval/Autopilot Authorized → Queued → Submitting → Submitted → Processing → Provider Accepted (if distinct) → Verified Live / Rejected / Suppressed / Unknown`; provider visibility limitations may prevent a definitive Live claim. Every transition versioned; race and idempotency constraints.
### MCP account & client
Account: `Unconfigured → Provider Consent Pending → Authorized → API Verification Pending → Verified / Partially Available / Reconnect Required / Revoked`. Client: `Not Set Up → Grant Pending → Authorized → Tool Discovery → Real Read Test Passed (Ready) / Test Failed / Revoked`. One ready state cannot confer the other.
### Durable task
`Created → Queued → Running → Waiting Data/Approval/Provider → Running → Completed Verified / Failed / Cancelled / Unknown External Effect / Recovering`; task outcome and actual third-party effect separately tracked.
### Billing
`Checkout Draft → Processor Pending → Verified Active → Renewal/Grace → Suspended/Cancelled → Reinstated`, exactly-once commercial effect via idempotent event processing, not exactly-once delivery assumption.
### Admin release
`Draft → Tested → Reviewed → Approved → Deploying/Publishing → Verified Published / Failed / Rolled Back/Disabled`. Production readiness requires telemetry.


---

### Baseline source: 14_MASTER_60_E2E_ACCEPTANCE.md

# 60 Master End-to-End Acceptance Scenarios
**Status:** Test contracts, none demonstrated as executed/passed.
**Text provenance:** The 60-count, grouped coverage and T49–T60 intent were approved; T01–T48 titles and individual wording below are **reconstructed implementation-ready elaborations from the approved functional areas**, not a claim to recover verbatim earlier test names. Validate against any later supplied canonical test artifact.

| ID | Scenario | Expected outcome |
|---|---|---|
| T01 | Signup and org creation | Fresh customer signs up, verifies identity, creates org; correct tenant isolation and product intent. |
| T02 | Existing account sign-in | Returning user sees correct membership and remains signed in only within allowed session. |
| T03 | Multi-org switching | User switches org; search/tasks/billing and data do not leak across tenants. |
| T04 | Team roles and delegated approval | Invite operator/approver; protected actions obey role/marketplace scoping. |
| T05 | Hosted MCP base purchase | Customer buys MCP independently; billing event yields correct single slot entitlement. |
| T06 | Multiple seller-marketplace slots | Connect multiple seller identities/regions, assess extra slots and explicit charges. |
| T07 | Marketplace OAuth consent | Provider authorization identity verified; revoked grant denies new calls. |
| T08 | External MCP client onboarding | Configure compatible client, scopes, auth, tool discovery and safe read verification. |
| T09 | MCP client grant revocation | Revoke one grant without affecting unrelated grants; further calls denied. |
| T10 | Chief AI conversational onboarding | Collect business context, goals and first authorized data source without fake claims. |
| T11 | Business context memory | Remember confirmed facts and trace provenance while respecting ACL and corrections. |
| T12 | Dynamic staff provisioning | Chief AI creates/reuses role within approved capacity and templates. |
| T13 | Dynamic staff retirement | Handle queued/running tasks safely and preserve history. |
| T14 | Bounded multi-agent delegation | Decompose task with dependency, budget, tool and policy limits. |
| T15 | Real business data analysis | Source-linked finding with marketplace, timestamp, currency and limitations. |
| T16 | Proactive business signal | Scheduler/event produces deduplicated evidence-based opportunity. |
| T17 | Quiet proactive briefing | Brief prioritizes relevant issues and avoids repeated fake recommendations. |
| T18 | Natural-language scheduled routine | Customer confirms schedule, timezone, source and action policy; durable run follows. |
| T19 | Read/draft permission tiers | Permitted reads/drafts work; missing roles/scopes denied. |
| T20 | Approval-bound consequential write | Exact before/after, account, payload hash, expiry and decision checked. |
| T21 | Expired/stale approval denial | Modified, expired, wrong-target or replayed approval denied. |
| T22 | Bounded autonomous operation | Explicitly authorized low-risk action stays within limits; others held. |
| T23 | Ecommerce product and SEO | Source-backed content/category/identifier/variation mapping with validation. |
| T24 | Inventory and listing exception | Source-dated inventory issue prioritized without unsupported effect claims. |
| T25 | Orders/returns and PII | Only supported provider data and permissions used; sensitive fields protected. |
| T26 | Pricing and margin proposal | Verified costs/fees vs estimates distinguished; no fabricated MRP/profit. |
| T27 | Multichannel messaging intake | Authorized channel content normalized; unapproved personal chat access denied. |
| T28 | Live voice safe request | Authenticated voice can create tasks and narrate; writes require visual auth. |
| T29 | Cross-device task continuity | Conversation/work resumed across web/Windows/Android according to scopes. |
| T30 | Plan purchase and renewal | Verified payment events affect right plan and dates; no false success. |
| T31 | Upgrade, downgrade, cancellation | Entitlements change at disclosed effective time without hidden subscription. |
| T32 | Billing combined products | Shared account connection reuse, independent product rights, no duplicate slot billing. |
| T33 | Metering and hard limits | Weighted unit ledger atomic with concurrent requests and replay safety. |
| T34 | Payment webhook replay | Repeated processor event produces one ledger effect and correct entitlement. |
| T35 | Admin-only provider setup | Customers cannot register provider/models; admin tests credentials and routes. |
| T36 | Admin-only MCP tool publication | Discovered tool not customer available until risk/test/review/publish. |
| T37 | Admin skill and staff governance | Template/skill versioned, evaluated; prohibited escalation blocked. |
| T38 | Admin customer scoped support | No unrestricted impersonation, least privilege diagnostics and audit. |
| T39 | Admin billing reconciliation | Refund/adjustment and invoice follow verified processor records and authorization. |
| T40 | Admin operations and incident handling | Correlated task/provider incident, containment and verified restore. |
| T41 | Tenant isolation negative tests | Requests, files, memory, cache, search and tool calls cannot access other org. |
| T42 | Secrets and prompt injection defense | Untrusted catalog instructions cannot reveal keys or expand permissions. |
| T43 | Account/tool kill switch | Revocation stops new work and reconciles in-flight external effects. |
| T44 | Durable crash recovery | Worker restart restores checkpoint, no lost approval or duplicate writes. |
| T45 | Service quota/provider outage | Truthful degraded/blocked statuses and authorized fallback. |
| T46 | Responsive accessibility | Critical signup, chat, review and admin flows pass web WCAG target tests. |
| T47 | Backup and restore | Actual recoverability tested with documented recovery evidence. |
| T48 | Source provenance/search integrity | Lineage and authorization respected in reports, search and notifications. |
| T49 | Telegram source organization binding | Verified bot/user/chat/supplier mapped to correct authorized organization. |
| T50 | Telegram albums and grouping | Media album/captions grouped, ambiguous grouping reviewable. |
| T51 | Single listing draft from supplier | Valid source-grounded editable listing draft created from one supplier product. |
| T52 | Bulk grouping and variants | Multiple products and legitimate variant families grouped with per-item states. |
| T53 | Telegram replay dedup | Repeated updates/forwards do not duplicate ingestion jobs or marketplace writes. |
| T54 | Existing SKU protection | Existing account-specific listings detected; no blind duplicate create/overwrite. |
| T55 | Semantic match vs legitimate variants | Possible duplicates reviewed, new variants/marketplaces not falsely rejected. |
| T56 | Missing required source facts | Unsupported brand, fiber, identifiers, price or attributes block publishing. |
| T57 | Marketplace SEO and pricing validation | Per-marketplace rules, confirmed inputs, account targets, and price bounds checked. |
| T58 | Batch approval and autopilot policy | Exact eligible scope approved; opt-in bounded autopilot only when rules pass. |
| T59 | Partial failure and replay recovery | Retry only safe failed items, reconcile timeout, no duplicate submission. |
| T60 | Actual listing result verification | Separate request submission, provider processing, rejection, suppression and verified live. |

## Test evidence minimum
Each test requires fixture/sandbox or authorized real source, setup conditions, user/tenant identity, action and expected result, observed provider response, logs/trace IDs, permission/negative cases, verdict, timestamp and reviewer. Production acceptance must not count screenshots of mocked responses.


---

### Baseline source: 15_UX_ACCEPTANCE_CONTRACTS.md

# 114 Approved UX Acceptance Contracts
**Status:** All future acceptance checks; no tests run. 16 Chief AI + 20 MCP + 24 Listing + 30 Admin + 24 Global = 114. Detailed wording is normalized from approved descriptions and should be reconciled with any canonical acceptance workbook later.


## Chief AI 3A.3

| Test ID | Requirement |
|---|---|
| UX-01 | Chief AI is default AI Staff landing experience |
| UX-02 | One Chief AI identity across organized conversation threads |
| UX-03 | Compact brief shows only meaningful sourced findings |
| UX-04 | Conversation, tasks, approvals, reports link to same record |
| UX-05 | Structured messages show real plans/status/files/tables |
| UX-06 | Durable tasks continue independently of open chat |
| UX-07 | Exact scoped before-after approval review and execution |
| UX-08 | Insight source freshness and uncertainty explicit |
| UX-09 | Context inspector preserves conversation draft and state |
| UX-10 | Memory has scoped review/correction and safe provenance |
| UX-11 | Dynamic staff accessible without separate chatrooms |
| UX-12 | Telegram batch linked across Chief AI/Work/Approvals |
| UX-13 | Search and notifications respect org and permission |
| UX-14 | Responsive web/Windows/Android critical journeys |
| UX-15 | No fabricated tasks, progress or external success |
| UX-16 | Real visual, accessibility and usability tests required |

## Hosted MCP 3A.4

| Test ID | Requirement |
|---|---|
| MCP-UX01 | First-time seller guided setup |
| MCP-UX02 | Provider OAuth return preserves correct session/org |
| MCP-UX03 | Seller authorization distinct from real API verification |
| MCP-UX04 | Multi-marketplace seller/region and paid-slot mapping |
| MCP-UX05 | Multiple sellers never accidentally merge |
| MCP-UX06 | Separate external client grant and revocation |
| MCP-UX07 | Ready status needs real compatible client tool test |
| MCP-UX08 | Tool discovery limited to published effective rights |
| MCP-UX09 | Server-side approval for protected external writes |
| MCP-UX10 | Permission edits scoped client/account/capability |
| MCP-UX11 | Grant revocation blocks subsequent requests |
| MCP-UX12 | Seller reconnect verifies same identity |
| MCP-UX13 | Usage allowance, weights and warnings accurate |
| MCP-UX14 | Paid addon exact consent, entitlement and invoice |
| MCP-UX15 | Shared account connection with no double-slot charge |
| MCP-UX16 | Provider failure/recovery truthful and safe |
| MCP-UX17 | Mobile onboarding/account/revoke/billing usable |
| MCP-UX18 | Redacted diagnostic help and support routing |
| MCP-UX19 | Keyboard/focus/screen reader/touch semantics correct |
| MCP-UX20 | Visual/browser tests real workflows not mocked placeholders |

## Listing Automation 3A.5

| Test ID | Requirement |
|---|---|
| LA-UX01 | Telegram source setup verifies org/source permissions |
| LA-UX02 | Inbox shows actual media/source/status |
| LA-UX03 | AI product grouping flags ambiguity |
| LA-UX04 | Customer can split/merge/move assigned images |
| LA-UX05 | Single listing preserves confirmed sourced fields |
| LA-UX06 | Bulk table selection and filtering works at high volume |
| LA-UX07 | Canonical product/variation/supplier/listing separate |
| LA-UX08 | Telegram repeated events never create duplicate jobs |
| LA-UX09 | Existing seller SKU/listing detection before creation |
| LA-UX10 | Possible semantic duplicates show evidence and resolution |
| LA-UX11 | Legitimate variants/marketplaces not falsely blocked |
| LA-UX12 | Marketplace SEO/category/required attributes validated |
| LA-UX13 | Price proposals rely on confirmed costs/policy |
| LA-UX14 | Bulk edit avoids overwriting conflicting sourced attributes |
| LA-UX15 | Central immutable batch approval controls external writes |
| LA-UX16 | Full Autopilot opt-in with explicit bounded policy |
| LA-UX17 | Submitted processing verified live/rejected all distinct |
| LA-UX18 | Partial failure and retry do not duplicate consequential writes |
| LA-UX19 | Telegram and Chief AI reference one batch state |
| LA-UX20 | History/provenance and provider receipts accessible |
| LA-UX21 | Mobile single/bulk review and approval safe |
| LA-UX22 | Tenant/seller/marketplace isolation and rights tested |
| LA-UX23 | Usage/limits/extra costs explicitly disclosed |
| LA-UX24 | Actual visual, accessibility and operational E2E QA |

## Super Admin 3A.6

| Test ID | Requirement |
|---|---|
| SA-UX01 | Exactly eight primary Admin sections and role nav |
| SA-UX02 | Distinct privileged login/MFA and environment awareness |
| SA-UX03 | Admin search fully scoped to role and purpose |
| SA-UX04 | List filter/sort/scroll preserved to detail and back |
| SA-UX05 | Record shows identity/status/dependency/activity/audit |
| SA-UX06 | Provider setup verifies credentials and capabilities |
| SA-UX07 | Discovered model not published without tests/review |
| SA-UX08 | Model route impact/cost/data boundaries explicit |
| SA-UX09 | MCP registration protocol/auth/security tests required |
| SA-UX10 | Untrusted discovered server tools cannot auto-publish |
| SA-UX11 | Tool classification enforces read/write/sensitive restrictions |
| SA-UX12 | Skill/template register evaluate version/rollback |
| SA-UX13 | Dynamic staffing ceilings and history preserved |
| SA-UX14 | Plan Builder versions prices/allowances/contracts |
| SA-UX15 | Billing follows verified processor ledger not manual fake paid |
| SA-UX16 | Entitlement Explorer traces actual allowed/denied policy |
| SA-UX17 | Measured versus estimated/shared costs separated |
| SA-UX18 | Workflow task detail shows actual states/checkpoints/sources |
| SA-UX19 | Manual recovery idempotent, unknown writes reconciled |
| SA-UX20 | Admin permission enforcement server-side incl API |
| SA-UX21 | High-risk production changes use appropriate independent review |
| SA-UX22 | Customer support purpose-scoped audited access |
| SA-UX23 | Secrets never surfaced through routine UI/logging |
| SA-UX24 | Policy simulator performs no external action |
| SA-UX25 | Scoped kill switch blocks future work and reports in-flight |
| SA-UX26 | Incident traces telemetry/customer impact/recovery |
| SA-UX27 | Incident resolution verified and communicated accurately |
| SA-UX28 | Mobile triage with authentication and least privilege |
| SA-UX29 | Accessibility/status/error recovery design QA |
| SA-UX30 | Real browser/admin E2E tests before acceptance |

## Global 3A.7

| Test ID | Requirement |
|---|---|
| GUX01 | Contextual customer and 8-section admin nav consistency |
| GUX02 | Organization switch tenant isolation across UI and data |
| GUX03 | Product switch obeys entitlements |
| GUX04 | Deep links open exact authorized record |
| GUX05 | Permission-safe search index/result snippet and counts |
| GUX06 | Notifications dedup and use authoritative records |
| GUX07 | MCP-only customer reaches write approval |
| GUX08 | Customer and Admin approvals separate authorization domains |
| GUX09 | Universal status language maps precise domain states |
| GUX10 | External operations never falsely successful |
| GUX11 | Empty/loading/stale/offline/error/partial state contracts |
| GUX12 | Material changes show backend/provider verified result |
| GUX13 | Unsaved form/draft state protected |
| GUX14 | Concurrent edit/version conflicts handled safely |
| GUX15 | Desktop/tablet/mobile responsive navigation coherent |
| GUX16 | Listing workspace no duplicate mobile bottom bar |
| GUX17 | Cross-device tasks/approvals consistently server-backed |
| GUX18 | Accessible keyboard/focus/screen reader/contrast/motion |
| GUX19 | Market-specific language/currency/timezone semantics |
| GUX20 | Shared billing and account connections not duplicated |
| GUX21 | Support data access purpose-scoped |
| GUX22 | Admin production changes environment/impact explicit |
| GUX23 | Task/incident/approval/provider result traceable |
| GUX24 | Real devices/browser and accessibility testing required |


---

## Part III — 96-module implementation traceability

Every row has its own additional acceptance contract `AC-<module ID>`, whose assertions are the full module requirement in Part II plus the universal module acceptance baseline. The master/UX references below are anchors, not a claim that these broader scenarios alone exhaust a module. Work-package owner roles and dependencies are in Part I §14; contract numbers reference Part I sections. All rows: **specified; implementation not authorized; tests not run**. Cross-cutting W01/W11 controls apply to every package. UI requirements remain exactly as preserved; family-wide tests are mandatory, not just the sample anchors listed.

| Module / acceptance contract | Owner package | Part I contracts | Master tests | UX anchors |
|---|---|---|---|---|
| A01 Marketing Website / AC-A01 | W09 | §11 | T01,T05,T10 | GUX01 |
| A02 Product Education / AC-A02 | W09 | §11 | T08,T45,T48 | GUX11 |
| A03 Authentication / AC-A03 | W01 | §4-5 | T01,T02,T41 | GUX02 |
| A04 Organizations / AC-A04 | W01 | §3-5 | T01,T03,T41 | GUX02 |
| A05 Team Management / AC-A05 | W01 | §5 | T04,T20,T41 | SA-UX20 |
| A06 Hybrid Onboarding / AC-A06 | W09 | §4,11 | T08,T10 | MCP-UX01,UX-01 |
| A07 Business Context / AC-A07 | W05 | §3,9 | T10,T11 | UX-10 |
| A08 First-Value Activation / AC-A08 | W09 | §4,13 | T08,T15 | MCP-UX07,UX-08 |
| A09 Customer Support / AC-A09 | W09 | §5,12 | T38,T45 | SA-UX22,GUX21 |
| B01 Integration Catalog / AC-B01 | W04 | §4,13 | T36 | MCP-UX08 |
| B02 Provider Authorization / AC-B02 | W04 | §4-5,13 | T07 | MCP-UX02 |
| B03 Multi-Account Management / AC-B03 | W04 | §3,8 | T06 | MCP-UX04,MCP-UX05 |
| B04 Remote MCP Gateway / AC-B04 | W04 | §4-5,13 | T08,T19 | MCP-UX07,MCP-UX09 |
| B05 External AI Clients / AC-B05 | W04 | §4-5,13 | T08,T09 | MCP-UX06 |
| B06 MCP Tool Registry / AC-B06 | W03 | §3,5,13 | T36 | SA-UX10,SA-UX11 |
| B07 Tool Execution / AC-B07 | W04 | §4-6 | T19,T20,T44 | MCP-UX09 |
| B08 Permissions & Approvals / AC-B08 | W04 | §5 | T20,T21,T22 | MCP-UX09 |
| B09 Connection Lifecycle / AC-B09 | W04 | §4-6 | T07,T09,T43 | MCP-UX11,MCP-UX12 |
| B10 Reliability & Metering / AC-B10 | W04 | §6,8,12 | T33,T44,T45 | MCP-UX13,MCP-UX16 |
| B11 Connector Releases / AC-B11 | W03 | §3,5,14 | T36 | SA-UX09,SA-UX10 |
| C01 Chief AI Conversation / AC-C01 | W05 | §4,9,11 | T10 | UX-01,UX-02,UX-05 |
| C02 Business Understanding / AC-C02 | W05 | §3,9 | T10,T15 | UX-08 |
| C03 Memory Engine / AC-C03 | W05 | §3,9,12 | T11,T41 | UX-10 |
| C04 Dynamic Staffing / AC-C04 | W05 | §9 | T12,T13 | UX-11 |
| C05 Agent Templates / AC-C05 | W03 | §3,5,9 | T12,T37 | SA-UX12 |
| C06 Skills Engine / AC-C06 | W03 | §3,5,9 | T37,T42 | SA-UX12 |
| C07 Model Routing / AC-C07 | W05 | §9,13 | T35,T45 | SA-UX08 |
| C08 Task Planning / AC-C08 | W05 | §4,6,9 | T14 | UX-05 |
| C09 Multi-Agent Collaboration / AC-C09 | W05 | §6,9 | T14 | UX-11 |
| C10 Proactive Intelligence / AC-C10 | W05 | §9 | T16,T17 | UX-03 |
| C11 Events & Scheduling / AC-C11 | W05 | §6,9 | T18,T44 | UX-06 |
| C12 Approval Management / AC-C12 | W05 | §5 | T20,T21 | UX-07 |
| C13 Durable Execution / AC-C13 | W05 | §6 | T44 | UX-06,UX-15 |
| C14 Quality Evaluation / AC-C14 | W05 | §9,15 | T35,T37,T42 | SA-UX07,SA-UX12 |
| C15 Outcome Learning / AC-C15 | W05 | §9 | T15,T16 | UX-08 |
| C16 Multimodal Intelligence / AC-C16 | W05 | §7,9-10 | T27,T28,T42 | UX-05 |
| D01 Ecommerce Catalog / AC-D01 | W06 | §3,7 | T23 | LA-UX07 |
| D02 Product Listing & SEO / AC-D02 | W06 | §7 | T23,T57 | LA-UX05,LA-UX12 |
| D03 Variations & Bulk Operations / AC-D03 | W06 | §6-7 | T23,T52,T59 | LA-UX11,LA-UX14 |
| D04 Inventory Intelligence / AC-D04 | W06 | §7,9 | T24 | UX-08 |
| D05 Orders/Fulfillment/Returns / AC-D05 | W06 | §5,12-13 | T25 | MCP-UX08 |
| D06 Pricing Intelligence / AC-D06 | W06 | §5,7 | T26,T57 | LA-UX13 |
| D07 Advertising Intelligence / AC-D07 | W06 | §5,9,13 | T19,T20,T45 | UX-08 |
| D08 Settlements & Profitability / AC-D08 | W06 | §3,7,13 | T15,T26 | UX-08 |
| D09 Cross-Channel Operations / AC-D09 | W06 | §3,7,13 | T06,T15,T48 | GUX19 |
| D10 Sales & CRM / AC-D10 | W08 | §5,9,13 | T19,T20,T48 | UX-05 |
| D11 Marketing / AC-D11 | W08 | §5,9,13 | T19,T20,T48 | UX-05 |
| D12 Customer Support / AC-D12 | W08 | §5,9-10 | T19,T20,T27 | UX-05 |
| D13 Office & Productivity / AC-D13 | W08 | §5,9,13 | T18,T19,T20 | UX-05 |
| D14 Finance Analysis / AC-D14 | W08 | §5,9,12 | T19,T26,T42 | UX-08 |
| D15 Industry Templates / AC-D15 | W08 | §9,13 | T10,T15 | UX-08 |
| D16 AI Catalog-to-Marketplace Listing Automation / AC-D16 | W07 | §3-7,13 | T49,T50,T51,T52,T53,T54,T55,T56,T57,T58,T59,T60 | LA-UX01,LA-UX24 |
| E01 Chief AI Workspace / AC-E01 | W09 | §9,11 | T10 | UX-01,UX-09 |
| E02 Proactive Briefs / AC-E02 | W09 | §9,11 | T16,T17 | UX-03 |
| E03 Work Center / AC-E03 | W09 | §4,6,11 | T18,T44 | UX-04,UX-06 |
| E04 Approval Inbox / AC-E04 | W09 | §5,11 | T20,T21 | UX-07,GUX07 |
| E05 Insights & Reports / AC-E05 | W09 | §9,11 | T15,T48 | UX-08 |
| E06 Connections / AC-E06 | W09 | §4,11,13 | T07,T09 | MCP-UX12 |
| E07 AI Staff Management / AC-E07 | W09 | §9,11 | T12,T13 | UX-11 |
| E08 Account & Settings / AC-E08 | W09 | §5,8,12 | T03,T30,T31 | GUX20 |
| E09 Activity & Search / AC-E09 | W09 | §3-4,11 | T41,T48 | UX-13,GUX05,GUX06 |
| E10 Listing Automation Workspace / AC-E10 | W07 | §7,11 | T49,T50,T51,T52,T53,T54,T55,T56,T57,T58,T59,T60 | LA-UX01,LA-UX24 |
| F01 Product Plans / AC-F01 | W02 | §8 | T05,T30 | SA-UX14 |
| F02 Subscription Lifecycle / AC-F02 | W02 | §8 | T30,T31 | GUX20 |
| F03 Entitlements / AC-F03 | W02 | §5,8 | T19,T32,T33 | SA-UX16 |
| F04 Add-ons / AC-F04 | W02 | §8 | T06,T31 | MCP-UX14 |
| F05 Payment & Invoicing / AC-F05 | W02 | §4,8 | T30,T34 | SA-UX15 |
| F06 Usage Accounting / AC-F06 | W02 | §3,8 | T33,T34 | MCP-UX13 |
| F07 Billing Integrity / AC-F07 | W02 | §3,8 | T32,T34,T39 | SA-UX15 |
| F08 Profitability / AC-F08 | W02 | §8,13 | T26,T33 | SA-UX17 |
| G01 Customers / AC-G01 | W03 | §5,11-12 | T38 | SA-UX22 |
| G02 AI Providers & Models / AC-G02 | W03 | §3,5,9 | T35 | SA-UX06,SA-UX08 |
| G03 MCP Servers & Tool Registry / AC-G03 | W03 | §3,5,13 | T36 | SA-UX09,SA-UX11 |
| G04 AI Staff & Skills Governance / AC-G04 | W03 | §3,5,9 | T37 | SA-UX12,SA-UX13 |
| G05 Subscriptions & Billing / AC-G05 | W03 | §8 | T39 | SA-UX14,SA-UX17 |
| G06 Operations / AC-G06 | W03 | §6,12 | T40,T44 | SA-UX18,SA-UX19 |
| G07 Security & Audit / AC-G07 | W03 | §5,12 | T41,T42,T43 | SA-UX20,SA-UX24,SA-UX25 |
| G08 Incidents & Recovery / AC-G08 | W03 | §6,12 | T40,T47 | SA-UX26,SA-UX27 |
| H01 Multi-Tenant Isolation / AC-H01 | W01 | §3,5,12 | T41 | GUX02,GUX05 |
| H02 Authentication & RBAC / AC-H02 | W01 | §4-5 | T02,T04,T41 | SA-UX02,SA-UX20 |
| H03 Central Policy Gateway / AC-H03 | W01 | §5 | T19,T20,T21,T43 | SA-UX24,SA-UX25 |
| H04 Secrets Infrastructure / AC-H04 | W01 | §3,12 | T42 | SA-UX23 |
| H05 Data Governance / AC-H05 | W11 | §3,12 | T41,T47,T48 | GUX21 |
| H06 File & Media Security / AC-H06 | W11 | §7,12 | T42,T49,T56 | LA-UX01 |
| H07 Durable Infrastructure / AC-H07 | W11 | §3,6 | T44 | SA-UX19 |
| H08 Observability / AC-H08 | W11 | §4,12 | T40,T45,T48 | GUX23 |
| H09 Business Data Integrity / AC-H09 | W11 | §3,6-7 | T21,T44,T53,T59 | LA-UX18 |
| H10 Disaster Recovery / AC-H10 | W11 | §12 | T47 | SA-UX27 |
| H11 Release Engineering / AC-H11 | W11 | §5,6,12 | T35,T36,T37,T44 | SA-UX21 |
| H12 Quality & Accessibility / AC-H12 | W11 | §11,15 | T46 | UX-16,MCP-UX20,LA-UX24,SA-UX30,GUX24 |
| I01 Responsive Web / AC-I01 | W09 | §11 | T29,T46 | GUX15 |
| I02 Windows App / AC-I02 | W10 | §10-11 | T29,T46 | UX-14,GUX17 |
| I03 Android App / AC-I03 | W10 | §10-11 | T29,T46 | UX-14,GUX17 |
| I04 Messaging Channels / AC-I04 | W10 | §7,10,13 | T27,T49 | GUX06 |
| I05 Live Voice / AC-I05 | W10 | §9-10,13 | T28 | UX-14 |
| I06 Telegram Supplier Catalog Intake / AC-I06 | W07 | §7,10,13 | T49,T50,T53 | LA-UX01,LA-UX08 |

### Evidence handoff and stop boundary

The next activity is implementation only after the owner explicitly authorizes coding. Preserve this document and source version in the implementation handoff. Start W00 audit/compatibility, use approved scopes for any real API calls and stop at financial/production/external-write authority boundaries. Routine planning choices need no repeated founder approvals. No request to approve individual routine decisions is pending.

### Source integrity record

The supplied Complete Work Pack manifest validated all28 entries with no byte/hash mismatch. The following15 baseline chapters are preserved byte-for-byte as text content inside Part II; headings/separators outside their content are added for navigation. CSV registers supplied96 modules,60 master scenarios and114 UX contracts. Record exact caveats on reconstructed/normalized wording.

| Source chapter | SHA256 |
|---|---|
| 01_MASTER_PRODUCT_SPEC.md | `d08b4fbeb97befd35660c0b1ae3052e84c049b7fbc58cd41d1e03086c16a5eb0` |
| 02_APPROVED_DECISIONS_AND_PRECEDENCE.md | `22099dcb86a7b2c203e39d2c93df4ce9b667615784d96e8201880a6ccc4c94dd` |
| 03_FROZEN_96_MODULE_REGISTER.md | `85bae191c54ce0ed8d0d72e701de6d184f5963a608b5e303d758222cccf694af` |
| 04_UX_MARKETING_WEBSITE_3A2.md | `bbe560b55281dd4599dc607844538a8cfeca9be9fe3a3244efdafd85dae75617` |
| 05_UX_CHIEF_AI_WORKSPACE_3A3.md | `0e239c275625f73f95a1a7e32e9b0fa319c715e0b965e7586d91918c537aac9f` |
| 06_UX_HOSTED_MCP_3A4.md | `63d8848ae9985ddb17555017c38d0754cab0163f385d23e2c44a24101bfa5d88` |
| 07_UX_TELEGRAM_LISTING_AUTOMATION_3A5.md | `c85aed3158c4ec986cf12edbe3961383d247fa69b4e405994d646baa6cbb2bb1` |
| 08_UX_SUPER_ADMIN_3A6.md | `51b415ab68852537df60dc51cc6380da8206bbfea59115f463da5492cc0a741c` |
| 09_UX_GLOBAL_3A7.md | `cf621b57b5eee642bcb2e45a8f23d4ebbe3ffb1e5ac5fbbc04474b84d63dba9f` |
| 10_VISUAL_SYSTEM_3B_MASCOT_3C_LAYOUTS_3D.md | `29718450d0cc44e6d212deda085ee9f40146b8425ab453b9e3b321623cd68d36` |
| 11_TECH_ARCH_DATA_SECURITY_CONTRACTS.md | `4a6c4db12172e73b9b555444fde49779f805627056b1756d59c08fd0b2cc5af0` |
| 12_COMMERCIAL_BILLING_PRICING.md | `01c3456783fe90b5ba43ab457c1707fe2bc98177ebdcbbb8c0cf8a46a6a11d19` |
| 13_CRITICAL_JOURNEYS_AND_STATE_MACHINES.md | `32f904dbb0a3478b4228e08cdae47534ecd1dfba8c7bbdf3c40ec676eb588af9` |
| 14_MASTER_60_E2E_ACCEPTANCE.md | `3f609b7e3454f0d6263caf46cca3ffd435dead8ad3f4a0fb30d5406e8a8dee30` |
| 15_UX_ACCEPTANCE_CONTRACTS.md | `2c2bdbf115a77493e2defdfa654e4e9ea700936b73d2ed70c33d33e46c3eb5f1` |

### Consolidation changelog

- v1.1,18-Oct-2026: ingested short handoff and Complete Work Pack; retained all96 modules and supplied60+114 contracts, including original caveats.
- Added R01–R12 planning decisions, schemas/interfaces, approval/policy/idempotency/reconciliation rules, shared-slot algebra and examples, native/client/channel design and cost/privacy/operational targets.
- Added G01–G10 evidence gates and primary-source bibliography; no sandbox, device, seller, billing, deployment or product test success claimed.
- Added W00–W11 dependency plan and per-module AC ownership; preserved complete UX chapters and exact eight/six/nine navigation counts.
- Added numeric color-pair checks; rendered design remains unverified. No application code, dependencies, repo changes or production actions performed.


## Part IV — Complete UX ownership and evidence crosswalk

**Audit F02 resolution:** all114 supplied UX IDs have one explicit primary AC module and package owner. The original96-row Part III sample anchors remain unchanged; this crosswalk is the exhaustive UX tracking matrix. Primary owner coordinates dependent packages; it does not narrow the requirement or remove cross-surface checks. Windows/Android or common-platform requirements still cover all named devices even where one primary module owns acceptance.

**Artifacts below are expected future paths, not files already generated or test passes.** Each directory must contain result.json with environment/version/fixture/principal/expected/observed/verdict/reviewer, a redacted trace.json and appropriate screenshot/video/accessibility evidence. Use no private customer details or raw secrets in public evidence. Actual artifact URI, digest, review time and verdict are populated only when verification runs. Default status is NOT RUN for every row; blocked dependencies stay linked to their DEP IDs and package rather than disappearing from scope.

| UX ID | Preserved requirement | Primary AC module | Package owner | Expected evidence directory | Status |
|---|---|---|---|---|---|
| UX-01 | Chief AI is default AI Staff landing experience | AC-E01 | W09 | `evidence/ux/UX-01/` | NOT RUN |
| UX-02 | One Chief AI identity across organized conversation threads | AC-C01 | W05 | `evidence/ux/UX-02/` | NOT RUN |
| UX-03 | Compact brief shows only meaningful sourced findings | AC-E02 | W09 | `evidence/ux/UX-03/` | NOT RUN |
| UX-04 | Conversation, tasks, approvals, reports link to same record | AC-E03 | W09 | `evidence/ux/UX-04/` | NOT RUN |
| UX-05 | Structured messages show real plans/status/files/tables | AC-C01 | W05 | `evidence/ux/UX-05/` | NOT RUN |
| UX-06 | Durable tasks continue independently of open chat | AC-C13 | W05 | `evidence/ux/UX-06/` | NOT RUN |
| UX-07 | Exact scoped before-after approval review and execution | AC-C12 | W05 | `evidence/ux/UX-07/` | NOT RUN |
| UX-08 | Insight source freshness and uncertainty explicit | AC-E05 | W09 | `evidence/ux/UX-08/` | NOT RUN |
| UX-09 | Context inspector preserves conversation draft and state | AC-E01 | W09 | `evidence/ux/UX-09/` | NOT RUN |
| UX-10 | Memory has scoped review/correction and safe provenance | AC-C03 | W05 | `evidence/ux/UX-10/` | NOT RUN |
| UX-11 | Dynamic staff accessible without separate chatrooms | AC-E07 | W09 | `evidence/ux/UX-11/` | NOT RUN |
| UX-12 | Telegram batch linked across Chief AI/Work/Approvals | AC-D16 | W07 | `evidence/ux/UX-12/` | NOT RUN |
| UX-13 | Search and notifications respect org and permission | AC-E09 | W09 | `evidence/ux/UX-13/` | NOT RUN |
| UX-14 | Responsive web/Windows/Android critical journeys | AC-I03 | W10 | `evidence/ux/UX-14/` | NOT RUN |
| UX-15 | No fabricated tasks, progress or external success | AC-C13 | W05 | `evidence/ux/UX-15/` | NOT RUN |
| UX-16 | Real visual, accessibility and usability tests required | AC-H12 | W11 | `evidence/ux/UX-16/` | NOT RUN |
| MCP-UX01 | First-time seller guided setup | AC-B02 | W04 | `evidence/ux/MCP-UX01/` | NOT RUN |
| MCP-UX02 | Provider OAuth return preserves correct session/org | AC-B02 | W04 | `evidence/ux/MCP-UX02/` | NOT RUN |
| MCP-UX03 | Seller authorization distinct from real API verification | AC-B09 | W04 | `evidence/ux/MCP-UX03/` | NOT RUN |
| MCP-UX04 | Multi-marketplace seller/region and paid-slot mapping | AC-B03 | W04 | `evidence/ux/MCP-UX04/` | NOT RUN |
| MCP-UX05 | Multiple sellers never accidentally merge | AC-B03 | W04 | `evidence/ux/MCP-UX05/` | NOT RUN |
| MCP-UX06 | Separate external client grant and revocation | AC-B05 | W04 | `evidence/ux/MCP-UX06/` | NOT RUN |
| MCP-UX07 | Ready status needs real compatible client tool test | AC-B05 | W04 | `evidence/ux/MCP-UX07/` | NOT RUN |
| MCP-UX08 | Tool discovery limited to published effective rights | AC-B06 | W03 | `evidence/ux/MCP-UX08/` | NOT RUN |
| MCP-UX09 | Server-side approval for protected external writes | AC-B08 | W04 | `evidence/ux/MCP-UX09/` | NOT RUN |
| MCP-UX10 | Permission edits scoped client/account/capability | AC-B08 | W04 | `evidence/ux/MCP-UX10/` | NOT RUN |
| MCP-UX11 | Grant revocation blocks subsequent requests | AC-B09 | W04 | `evidence/ux/MCP-UX11/` | NOT RUN |
| MCP-UX12 | Seller reconnect verifies same identity | AC-B09 | W04 | `evidence/ux/MCP-UX12/` | NOT RUN |
| MCP-UX13 | Usage allowance, weights and warnings accurate | AC-B10 | W04 | `evidence/ux/MCP-UX13/` | NOT RUN |
| MCP-UX14 | Paid addon exact consent, entitlement and invoice | AC-F04 | W02 | `evidence/ux/MCP-UX14/` | NOT RUN |
| MCP-UX15 | Shared account connection with no double-slot charge | AC-F03 | W02 | `evidence/ux/MCP-UX15/` | NOT RUN |
| MCP-UX16 | Provider failure/recovery truthful and safe | AC-B10 | W04 | `evidence/ux/MCP-UX16/` | NOT RUN |
| MCP-UX17 | Mobile onboarding/account/revoke/billing usable | AC-I03 | W10 | `evidence/ux/MCP-UX17/` | NOT RUN |
| MCP-UX18 | Redacted diagnostic help and support routing | AC-A09 | W09 | `evidence/ux/MCP-UX18/` | NOT RUN |
| MCP-UX19 | Keyboard/focus/screen reader/touch semantics correct | AC-H12 | W11 | `evidence/ux/MCP-UX19/` | NOT RUN |
| MCP-UX20 | Visual/browser tests real workflows not mocked placeholders | AC-H12 | W11 | `evidence/ux/MCP-UX20/` | NOT RUN |
| LA-UX01 | Telegram source setup verifies org/source permissions | AC-I06 | W07 | `evidence/ux/LA-UX01/` | NOT RUN |
| LA-UX02 | Inbox shows actual media/source/status | AC-E10 | W07 | `evidence/ux/LA-UX02/` | NOT RUN |
| LA-UX03 | AI product grouping flags ambiguity | AC-D16 | W07 | `evidence/ux/LA-UX03/` | NOT RUN |
| LA-UX04 | Customer can split/merge/move assigned images | AC-E10 | W07 | `evidence/ux/LA-UX04/` | NOT RUN |
| LA-UX05 | Single listing preserves confirmed sourced fields | AC-D02 | W06 | `evidence/ux/LA-UX05/` | NOT RUN |
| LA-UX06 | Bulk table selection and filtering works at high volume | AC-E10 | W07 | `evidence/ux/LA-UX06/` | NOT RUN |
| LA-UX07 | Canonical product/variation/supplier/listing separate | AC-D01 | W06 | `evidence/ux/LA-UX07/` | NOT RUN |
| LA-UX08 | Telegram repeated events never create duplicate jobs | AC-I06 | W07 | `evidence/ux/LA-UX08/` | NOT RUN |
| LA-UX09 | Existing seller SKU/listing detection before creation | AC-D16 | W07 | `evidence/ux/LA-UX09/` | NOT RUN |
| LA-UX10 | Possible semantic duplicates show evidence and resolution | AC-D16 | W07 | `evidence/ux/LA-UX10/` | NOT RUN |
| LA-UX11 | Legitimate variants/marketplaces not falsely blocked | AC-D03 | W06 | `evidence/ux/LA-UX11/` | NOT RUN |
| LA-UX12 | Marketplace SEO/category/required attributes validated | AC-D02 | W06 | `evidence/ux/LA-UX12/` | NOT RUN |
| LA-UX13 | Price proposals rely on confirmed costs/policy | AC-D06 | W06 | `evidence/ux/LA-UX13/` | NOT RUN |
| LA-UX14 | Bulk edit avoids overwriting conflicting sourced attributes | AC-D03 | W06 | `evidence/ux/LA-UX14/` | NOT RUN |
| LA-UX15 | Central immutable batch approval controls external writes | AC-C12 | W05 | `evidence/ux/LA-UX15/` | NOT RUN |
| LA-UX16 | Full Autopilot opt-in with explicit bounded policy | AC-D16 | W07 | `evidence/ux/LA-UX16/` | NOT RUN |
| LA-UX17 | Submitted processing verified live/rejected all distinct | AC-D16 | W07 | `evidence/ux/LA-UX17/` | NOT RUN |
| LA-UX18 | Partial failure and retry do not duplicate consequential writes | AC-D16 | W07 | `evidence/ux/LA-UX18/` | NOT RUN |
| LA-UX19 | Telegram and Chief AI reference one batch state | AC-D16 | W07 | `evidence/ux/LA-UX19/` | NOT RUN |
| LA-UX20 | History/provenance and provider receipts accessible | AC-E10 | W07 | `evidence/ux/LA-UX20/` | NOT RUN |
| LA-UX21 | Mobile single/bulk review and approval safe | AC-I03 | W10 | `evidence/ux/LA-UX21/` | NOT RUN |
| LA-UX22 | Tenant/seller/marketplace isolation and rights tested | AC-H01 | W01 | `evidence/ux/LA-UX22/` | NOT RUN |
| LA-UX23 | Usage/limits/extra costs explicitly disclosed | AC-F06 | W02 | `evidence/ux/LA-UX23/` | NOT RUN |
| LA-UX24 | Actual visual, accessibility and operational E2E QA | AC-H12 | W11 | `evidence/ux/LA-UX24/` | NOT RUN |
| SA-UX01 | Exactly eight primary Admin sections and role nav | AC-G06 | W03 | `evidence/ux/SA-UX01/` | NOT RUN |
| SA-UX02 | Distinct privileged login/MFA and environment awareness | AC-H02 | W01 | `evidence/ux/SA-UX02/` | NOT RUN |
| SA-UX03 | Admin search fully scoped to role and purpose | AC-G07 | W03 | `evidence/ux/SA-UX03/` | NOT RUN |
| SA-UX04 | List filter/sort/scroll preserved to detail and back | AC-G06 | W03 | `evidence/ux/SA-UX04/` | NOT RUN |
| SA-UX05 | Record shows identity/status/dependency/activity/audit | AC-G03 | W03 | `evidence/ux/SA-UX05/` | NOT RUN |
| SA-UX06 | Provider setup verifies credentials and capabilities | AC-G02 | W03 | `evidence/ux/SA-UX06/` | NOT RUN |
| SA-UX07 | Discovered model not published without tests/review | AC-G02 | W03 | `evidence/ux/SA-UX07/` | NOT RUN |
| SA-UX08 | Model route impact/cost/data boundaries explicit | AC-G02 | W03 | `evidence/ux/SA-UX08/` | NOT RUN |
| SA-UX09 | MCP registration protocol/auth/security tests required | AC-G03 | W03 | `evidence/ux/SA-UX09/` | NOT RUN |
| SA-UX10 | Untrusted discovered server tools cannot auto-publish | AC-G03 | W03 | `evidence/ux/SA-UX10/` | NOT RUN |
| SA-UX11 | Tool classification enforces read/write/sensitive restrictions | AC-G03 | W03 | `evidence/ux/SA-UX11/` | NOT RUN |
| SA-UX12 | Skill/template register evaluate version/rollback | AC-G04 | W03 | `evidence/ux/SA-UX12/` | NOT RUN |
| SA-UX13 | Dynamic staffing ceilings and history preserved | AC-G04 | W03 | `evidence/ux/SA-UX13/` | NOT RUN |
| SA-UX14 | Plan Builder versions prices/allowances/contracts | AC-G05 | W03 | `evidence/ux/SA-UX14/` | NOT RUN |
| SA-UX15 | Billing follows verified processor ledger not manual fake paid | AC-G05 | W03 | `evidence/ux/SA-UX15/` | NOT RUN |
| SA-UX16 | Entitlement Explorer traces actual allowed/denied policy | AC-F03 | W02 | `evidence/ux/SA-UX16/` | NOT RUN |
| SA-UX17 | Measured versus estimated/shared costs separated | AC-F08 | W02 | `evidence/ux/SA-UX17/` | NOT RUN |
| SA-UX18 | Workflow task detail shows actual states/checkpoints/sources | AC-G06 | W03 | `evidence/ux/SA-UX18/` | NOT RUN |
| SA-UX19 | Manual recovery idempotent, unknown writes reconciled | AC-G06 | W03 | `evidence/ux/SA-UX19/` | NOT RUN |
| SA-UX20 | Admin permission enforcement server-side incl API | AC-H02 | W01 | `evidence/ux/SA-UX20/` | NOT RUN |
| SA-UX21 | High-risk production changes use appropriate independent review | AC-G07 | W03 | `evidence/ux/SA-UX21/` | NOT RUN |
| SA-UX22 | Customer support purpose-scoped audited access | AC-G01 | W03 | `evidence/ux/SA-UX22/` | NOT RUN |
| SA-UX23 | Secrets never surfaced through routine UI/logging | AC-H04 | W01 | `evidence/ux/SA-UX23/` | NOT RUN |
| SA-UX24 | Policy simulator performs no external action | AC-G07 | W03 | `evidence/ux/SA-UX24/` | NOT RUN |
| SA-UX25 | Scoped kill switch blocks future work and reports in-flight | AC-G07 | W03 | `evidence/ux/SA-UX25/` | NOT RUN |
| SA-UX26 | Incident traces telemetry/customer impact/recovery | AC-G08 | W03 | `evidence/ux/SA-UX26/` | NOT RUN |
| SA-UX27 | Incident resolution verified and communicated accurately | AC-G08 | W03 | `evidence/ux/SA-UX27/` | NOT RUN |
| SA-UX28 | Mobile triage with authentication and least privilege | AC-I03 | W10 | `evidence/ux/SA-UX28/` | NOT RUN |
| SA-UX29 | Accessibility/status/error recovery design QA | AC-H12 | W11 | `evidence/ux/SA-UX29/` | NOT RUN |
| SA-UX30 | Real browser/admin E2E tests before acceptance | AC-H12 | W11 | `evidence/ux/SA-UX30/` | NOT RUN |
| GUX01 | Contextual customer and 8-section admin nav consistency | AC-E01 | W09 | `evidence/ux/GUX01/` | NOT RUN |
| GUX02 | Organization switch tenant isolation across UI and data | AC-H01 | W01 | `evidence/ux/GUX02/` | NOT RUN |
| GUX03 | Product switch obeys entitlements | AC-F03 | W02 | `evidence/ux/GUX03/` | NOT RUN |
| GUX04 | Deep links open exact authorized record | AC-E09 | W09 | `evidence/ux/GUX04/` | NOT RUN |
| GUX05 | Permission-safe search index/result snippet and counts | AC-E09 | W09 | `evidence/ux/GUX05/` | NOT RUN |
| GUX06 | Notifications dedup and use authoritative records | AC-E09 | W09 | `evidence/ux/GUX06/` | NOT RUN |
| GUX07 | MCP-only customer reaches write approval | AC-E04 | W09 | `evidence/ux/GUX07/` | NOT RUN |
| GUX08 | Customer and Admin approvals separate authorization domains | AC-G07 | W03 | `evidence/ux/GUX08/` | NOT RUN |
| GUX09 | Universal status language maps precise domain states | AC-C13 | W05 | `evidence/ux/GUX09/` | NOT RUN |
| GUX10 | External operations never falsely successful | AC-B07 | W04 | `evidence/ux/GUX10/` | NOT RUN |
| GUX11 | Empty/loading/stale/offline/error/partial state contracts | AC-E01 | W09 | `evidence/ux/GUX11/` | NOT RUN |
| GUX12 | Material changes show backend/provider verified result | AC-B07 | W04 | `evidence/ux/GUX12/` | NOT RUN |
| GUX13 | Unsaved form/draft state protected | AC-E08 | W09 | `evidence/ux/GUX13/` | NOT RUN |
| GUX14 | Concurrent edit/version conflicts handled safely | AC-H09 | W11 | `evidence/ux/GUX14/` | NOT RUN |
| GUX15 | Desktop/tablet/mobile responsive navigation coherent | AC-I01 | W09 | `evidence/ux/GUX15/` | NOT RUN |
| GUX16 | Listing workspace no duplicate mobile bottom bar | AC-E10 | W07 | `evidence/ux/GUX16/` | NOT RUN |
| GUX17 | Cross-device tasks/approvals consistently server-backed | AC-C13 | W05 | `evidence/ux/GUX17/` | NOT RUN |
| GUX18 | Accessible keyboard/focus/screen reader/contrast/motion | AC-H12 | W11 | `evidence/ux/GUX18/` | NOT RUN |
| GUX19 | Market-specific language/currency/timezone semantics | AC-I01 | W09 | `evidence/ux/GUX19/` | NOT RUN |
| GUX20 | Shared billing and account connections not duplicated | AC-F03 | W02 | `evidence/ux/GUX20/` | NOT RUN |
| GUX21 | Support data access purpose-scoped | AC-G01 | W03 | `evidence/ux/GUX21/` | NOT RUN |
| GUX22 | Admin production changes environment/impact explicit | AC-G07 | W03 | `evidence/ux/GUX22/` | NOT RUN |
| GUX23 | Task/incident/approval/provider result traceable | AC-H08 | W11 | `evidence/ux/GUX23/` | NOT RUN |
| GUX24 | Real devices/browser and accessibility testing required | AC-H12 | W11 | `evidence/ux/GUX24/` | NOT RUN |

### Audit dispositions and provenance

| Finding | Disposition in v1.1.1 | Evidence boundary |
|---|---|---|
| F01 Namespace collision | Current proof-gate references use DEP-01–DEP-10; §18 provides one context-specific migration alias index; frozen G01–G08 modules untouched | Documentation check only; no tracker or application created |
| F02 UX ownership gaps | All114 UX IDs explicitly assigned to a primary AC and package with future evidence paths | No UX tests executed; the former76 sample anchors remain valid |
| F03 Historical wording provenance | Preserved caveat: T01–T48 wording reconstructed and UX normalized in supplied pack; original verbatim source not recovered | Reconcile if authentic older workbook is later provided; no such workbook assumed |
| Canonical JSON observation | §19 pins BT-APPROVAL-JCS-1 and exact tool-version replay rules plus future conformance tests | RFC documented; application serialization and replay NOT TESTED |
| Read-only repo audit | Remains W00 when an actual repository/environment is supplied or accessible | Scratch planning files are not a product repository; no private repo inspected |

**Revision source:** v1.1 SHA256 `3a82b39359db69d7c6be7cf5a64539be6fa26e55cbc0e8be787017c8399f01a1`, matching the supplied audit exactly. The audit document is review input, not application test evidence. Supplied baseline15 chapters and all96/60/114 requirements remain preserved. This revision supersedes v1.1 for current planning contracts; v1.1 stays unchanged as history.

**v1.1.1 changelog,18-Oct-2026:** document-only namespace/ownership corrections, approval serialization/replay precision and audit dispositions. No scope or approved-price change; slot packaging remains provisional pending DEP-06/DEP-07; retention/SLO/native choices remain planning settings pending proof. No application coding, source-repository edits, installation, external writes, spend or deployment authorized/performed.
