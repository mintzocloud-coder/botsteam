# Private Autonomous Commerce OS — Product & Engineering Specification

**Status:** Proposal; not production-ready. **Owner:** Internal business only. **Created:** 2026-11-07.  
**Parent system:** BotsTeam 2.0. **Business model:** Our own dropshipping profits, NOT subscription/SaaS resale.

## 1. Mission and success criteria
Build a private, AI-operated multi-brand, multi-market dropshipping business. One owner sets business objectives, risk limits, account authorizations, market restrictions and budgets. Specialist agents research products, vet suppliers, generate and deploy stores, create truthful marketing assets (including video), improve SEO, coordinate ads, route paid orders, support customers, reconcile financials and continuously optimize verified contribution profit. The system must demonstrate actions with evidence, not merely produce recommendations.

**Non-goals:** customer subscriptions, third-party account management SaaS, fake reviews, invented product claims, unauthorized website scraping, counterfeit products, covert customer impersonation, unrestricted financial transactions or bypassing marketplace/advertising terms.

**Metrics:** verified net contribution profit by order/store/channel, delivered orders, supplier-on-time rate, refund/chargeback rate, gross margin and contribution margin, CAC, ROAS/MER, checkout conversion, compliance incidents, automation failure rate and human interventions per 100 orders. Count return liabilities and true shipping cost, not just revenue.

## 2. Architecture
- **Control plane:** private owner dashboard; per-store configuration and target; approvals and entitlements; supplier/account secrets via managed vault; permission-scoped action adapters; audit events.
- **Event bus + workflow runtime:** Temporal or compatible durable worker orchestration, queues, retries, idempotency keys, dead-letter queue and compensation steps.
- **Agent brain:** one owner/orchestrator agent + specialized agents; tool outputs treated as untrusted; typed plans, policy checks, evidence storage, action ledger and verified postconditions.
- **Store layer:** prefer code-owned Next.js storefronts built from reusable templates; separate store configuration for brand, locale, catalog, checkout provider, analytics and feature flags. Integrate a managed commerce backend or Shopify/WooCommerce as an optional backend; do not reimplement credit-card storage.
- **Commerce database:** PostgreSQL: stores, brands, categories, supplier_accounts, supplier_products, offers, product_variants, inventory_snapshots, landed_costs, orders, fulfillments, refunds, campaigns, assets, experiments, action_ledger, risk_policies, integration_credentials_refs and KPI snapshots. Strict store separation.
- **Storage:** durable private object storage for approved product photography and generated creative; provenance, rights and product-claim metadata.
- **Connectors:** supplier API/adapters, shipping, payment webhooks, analytics, email, AI image/video and ads; require live official API documentation and verified credentials before activating.
- **Ops:** GitHub branches + CI, preview deploy, synthetic tests, performance and accessibility gates, canary deployment, automatic rollback, alerts, secrets rotation, backup and incident response.

## 3. Agent team / responsibilities
| Agent | Duties | Execution boundary |
| --- | --- | --- |
| CEO / Profit Orchestrator | Pick opportunities, set experiments within owner budget, allocate work, supervise KPIs | No unauthorized financial commitments |
| Market Researcher | Demand signals, competitor analysis, market/country prioritization, evidence | No unsupported sales-volume claims |
| Supplier & Compliance Agent | Authorized feeds, price/stock/SLA/returns, shipping origin, samples, trademarks/safety | Hold uncertain suppliers and restricted goods |
| Store Factory Agent | Build niche/store via templates, branding, content, SEO and policies | Domain acquisition, legal/policy copy require factual review |
| Coding & QA Agent | Edit source, tests, preview, visual comparison, deploy and rollback | Never bypass CI/security/payments controls |
| Creative Studio Agent | Product images, original ad concepts, short-form video, audio/captions, multi-language versions | No fabricated product demonstration or unlicensed content |
| Pricing & Merchandising Agent | Costed prices, bundled offers, stock sync, assortment, cross-sell | Enforce profit floor, taxes, consumer price transparency |
| Marketing Agent | SEO, feed data, cart recovery, paid ad experiments, email/social | Within caps and consent; no fake engagement |
| Order & Fulfillment Agent | Paid order validation, supplier order, tracking, returns, reconciliation | Authorized supplier payment amount/caps only |
| Customer Care Agent | FAQs, shipping notifications, returns, escalation | Human escalation for disputes, legal/high-risk issues |
| Finance & Risk Agent | Fees, taxes, currency effects, true margin, reconciliation, fraud risk | No tax/legal conclusions without professional review |
| Watchdog Agent | Availability, SLA breaches, misrepresentations, spend anomalies and revert | Automated pause/hold permitted |

