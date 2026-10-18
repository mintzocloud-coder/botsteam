-- Generated from official pinned 1.7.10 plugin schema. Existing identity tables required.
CREATE TABLE IF NOT EXISTS identity."jwks" (
 "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 "publicKey" text NOT NULL,
 "privateKey" text NOT NULL,
 "createdAt" timestamptz NOT NULL,
 "expiresAt" timestamptz,
 "alg" text,
 "crv" text
);
CREATE TABLE IF NOT EXISTS identity."oauthClient" (
 "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 "clientId" text NOT NULL UNIQUE,
 "clientSecret" text,
 "clientDiscoveryId" text,
 "disabled" boolean DEFAULT false,
 "skipConsent" boolean,
 "enableEndSession" boolean,
 "subjectType" text,
 "scopes" text[],
 "clientCredentialsScopes" text[] DEFAULT '{}',
 "userId" uuid REFERENCES identity."user"("id"),
 "createdAt" timestamptz,
 "updatedAt" timestamptz,
 "name" text,
 "uri" text,
 "icon" text,
 "contacts" text[],
 "tos" text,
 "policy" text,
 "softwareId" text,
 "softwareVersion" text,
 "softwareStatement" text,
 "redirectUris" text[] NOT NULL,
 "postLogoutRedirectUris" text[],
 "backchannelLogoutUri" text,
 "backchannelLogoutSessionRequired" boolean,
 "tokenEndpointAuthMethod" text,
 "applicationType" text,
 "jwks" text,
 "jwksUri" text,
 "grantTypes" text[],
 "responseTypes" text[],
 "requirePKCE" boolean,
 "dpopBoundAccessTokens" boolean DEFAULT false,
 "referenceId" text,
 "metadata" jsonb
);
CREATE TABLE IF NOT EXISTS identity."oauthResource" (
 "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 "identifier" text NOT NULL UNIQUE,
 "name" text NOT NULL,
 "accessTokenTtl" integer,
 "refreshTokenTtl" integer,
 "signingAlgorithm" text,
 "signingKeyId" text,
 "allowedScopes" text[],
 "customClaims" jsonb,
 "dpopBoundAccessTokensRequired" boolean DEFAULT false,
 "disabled" boolean DEFAULT false,
 "createdAt" timestamptz,
 "updatedAt" timestamptz,
 "policyVersion" integer DEFAULT 1,
 "metadata" jsonb
);
CREATE TABLE IF NOT EXISTS identity."oauthClientResource" (
 "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 "clientId" text NOT NULL REFERENCES identity."oauthClient"("clientId") ON DELETE CASCADE,
 "resourceId" text NOT NULL REFERENCES identity."oauthResource"("identifier") ON DELETE CASCADE,
 "metadata" jsonb,
 "createdAt" timestamptz
);
CREATE TABLE IF NOT EXISTS identity."oauthRefreshToken" (
 "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 "token" text NOT NULL UNIQUE,
 "clientId" text NOT NULL REFERENCES identity."oauthClient"("clientId"),
 "sessionId" uuid REFERENCES identity."session"("id") ON DELETE SET NULL,
 "userId" uuid NOT NULL REFERENCES identity."user"("id"),
 "referenceId" text,
 "authorizationCodeId" text,
 "resources" text[],
 "requestedUserInfoClaims" text[],
 "expiresAt" timestamptz NOT NULL,
 "createdAt" timestamptz NOT NULL,
 "revoked" timestamptz,
 "rotatedAt" timestamptz,
 "rotationReplayResponse" text,
 "rotationReplayExpiresAt" timestamptz,
 "authTime" timestamptz,
 "confirmation" jsonb,
 "scopes" text[] NOT NULL
);
CREATE TABLE IF NOT EXISTS identity."oauthAccessToken" (
 "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 "token" text NOT NULL UNIQUE,
 "clientId" text NOT NULL REFERENCES identity."oauthClient"("clientId"),
 "sessionId" uuid REFERENCES identity."session"("id") ON DELETE SET NULL,
 "userId" uuid REFERENCES identity."user"("id"),
 "referenceId" text,
 "authorizationCodeId" text,
 "resources" text[],
 "requestedUserInfoClaims" text[],
 "refreshId" uuid REFERENCES identity."oauthRefreshToken"("id"),
 "expiresAt" timestamptz NOT NULL,
 "createdAt" timestamptz NOT NULL,
 "revoked" timestamptz,
 "confirmation" jsonb,
 "scopes" text[] NOT NULL
);
CREATE TABLE IF NOT EXISTS identity."oauthConsent" (
 "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 "clientId" text NOT NULL REFERENCES identity."oauthClient"("clientId"),
 "userId" uuid REFERENCES identity."user"("id"),
 "referenceId" text,
 "resources" text[],
 "requestedUserInfoClaims" text[],
 "scopes" text[] NOT NULL,
 "createdAt" timestamptz NOT NULL,
 "updatedAt" timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS identity."oauthClientAssertion" (
 "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 "expiresAt" timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS "oauthClient_userId_idx" ON identity."oauthClient"("userId");
CREATE INDEX IF NOT EXISTS "oauthClientResource_clientId_idx" ON identity."oauthClientResource"("clientId");
CREATE INDEX IF NOT EXISTS "oauthClientResource_resourceId_idx" ON identity."oauthClientResource"("resourceId");
CREATE UNIQUE INDEX IF NOT EXISTS "oauthClientResource_compound_0" ON identity."oauthClientResource"("clientId","resourceId");
CREATE INDEX IF NOT EXISTS "oauthRefreshToken_clientId_idx" ON identity."oauthRefreshToken"("clientId");
CREATE INDEX IF NOT EXISTS "oauthRefreshToken_sessionId_idx" ON identity."oauthRefreshToken"("sessionId");
CREATE INDEX IF NOT EXISTS "oauthRefreshToken_userId_idx" ON identity."oauthRefreshToken"("userId");
CREATE INDEX IF NOT EXISTS "oauthRefreshToken_authorizationCodeId_idx" ON identity."oauthRefreshToken"("authorizationCodeId");
CREATE INDEX IF NOT EXISTS "oauthAccessToken_clientId_idx" ON identity."oauthAccessToken"("clientId");
CREATE INDEX IF NOT EXISTS "oauthAccessToken_sessionId_idx" ON identity."oauthAccessToken"("sessionId");
CREATE INDEX IF NOT EXISTS "oauthAccessToken_userId_idx" ON identity."oauthAccessToken"("userId");
CREATE INDEX IF NOT EXISTS "oauthAccessToken_authorizationCodeId_idx" ON identity."oauthAccessToken"("authorizationCodeId");
CREATE INDEX IF NOT EXISTS "oauthAccessToken_refreshId_idx" ON identity."oauthAccessToken"("refreshId");
CREATE INDEX IF NOT EXISTS "oauthConsent_clientId_idx" ON identity."oauthConsent"("clientId");
CREATE INDEX IF NOT EXISTS "oauthConsent_userId_idx" ON identity."oauthConsent"("userId");
