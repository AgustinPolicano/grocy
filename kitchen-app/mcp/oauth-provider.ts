import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Response } from "express";
import type { OAuthRegisteredClientsStore } from "@modelcontextprotocol/sdk/server/auth/clients.js";
import {
  InvalidGrantError,
  InvalidScopeError,
  InvalidTargetError,
  InvalidTokenError,
} from "@modelcontextprotocol/sdk/server/auth/errors.js";
import type {
  AuthorizationParams,
  OAuthServerProvider,
} from "@modelcontextprotocol/sdk/server/auth/provider.js";
import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import type {
  OAuthClientInformationFull,
  OAuthTokenRevocationRequest,
  OAuthTokens,
} from "@modelcontextprotocol/sdk/shared/auth.js";

export const MCP_SCOPE = {
  READ: "kitchen:read",
  WRITE: "kitchen:write",
} as const;

export const MCP_SCOPES = Object.values(MCP_SCOPE);

interface PendingAuthorization {
  clientId: string;
  clientName: string;
  redirectUri: string;
  state?: string;
  codeChallenge: string;
  resource: string;
  scopes: string[];
  createdAt: number;
}

interface AuthorizationCodeRecord {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  resource: string;
  scopes: string[];
  createdAt: number;
}

interface AccessTokenRecord {
  clientId: string;
  resource: string;
  scopes: string[];
  expiresAtMs: number;
  refreshTokenHash: string;
}

interface RefreshTokenRecord {
  clientId: string;
  resource: string;
  scopes: string[];
  accessTokenHash: string;
  expiresAtMs: number;
}

interface OAuthStore {
  clients: Record<string, OAuthClientInformationFull>;
  pending: Record<string, PendingAuthorization>;
  codes: Record<string, AuthorizationCodeRecord>;
  accessTokens: Record<string, AccessTokenRecord>;
  refreshTokens: Record<string, RefreshTokenRecord>;
}

export interface McpConsentRequest {
  clientName: string;
  redirectHost: string;
  scopes: string[];
  expiresAt: string;
}

const TTL = {
  AUTHORIZATION_CODE: 5 * 60 * 1000,
  PENDING_AUTHORIZATION: 10 * 60 * 1000,
  ACCESS_TOKEN: 60 * 60 * 1000,
  REFRESH_TOKEN: 30 * 24 * 60 * 60 * 1000,
} as const;

const storePath =
  process.env.MCP_OAUTH_STORE_PATH ??
  path.join(process.cwd(), ".data", "mcp-oauth.json");
let mutationQueue: Promise<void> = Promise.resolve();

function randomToken() {
  return randomBytes(32).toString("base64url");
}

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function emptyStore(): OAuthStore {
  return {
    clients: {},
    pending: {},
    codes: {},
    accessTokens: {},
    refreshTokens: {},
  };
}

async function readStore(): Promise<OAuthStore> {
  try {
    return JSON.parse(await readFile(storePath, "utf8")) as OAuthStore;
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      return emptyStore();
    }
    throw error;
  }
}

async function writeStore(store: OAuthStore) {
  const directory = path.dirname(storePath);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const temporaryPath = `${storePath}.${randomUUID()}.tmp`;
  await writeFile(temporaryPath, JSON.stringify(store), { mode: 0o600 });
  await rename(temporaryPath, storePath);
}

async function mutateStore<T>(mutator: (store: OAuthStore) => T) {
  const operation = mutationQueue.then(async () => {
    const store = await readStore();
    const result = mutator(store);
    await writeStore(store);
    return result;
  });
  mutationQueue = operation.then(
    () => undefined,
    () => undefined,
  );
  return operation;
}

async function readAfterMutations() {
  await mutationQueue;
  return readStore();
}

function parseScopes(scopes?: string[]) {
  const requested = scopes?.length ? scopes : MCP_SCOPES;
  const unsupported = requested.find(
    (scope) => !MCP_SCOPES.includes(scope as (typeof MCP_SCOPES)[number]),
  );
  if (unsupported) {
    throw new InvalidScopeError(`Scope no soportado: ${unsupported}`);
  }
  const uniqueScopes = [...new Set(requested)];
  if (
    !uniqueScopes.includes(MCP_SCOPE.READ) ||
    !uniqueScopes.includes(MCP_SCOPE.WRITE)
  ) {
    throw new InvalidScopeError(
      "Mi cocina requiere autorización para lectura y escritura.",
    );
  }
  return uniqueScopes;
}