## 4. End-to-end workflows

### 4.1 Product discovery to publication
1. Collect permitted keyword/trend/supplier/catalog signals with timestamps and provenance.
2. Score candidate on demand evidence, competition, supplier reliability, shipping days, return risk, legal/IP risk and conservative contribution margin.
3. Query supplier availability and landed cost from authorized API; detect stock or price drift.
4. Require valid size/specs, honest product images, licenses/brand rights and country restrictions before a listing is eligible.
5. Generate brand-aligned product copy, schema, product page, image assets and demo videos; factual claims must trace to supplier/sample documentation.
6. QA for mobile speed, accessibility, real price/shipping/returns, checkout and consent; publish under policy within authorized store.
7. Track traffic, add-to-cart, checkout, conversions, fulfillment and returns; optimize or retire.

### 4.2 AI-generated website/code self-improvement
- Trigger: conversion drop, bug report, Lighthouse regression, SEO issue or a scheduled experiment.
- Create a typed change request with expected metric and rollback condition.
- Code agent opens a Git branch, changes **only** allowed paths, runs lint/type/unit/integration/e2e/a11y/security tests, screenshot/visual diffs and preview deployment.
- Policy engine decides whether change is auto-deployable. Low-risk, reversible appearance/content/UI changes can ship to staged traffic with configured canary; changes to checkout, payment, taxes, legal text, customer data or secrets require prior scoped authorization/human approval.
- Compare live metrics versus baseline; revert on failed guardrails; log commit, test results, deployment URL, postconditions and financial impact.
- Never let the model edit arbitrary production files or grant itself more privileges.

### 4.3 Video creative pipeline
- Brief -> claims & rights validation -> storyboard -> approved product reference images -> video-generation provider adapter -> subtitle/voice/localization/edit -> brand QA -> duplicate/claim screening -> channel aspect-ratio exports -> asset archive -> ad creative experiment.
- Use a provider-agnostic adapter; as of 2026-11, do **not** assume OpenAI's prior Sora 2 Videos API is available after its announced 2026-09-24 shutdown. Evaluate active supported providers such as Runway Dev or Google Gemini/Veo, permissions and current pricing.
- Truthful visualizations: never simulate impossible functions of a physical product or present AI-generated content as real customer testimony.

### 4.4 Order-to-delivery
1. Payment-provider signed webhook received -> verify signature, paid status, fraud/chargeback signals and idempotency.
2. Verify current supplier stock, supplier confirmation, delivered ETA, shipping origin, taxes/duties and unit economics.
3. If authorized supplier charge is within configured per-order/daily budget and margin/ETA/quality conditions, submit exactly once through official supplier API; otherwise queue exception.
4. Persist supplier order ID, delivery status, inventory reservation and tracking; notify customer with accurate expected delivery.
5. Handle lost parcels, out-of-stock, cancellations, refunds and returns; reconcile supplier invoices, processor fees and actual payment settlement.
6. Never claim fulfilled merely because a web order is paid; physical fulfillment requires supplier confirmation.

### 4.5 Marketing autonomous loop
- SEO + structured product feeds + consent-based lifecycle email/WhatsApp + approved social.
- Paid media only with owner-authorized overall and per-store/per-channel caps, exact daily/weekly spend limits, safety stops, pixel/consent compliance, and performance measurement.
- Experiment with a bounded number of creatives and landing-page variants; stop weak campaigns based on statistically responsible safeguards rather than single-day noise.
- Platform rules, account verification and rate limits remain mandatory.

## 5. Financial model and guardrails
**Order contribution profit = collected sales net of indirect taxes/refunds − supplier COGS − supplier fulfillment/shipping − payment/FX/marketplace processing fees − duties/taxes borne by merchant − attributable marketing − discounts − expected/actual return/chargeback losses.**

Keep fixed overhead separately for net business profit. Include delayed returns as liabilities or risk reserves. Stop publication/purchasing when supplier stock is stale, delivery promise is unverifiable, compliance fails or cost makes margin lower than configured floor.

Owner-defined policy keys (no live default approval):
- store_launch_limit, maximum_active_stores, permitted_countries, permitted_product_categories
- daily_ad_spend_limit, monthly_ad_spend_limit, per_campaign_limit, global_emergency_pause
- maximum_supplier_cost_per_order, supplier_daily_spend_cap, refund_auto_cap
- minimum_expected_contribution_margin_pct, minimum_supplier_confidence, maximum_delivery_days
- permitted_auto_deploy_paths, allow_code_auto_deploy, require_approval_for_payment_and_legal_changes

