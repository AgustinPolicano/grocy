import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Response } from "express";
import type { AuthorizationParams } from "@modelcontextprotocol/sdk/server/auth/provider.js";

const storePath = path.join(tmpdir(), `mi-cocina-oauth-${randomUUID()}.json`);
process.env.MCP_OAUTH_STORE_PATH = storePath;

async function main() {
  try {
    const { KitchenOAuthProvider, MCP_SCOPES } = await import(
      "./oauth-provider"
    );
    const issuerUrl = new URL("https://cocina.example.test");
    const resourceUrl = new URL("/mcp", issuerUrl);
    const provider = new KitchenOAuthProvider(issuerUrl, resourceUrl);
    const registerClient = provider.clientsStore.registerClient;
    assert.ok(registerClient);
    const client = await registerClient({
      client_name: "Mi cocina OAuth smoke test",
      redirect_uris: ["https://client.example.test/oauth/callback"],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    });
    const verifier = randomBytes(32).toString("base64url");
    const challenge = createHash("sha256")
      .update(verifier)
      .digest("base64url");
    let authorizationRedirect = "";
    const response = {
      redirect(url: string) {
        authorizationRedirect = url;
        return this;
      },
    } as unknown as Response;
    const params: AuthorizationParams = {
      redirectUri: client.redirect_uris[0],
      codeChallenge: challenge,
      scopes: MCP_SCOPES,
      resource: resourceUrl,
      state: "smoke-state",
    };

    await provider.authorize(client, params, response);
    const consentUrl = new URL(authorizationRedirect);
    assert.equal(consentUrl.pathname, "/mcp/consent");
    const requestId = consentUrl.searchParams.get("request_id");
    assert.ok(requestId);
    assert.ok(await provider.getConsentRequest(requestId));

    const callback = new URL(await provider.completeConsent(requestId, true));
    assert.equal(callback.searchParams.get("state"), "smoke-state");
    const authorizationCode = callback.searchParams.get("code");
    assert.ok(authorizationCode);
    assert.equal(
      await provider.challengeForAuthorizationCode(client, authorizationCode),
      challenge,
    );

    const tokens = await provider.exchangeAuthorizationCode(
      client,
      authorizationCode,
      verifier,
      client.redirect_uris[0],
      resourceUrl,
    );
    assert.equal(tokens.token_type, "Bearer");
    assert.equal(tokens.scope, MCP_SCOPES.join(" "));
    assert.equal(
      (await provider.verifyAccessToken(tokens.access_token)).clientId,
      client.client_id,
    );

    const restartedProvider = new KitchenOAuthProvider(
      issuerUrl,
      resourceUrl,
    );
    assert.equal(
      (await restartedProvider.verifyAccessToken(tokens.access_token)).clientId,
      client.client_id,
    );

    const refreshed = await provider.exchangeRefreshToken(
      client,
      tokens.refresh_token ?? "",
      undefined,
      resourceUrl,
    );
    await assert.rejects(
      provider.verifyAccessToken(tokens.access_token),
      /venció o no es válido/,
    );
    assert.ok(await provider.verifyAccessToken(refreshed.access_token));
    console.log("MCP OAuth smoke test OK. PKCE, consent, refresh and persistence verified.");
  } finally {
    await rm(storePath, { force: true });
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
