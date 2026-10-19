# Amazon operational reads

`createAmazonOperationalReadClient` in `amazon-reads.mjs` adds two server SDK
operations; it does not register hosted MCP tools or imply provider consent.
Server configuration supplies region, sellerId, marketplaceId and the scoped
accessToken callback. Production composition must bind these to current SQL
connection/slot/grant authority (including before each token use).

| Operation | Fixed contract | Implemented limits |
| --- | --- | --- |
| inventorySummaries({details?}) | GET `/fba/inventory/v1/summaries` | One marketplace; Marketplace granularity; optional boolean details; provider pagination followed internally, default 3/max 5 pages, default 300/max 500 items; no delta or SKU filter |
| listing({sku}) | GET `/listings/2021-08-01/items/{sellerId}/{sku}` | One bound seller and marketplace; encoded SKU path segment; summaries only; no attributes, offers, issues or edits |

Inventory returns `complete`/`truncated` explicitly when the page bound is hit;
it does not return a caller-reusable pagination token. Repeated/invalid provider
tokens, oversized pages/results, missing shapes and mismatched marketplace
responses fail closed. All requests use GET, a fixed NA/EU/FE Amazon origin,
15-second timeout, redirect rejection and a bounded response body (default 1 MiB,
maximum 4 MiB). There are no retries or rate scheduling; 429/provider failures
remain failures. Credentials and provider error bodies are not returned.

Official primary contracts verified 2026-10-19:

- [Amazon getInventorySummaries](https://developer-docs.amazon.com/sp-api/reference/getinventorysummaries)
- [Amazon inventory response model](https://github.com/amzn/selling-partner-api-models/blob/main/models/fba-inventory-api-model/fbaInventory.json)
- [Amazon Listings Items 2021-08-01 model](https://github.com/amzn/selling-partner-api-models/blob/main/models/listings-items-api-model/listingsItems_2021-08-01.json)

Orders remain pending verification of the current 2026 response contract. The
official v0 model marks getOrders deprecated; no legacy Orders client was added.
Advertising, refunds, restricted buyer/address data and all writes are outside
this adapter. Tests use injected HTTP fixtures, default to `fixture` evidence
for injected fetches, and make no provider network calls. Live permissions,
regional marketplace compatibility and successful live reads remain unverified.
