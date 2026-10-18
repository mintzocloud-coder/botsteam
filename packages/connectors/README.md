# Connector verification boundary

Node 24 ESM. `node --test packages/connectors/*.test.js`.

Pinned official SDKs: OpenAI `7.37.0` (Apache-2.0), Anthropic `0.135.0` (MIT). Versions and licenses read from npm metadata and installed packages on 2026-10-17 UTC. Factories in `provider-sdk.js` use mandatory injected offline transports, dummy fixture credentials and fixture.invalid endpoints. They verify SDK request encoding and normalized usage, not provider access, model capability, price, region or retention. Responses requests set `store:false`; provider retention still requires independent verification.

`FixtureMarketplace` is deliberately non-live and reports submitted/processing; it never asserts live listing status. `CapabilityLedger` keys proof by provider, marketplace, operation and product type. Evidence remains fixture-passed until actual authorized evidence is recorded by a trusted integration service.

DEP-02 marketplace grants and provider schemas, DEP-03 real named MCP clients/OAuth, DEP-06 live models/voice/economics remain unverified. No financial or external account writes occur in these tests.