class JsonOAuthClientsStore implements OAuthRegisteredClientsStore {
  async getClient(clientId: string) {
    const store = await readAfterMutations();
    return store.clients[clientId];
  }

  async registerClient(
    client: Omit<
      OAuthClientInformationFull,
      "client_id" | "client_id_issued_at"
    >,
  ) {
    const registeredClient = {
      ...client,
      client_id: randomUUID(),
      client_id_issued_at: Math.floor(Date.now() / 1000),
    } as OAuthClientInformationFull;
    await mutateStore((store) => {
      store.clients[registeredClient.client_id] = registeredClient;
    });
    return registeredClient;
  }
}

export class KitchenOAuthProvider implements OAuthServerProvider {
  readonly clientsStore: OAuthRegisteredClientsStore =
    new JsonOAuthClientsStore();

  constructor(
    private readonly issuerUrl: URL,
    private readonly resourceUrl: URL,
  ) {}

  async authorize(
    client: OAuthClientInformationFull,
    params: AuthorizationParams,
    response: Response,
  ) {
    const requestedResource = params.resource ?? this.resourceUrl;
    if (requestedResource.href !== this.resourceUrl.href) {
      throw new InvalidTargetError("El recurso OAuth solicitado no es Mi cocina.");
    }
    const requestId = randomToken();
    const pending: PendingAuthorization = {
      clientId: client.client_id,
      clientName: client.client_name?.trim() || client.client_id,
      redirectUri: params.redirectUri,
      ...(params.state === undefined ? {} : { state: params.state }),
      codeChallenge: params.codeChallenge,
      resource: requestedResource.href,
      scopes: parseScopes(params.scopes),
      createdAt: Date.now(),
    };
    await mutateStore((store) => {
      store.pending[hashToken(requestId)] = pending;
    });
    const consentUrl = new URL("/mcp/consent", this.issuerUrl);
    consentUrl.searchParams.set("request_id", requestId);
    response.redirect(consentUrl.toString());
  }

  async getConsentRequest(requestId: string): Promise<McpConsentRequest | null> {
    const store = await readAfterMutations();
    const pending = store.pending[hashToken(requestId)];
    if (
      !pending ||
      Date.now() - pending.createdAt > TTL.PENDING_AUTHORIZATION
    ) {
      return null;
    }
    return {
      clientName: pending.clientName,
      redirectHost: new URL(pending.redirectUri).host,
      scopes: pending.scopes,
      expiresAt: new Date(
        pending.createdAt + TTL.PENDING_AUTHORIZATION,
      ).toISOString(),
    };
  }

  async completeConsent(requestId: string, approved: boolean) {
    const pending = await mutateStore((store) => {
      const key = hashToken(requestId);
      const value = store.pending[key];
      delete store.pending[key];
      return value;
    });
    if (
      !pending ||
      Date.now() - pending.createdAt > TTL.PENDING_AUTHORIZATION
    ) {
      throw new InvalidGrantError(
        "La autorización venció. Iniciá la conexión de nuevo.",
      );
    }

    const redirectUrl = new URL(pending.redirectUri);
    if (!approved) {
      redirectUrl.searchParams.set("error", "access_denied");
      redirectUrl.searchParams.set(
        "error_description",
        "La conexión de Mi cocina no fue aprobada.",
      );
      if (pending.state !== undefined) {
        redirectUrl.searchParams.set("state", pending.state);
      }
      return redirectUrl.toString();
    }

    const code = randomToken();
    const codeRecord: AuthorizationCodeRecord = {
      clientId: pending.clientId,
      redirectUri: pending.redirectUri,
      codeChallenge: pending.codeChallenge,
      resource: pending.resource,
      scopes: pending.scopes,
      createdAt: Date.now(),
    };
    await mutateStore((store) => {
      store.codes[hashToken(code)] = codeRecord;
    });

    redirectUrl.searchParams.set("code", code);
    if (pending.state !== undefined) {
      redirectUrl.searchParams.set("state", pending.state);
    }
    redirectUrl.searchParams.set("iss", this.issuerUrl.href);
    return redirectUrl.toString();
  }

  async challengeForAuthorizationCode(
    client: OAuthClientInformationFull,
    authorizationCode: string,
  ) {
    const store = await readAfterMutations();
    const record = store.codes[hashToken(authorizationCode)];
    if (
      !record ||
      record.clientId !== client.client_id ||
      Date.now() - record.createdAt > TTL.AUTHORIZATION_CODE
    ) {
      throw new InvalidGrantError("El código de autorización no es válido.");
    }
    return record.codeChallenge;
  }

