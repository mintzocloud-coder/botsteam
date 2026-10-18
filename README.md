# BotsTeam 2.0

Cloud, non-production implementation of the approved 96-module specification. This repository is **in progress**, not an engineering-complete product. All 96 modules, 60 master scenarios, 114 UX requirements and DEP-01–DEP-10 remain required. See `checkpoints/engineering.json` for verified evidence, unresolved work and resume instructions.

## Verify

Use Node 24 in the cloud workspace:

```sh
npm ci --ignore-scripts
npm run check
npm test
npm run build --workspace=@botsteam/web
npm run build --workspace=@botsteam/native
npm run verify:http
```

Tests include real PostgreSQL WASM isolation/persistence, official Better Auth, official MCP loopback HTTP, offline model SDK fixtures and actual Temporal test-server execution. Fixture evidence does not establish a real seller, model-provider or payment capability. Browser tests are separate (`npm run test:browser --workspace=@botsteam/web`) and require a Chromium binary; its download was blocked in the observed environment. Native Vite output is not a Windows/Android binary.

## Cloud development composition

Start the API and web processes in the same cloud network namespace. The test probe starts and stops its services in one cloud network namespace. Both bind to loopback; no hosting or deployment is performed:

```sh
BOTSTEAM_WEB_ORIGIN=http://127.0.0.1:4300 npm run dev:api
BOTSTEAM_WEB_ORIGIN=http://127.0.0.1:4300 API_ORIGIN=http://127.0.0.1:4100 BOTSTEAM_ENV=non-production npm run dev --workspace=@botsteam/web -- --port 4300 --hostname 127.0.0.1
```

`BOTSTEAM_FIXTURE_AI_STAFF=1` on the API explicitly grants development-only AI Staff rights. This never represents a paid subscription. Without it, task creation is denied until authoritative entitlements are configured. Auth and task data persist in ignored `.dev/postgres`; a mode-0600 generated identity secret stays in `.dev` and is excluded from exports. Do not use these database-owner credentials or fixture rights in production.

The development composition supports real cookie signup/login, organization membership and durable queued tasks. Temporal worker/activity wiring is independently exercised by the integrated pipeline test; the development server does not invent worker results or silently start a model/provider. Unconfigured tasks remain queued.

## Boundaries

Production deployment, real marketplace writes, customer-account changes and purchases are not authorized. Finance writes remain disabled. Real OAuth/client interoperability, payment checkout, seller capabilities, provider economics, AV/object storage, native devices, visual QA and production operations remain proof gates. Known npm audit findings and scoped evidence are recorded in `services/workers/STATUS.md`; do not use a major dependency downgrade as an alleged fix.

CI workflows are prepared, not claimed executed on GitHub. The connected GitHub search returned no BotsTeam repository and exposed no repository-create operation. The export includes Git history and a machine-readable checkpoint so development can resume without a local Windows path.