All unspecified money limits default to **blocked**, not unlimited. The owner may authorize bounded autonomy for repeat supplier purchases and ads. Out-of-policy actions need explicit review. Keep kill switch.

## 6. Action machine
`PROPOSED -> SIMULATED -> POLICY_CHECKED -> (APPROVED_BY_POLICY | NEEDS_HUMAN) -> EXECUTED -> VERIFIED`  
On failure: `FAILED`; compensating operation `REVERTED` when safe; disputes/manual exceptions `ESCALATED`.

An action record carries actor, store, preconditions, source provenance, cost estimate, approval decision, stable idempotency key, provider response, verification output and rollback reference. User prompt never changes security boundaries.

## 7. Multi-store strategy
- One central control plane; isolated per-brand domains, customer records, catalogs, supplier settings and creative libraries.
- Start with **one** profitable pilot store, not 50 simultaneous untested stores; next expand to 3 niche stores after one pilot processes real returns/refunds successfully.
- Support US/UK/EU or India only after verified payment settlement, import/duties, returns, consumer protection and supplier SLAs for that jurisdiction.
- Store factory can clone approved templates and rapidly configure a new site, but unique positioning, authentic business details, transparent shipping and consumer rights must be preserved.

## 8. Staged delivery / acceptance
**Stage 0 — Verify foundations:** current BotsTeam repo audit; working auth, policy engine, event workers, tests, secrets, staging deploy; reliable data fixture. No production claim from fixture-only tests.

**Stage 1 — One-store MVP:** Next.js theme; product catalog; supplier API sandbox; simulated checkout; webhooks, order state machine, product pricing calculator; SEO/creative draft; approval dashboard; test-order reconciliation. Pass 100 simulated orders with no duplicate supplier orders and verified rollback.

**Stage 2 — First production store:** payment gateway approval, registered seller/business pages, authorized supplier, confirmed shipping/returns, real test checkout; narrow bounded auto fulfillment, refund escalations and logs. Run security + operational review.

**Stage 3 — Multi-store factory:** 3 independent domains/brands, per-store isolation, auto product research, template generation, deploy validation, performance monitor, customer support and logistics. Demonstrate no cross-store secret/data leakage.

**Stage 4 — Creative/growth autopilot:** image/video provider integrations; structured SEO/content; ads connector behind spending policies; controlled A/B experiments; revenue & attribution reconciliation.

**Stage 5 — Optimize and scale:** centralized capital allocation, supplier reliability scoring, failovers, automated returns reconciliation, forecasts and additional regions/brands after operational evidence.

Acceptance requires **working provider calls, safe writes, verified order state, actual settlement evidence and end-to-end audit**, not marketing demos. No promise of guaranteed profit or completely zero human oversight.

## 9. Immediate engineering work units
1. Audit current source and tests; do not treat 96 planned BotsTeam modules as production-complete.
2. Implement the typed Store/Brand/SupplierOffer/ProfitLedger schemas with isolated access.
3. Define ActionPolicy engine, irreversible-action restrictions and audit ledger.
4. Implement provider interfaces and sandbox adapters for ecommerce, fulfillment, payments, analytics and media.
5. Build a single Next.js code-owned pilot store and CI/preview/rollback pipeline.
6. Build signed event ingestion and idempotent paid-order fulfillment orchestration.
7. Build product discovery + supplier validation + margin checks; forbid unsourced claims.
8. Add AI coding assistant flow for narrowly scoped storefront changes with tests.
9. Add image/video creative pipeline and structured content QA.
10. Add owner dashboard and verified daily P&L; expand only when all safety and business gates pass.

## 10. Prerequisites outside code
- Owner-controlled domain(s), payment merchant underwriting/KYC, authorized supplier account/API and funds/credit for fulfillment.
- Business legitimacy, shipping locations, returns/refunds/contact disclosures, tax registrations and consumer protection review per target market.
- Separate keys and budgets for model/video providers, analytics and ads.
- Human accountability for customer service escalations, chargebacks, fraud, physical delivery failures and legal compliance.

## 11. Current project reality
BotsTeam main README (checked 2026-11-07) describes a **non-production** implementation with durable development task/approval plumbing; external provider and production readiness gates remain open. This document is the target architecture and does **not** claim feature implementation, deployed stores, connected suppliers, existing payments or real revenue.
