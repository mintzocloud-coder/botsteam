# W05 initial executable slice

Implemented bounded delegation, source/ACL memory filtering, source-backed briefs, budget checkpoint, official Mastra activity adapter, official Temporal approval-signal workflow, effect-reconciliation contracts and worker composition boundary. Node 24.19.0 unit tests cover pure safety contracts. These are partial W05 behaviors, not completed module/E2E claims.

Exact registry resolution 2026-10-17 UTC: @temporalio/workflow/worker/client 1.24.0; @mastra/core 1.78.0. Package lockfiles record transitive versions. No provider model invocation or marketplace call made.

Open evidence: Temporal server/test server restart/replay integration, durable DB effect journal activities, role/policy implementation binding, model route budgets/accounting, schedule DST/missed-run integration, staff lifecycle persistence, deletion cache invalidation, actual provider availability. Workflow source alone does not prove restart safety. DEP-01 remains open.

Validation: `node --test packages/ai/*.test.mjs services/workers/*.test.mjs` 7 passed; official SDK imports succeeded; `bundleWorkflowCode` compiled workflow successfully (1,651,264 bytes). Bundle compilation is not replay/restart proof.

## Subsequent runtime proof

Installed official @temporalio/testing 1.24.0 and ran its actual local Temporal CLI 1.9.1/server 1.32.0. Integration test reached approval wait, shut down first worker, started second worker, signaled exact approval, replayed history and completed with one fixture dispatch and independent fixture observation. Local test server uses in-memory persistence: worker restart proved; server restart, production storage and cross-version migration remain unproved. No marketplace API invoked.

Actual official Mastra Agent executed a local LanguageModelV2 fixture through `agent.generate`; returned supplied fixture text and route/model versions, one call. This proves SDK fixture execution, not live provider correctness/cost bounds.

Review hardening: fail closed on NaN/missing/infinite task budget/deadline/steps and approval expiry; preserve schema/connector/policy bindings when supplied; versioned task projection validates legal transitions and evidence reference arrays. Evidence authenticity remains responsibility of authoritative activity/data adapters; arbitrary user evidence must never be passed as verified observation.

## W05 lifecycle and routine slice

Added PostgreSQL/PGlite persisted approved template version publication/revocation; dynamic active staff reuse/retirement; existing task-owner preservation; tenant aggregate staff budget lock; template/tool scope bounds. Source findings require caller-resolved authorized evidence refs and allowed viewers, preserve estimate labeling through `estimated_impact`, reject fabricated realized results and same-revision content changes, deduplicate by tenant/routine/signal/source revision, and support ACL-filtered snooze/dismiss without mutating routine configuration. Dedicated transaction interface required; migration/runtime credentials remain separate. PGlite 0.5.10 matches installed coordinator runtime and is test-only.

Temporal `createReadOnlyRoutine` owns schedule creation; scheduled workflow has observation/finding activities only, no dispatch path. Catch-up window currently restricted to one minute and overlap SKIP; full approved latest-read-only catch-up, DST first repeated occurrence policy, quiet hours, persistent routine registry, server-side source ACL resolution and source/model/cost evaluations remain integration gaps. No claim that a source reference itself proves provider truth or model budget enforcement. Trusted principal objects must be composed from authenticated current permissions, never accepted from request/model data.

## Durable outbox → Temporal start boundary

`startGovernedTask(client,event)` validates the shared `eventSchema` and exact `task.queued` payload refs, rejects tenant/task mismatches and extra unsafe payload fields, derives stable UUID-case-normalized tenant/task workflow ID, starts official Temporal workflow with duplicate reuse rejected, and acknowledges only official duplicate-start exceptions matching that exact workflow ID. Other transport/errors propagate so outbox remains unpublished. Workflow args contain only tenant/task/command refs. Command lookup and authority stay in tenant-bound activities.

Validation: four adapter fixture tests pass; actual Temporal local server accepted first start, rejected/acknowledged repeated start while open and after test-only termination. Prior approval-wait worker-restart runtime test also passes (two actual-server tests, no skips). This is worker/server integration evidence for local non-production fixtures, not provider or server-restart/production persistence proof.

## Known unpatched transitive moderate vulnerability

GHSA-hp3w-g68c-fv3c (CVE-2026-97058), source https://github.com/advisories/GHSA-hp3w-g68c-fv3c, reviewed 2026-10-18: affects sprintf-js <=1.1.3; advisory explicitly lists no patched versions. npm registry latest sprintf-js is 1.1.3 and gray-matter is 4.0.3. Installed chain is @mastra/core 1.78.0 → gray-matter 4.0.3 → js-yaml 3.15.2 → argparse 1.0.10 → sprintf-js 1.0.3. No Mastra downgrade or misleading override applied; vulnerability remains open.

Source inspection: gray-matter/lib/engines.js uses js-yaml safeLoad/safeDump (removed by js-yaml4); js-yaml/bin/js-yaml.js uses argparse1 addArgument/parseArgs/Const (incompatible with argparse2). sprintf is referenced by argparse help formatting. Runtime probe parsed ordinary YAML front matter through gray-matter and inspected CommonJS require.cache: argparseLoaded=false, sprintfLoaded=false. Official Mastra fixture test passed afterward. This supports non-reachability through that tested runtime path only; it does not prove all future skills/provider paths safe. Untrusted skill engines and dependency CLIs must not be enabled implicitly. Monitor upstream patch; audit exception must remain explicit and high/critical gates enforced.

## Reference-only approval wakeup and dispatch authority

Approval signals now carry only `approvalRef` and `decisionRef`. `resolveApprovalDecision` is a required server adapter for approval workflows; it must resolve the persisted decision under tenant + exact intent + decision ID and return immutable approval bindings. Signal content itself never grants approval. `signalApprovalDecision` accepts a trusted `approval.decided` outbox envelope whose aggregate is the task and whose exact payload is `{organizationId,taskRef,approvalRef,decisionRef}`; transport/missing-workflow errors propagate so the producer retains its outbox row. Central API decision persistence/outbox production remains coordinator integration work.

Persisted activity rechecks derive the original actor from the tenant-bound task, require the server runtime gate, and recheck immediately before dispatch. Missing runtime gate fails closed before analysis/planning/dispatch. Rejected or invalid persisted approvals close the task as failed without dispatch. This workflow history change requires a new workflow deployment/version or draining existing histories before production rollout; cross-version replay has not been proved.

Targeted evidence: actual PGlite staff migration installs routine outbox and policies; source newline concern did not reproduce. Unit fixtures cover actor spoofing, paused/missing gate, revoked dispatch authority and reference-only decision lookup/signal envelopes. Actual local Temporal fixture proves reference-only decision resolution after worker restart, plus duplicate start rejection; local server persistence is in-memory. No provider/model/marketplace calls or paid operations.