  async exchangeAuthorizationCode(
    client: OAuthClientInformationFull,
    authorizationCode: string,
    _codeVerifier?: string,
    redirectUri?: string,
    resource?: URL,
  ) {
    const record = await mutateStore((store) => {
      const key = hashToken(authorizationCode);
      const value = store.codes[key];
      delete store.codes[key];
      return value;
    });
    if (
      !record ||
      record.clientId !== client.client_id ||
      Date.now() - record.createdAt > TTL.AUTHORIZATION_CODE
    ) {
      throw new InvalidGrantError(
        "El código venció, ya fue usado o pertenece a otro cliente.",
      );
    }
    if (redirectUri && redirectUri !== record.redirectUri) {
      throw new InvalidGrantError("El redirect URI no coincide.");
    }
    if (resource && resource.href !== record.resource) {
      throw new InvalidTargetError("El recurso no coincide con la autorización.");
    }
    return this.issueTokens({
      clientId: record.clientId,
      resource: record.resource,
      scopes: record.scopes,
    });
  }

  async exchangeRefreshToken(
    client: OAuthClientInformationFull,
    refreshToken: string,
    requestedScopes?: string[],
    resource?: URL,
  ) {
    const record = await mutateStore((store) => {
      const key = hashToken(refreshToken);
      const value = store.refreshTokens[key];
      delete store.refreshTokens[key];
      return value;
    });
    if (
      !record ||
      record.clientId !== client.client_id ||
      record.expiresAtMs <= Date.now()
    ) {
      throw new InvalidGrantError("El refresh token no es válido.");
    }
    if (resource && resource.href !== record.resource) {
      throw new InvalidTargetError("El recurso no coincide con la autorización.");
    }
    const scopes = requestedScopes ?? record.scopes;
    if (scopes.some((scope) => !record.scopes.includes(scope))) {
      throw new InvalidScopeError(
        "No se pueden agregar permisos al renovar el token.",
      );
    }
    await mutateStore((store) => {
      delete store.accessTokens[record.accessTokenHash];
    });
    return this.issueTokens({
      clientId: record.clientId,
      resource: record.resource,
      scopes,
    });
  }

  async verifyAccessToken(token: string): Promise<AuthInfo> {
    const tokenHash = hashToken(token);
    const store = await readAfterMutations();
    const record = store.accessTokens[tokenHash];
    if (!record || record.expiresAtMs <= Date.now()) {
      throw new InvalidTokenError("El access token venció o no es válido.");
    }
    return {
      token,
      clientId: record.clientId,
      scopes: record.scopes,
      expiresAt: Math.floor(record.expiresAtMs / 1000),
      resource: new URL(record.resource),
      extra: { userId: "kitchen-owner" },
    };
  }

  async revokeToken(
    client: OAuthClientInformationFull,
    request: OAuthTokenRevocationRequest,
  ) {
    const tokenHash = hashToken(request.token);
    await mutateStore((store) => {
      const access = store.accessTokens[tokenHash];
      if (access?.clientId === client.client_id) {
        delete store.accessTokens[tokenHash];
        delete store.refreshTokens[access.refreshTokenHash];
        return;
      }
      const refresh = store.refreshTokens[tokenHash];
      if (refresh?.clientId === client.client_id) {
        delete store.refreshTokens[tokenHash];
        delete store.accessTokens[refresh.accessTokenHash];
      }
    });
  }

  private async issueTokens(record: {
    clientId: string;
    resource: string;
    scopes: string[];
  }): Promise<OAuthTokens> {
    const accessToken = randomToken();
    const refreshToken = randomToken();
    const accessTokenHash = hashToken(accessToken);
    const refreshTokenHash = hashToken(refreshToken);
    const expiresAtMs = Date.now() + TTL.ACCESS_TOKEN;
    await mutateStore((store) => {
      store.accessTokens[accessTokenHash] = {
        ...record,
        expiresAtMs,
        refreshTokenHash,
      };
      store.refreshTokens[refreshTokenHash] = {
        ...record,
        accessTokenHash,
        expiresAtMs: Date.now() + TTL.REFRESH_TOKEN,
      };
    });
    return {
      access_token: accessToken,
      token_type: "Bearer",
      expires_in: TTL.ACCESS_TOKEN / 1000,
      refresh_token: refreshToken,
      scope: record.scopes.join(" "),
      issuer: this.issuerUrl.href,
    };
  }
}
