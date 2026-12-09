import express, { type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
  getOAuthProtectedResourceMetadataUrl,
  mcpAuthRouter,
} from "@modelcontextprotocol/sdk/server/auth/router.js";
import { requireBearerAuth } from "@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js";
import type { JSONRPCMessage } from "@modelcontextprotocol/sdk/types.js";
import { loginToGrocy } from "../lib/grocy-http";
import { createKitchenMcpServer } from "./server";
import {
  KitchenOAuthProvider,
  MCP_SCOPE,
  MCP_SCOPES,
} from "./oauth-provider";

const publicUrl = new URL(process.env.MCP_PUBLIC_URL ?? "http://localhost:3003");
const resourceUrl = new URL("/mcp", publicUrl);
const provider = new KitchenOAuthProvider(publicUrl, resourceUrl);
const app = express();
const completedConsentTtlMs = 5 * 60 * 1000;
const consentCompletionsInFlight = new Map<string, Promise<string>>();
const completedConsentRedirects = new Map<
  string,
  { redirectUrl: string; expiresAtMs: number }
>();
const writeTools = new Set([
  "create_product_from_coto_url",
  "create_product",
  "add_shopping_item",
  "set_shopping_item_done",
  "remove_shopping_item",
  "add_recipe_to_meal_plan",
  "remove_meal_from_plan",
  "add_recipe_missing_to_shopping_list",
  "record_purchase",
  "consume_product",
  "mark_recipe_cooked",
  "create_recipe",
]);

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => {
    const replacements: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return replacements[character] ?? character;
  });
}

function consentHtml(
  requestId: string,
  clientName: string,
  redirectHost: string,
  scopes: string[],
  errorMessage = "",
) {
  const permissionNames: Record<string, string> = {
    [MCP_SCOPE.READ]: "Leer inventario, recetas, menú y lista de compras",
    [MCP_SCOPE.WRITE]: "Modificar inventario, recetas, menú y lista de compras",
  };
  const permissions = scopes
    .map((scope) => `<li>${escapeHtml(permissionNames[scope] ?? scope)}</li>`)
    .join("");
  const escapedRequestId = escapeHtml(requestId);
  const escapedClientName = escapeHtml(clientName);
  const escapedRedirectHost = escapeHtml(redirectHost);
  const escapedError = errorMessage
    ? `<p class="error" role="alert">${escapeHtml(errorMessage)}</p>`
    : "";

  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="referrer" content="no-referrer">
  <title>Autorizar Mi cocina</title>
  <style>
    body{font:16px system-ui,sans-serif;background:#f5f5ef;color:#252821;margin:0;padding:32px}
    main{max-width:460px;margin:8vh auto;background:#fff;border:1px solid #dedfd7;border-radius:24px;padding:28px;box-shadow:0 18px 50px -38px #252821}
    h1{font-size:28px;margin:0 0 8px}p{line-height:1.55;color:#5d6258}
    label{display:block;font-size:14px;font-weight:600;margin:16px 0 6px}
    input{box-sizing:border-box;width:100%;padding:12px;border:1px solid #c9ccc2;border-radius:10px;font:inherit}
    button{padding:12px 16px;border:0;border-radius:10px;font:inherit;font-weight:700;cursor:pointer}
    .approve{background:#426b43;color:white}.deny{background:#eceee8;color:#30342d}
    .actions{display:flex;gap:10px;margin-top:20px}.error{color:#a22;background:#fff1f0;padding:10px;border-radius:8px}
    ul{padding-left:22px;line-height:1.7}small{color:#696e63}
  </style>
</head>
<body>
  <main>
    <h1>Conectar Mi cocina</h1>
    <p><strong>${escapedClientName}</strong> solicita acceso a Mi cocina. El cliente está identificado como <code>${escapedRedirectHost}</code>.</p>
    <p>Permisos solicitados:</p>
    <ul>${permissions}</ul>
    ${escapedError}
    <form method="post" action="/mcp/consent">
      <input type="hidden" name="request_id" value="${escapedRequestId}">
      <label for="username">Usuario Grocy dedicado al MCP</label>
      <input id="username" name="username" autocomplete="username" required>
      <label for="password">Contraseña de Grocy</label>
      <input id="password" name="password" type="password" autocomplete="current-password" required>
      <div class="actions">
        <button class="approve" type="submit" name="decision" value="approve">Autorizar</button>
        <button class="deny" type="submit" name="decision" value="deny" formnovalidate>Rechazar</button>
      </div>
      <p><small>Usá una cuenta dedicada de Grocy, no la cuenta administradora.</small></p>
    </form>
  </main>
</body>
</html>`;
}

function requestString(request: Request, key: string) {
  const value = request.body?.[key];
  return typeof value === "string" ? value : "";
}

function isSameOriginConsentRequest(request: Request) {
  const origin = request.get("origin");
  if (origin === publicUrl.origin) {
    return true;
  }

  return (
    (!origin || origin === "null") &&
    request.get("sec-fetch-site") === "same-origin"
  );
}

async function findCompletedConsentRedirect(requestId: string) {
  const completed = completedConsentRedirects.get(requestId);
  if (completed) {
    if (completed.expiresAtMs > Date.now()) {
      return completed.redirectUrl;
    }
    completedConsentRedirects.delete(requestId);
  }

  const inFlight = consentCompletionsInFlight.get(requestId);
  if (!inFlight) {
    return null;
  }
  try {
    return await inFlight;
  } catch {
    return null;
  }
}

async function completeConsentIdempotently(
  requestId: string,
  approved: boolean,
) {
  const completedRedirect = await findCompletedConsentRedirect(requestId);
  if (completedRedirect) {
    return completedRedirect;
  }

  const inFlight = consentCompletionsInFlight.get(requestId);
  if (inFlight) {
    return inFlight;
  }

  const completion = provider.completeConsent(requestId, approved);
  consentCompletionsInFlight.set(requestId, completion);
  try {
    const redirectUrl = await completion;
    const now = Date.now();
    for (const [key, value] of completedConsentRedirects) {
      if (value.expiresAtMs <= now) {
        completedConsentRedirects.delete(key);
      }
    }
    completedConsentRedirects.set(requestId, {
      redirectUrl,
      expiresAtMs: now + completedConsentTtlMs,
    });
    return redirectUrl;
  } finally {
    if (consentCompletionsInFlight.get(requestId) === completion) {
      consentCompletionsInFlight.delete(requestId);
    }
  }
}

function ownerUsername() {
  const username = process.env.MCP_GROCY_USERNAME?.trim();
  if (!username || username.toLocaleLowerCase("en") === "admin") {
    throw new Error(
      "Configurá MCP_GROCY_USERNAME con un usuario dedicado de Grocy, distinto de admin.",
    );
  }
  return username;
}

class KitchenHTTPTransport extends StreamableHTTPServerTransport {
  override async send(
    message: JSONRPCMessage,
    options?: Parameters<StreamableHTTPServerTransport["send"]>[1],
  ) {
    const response = message as unknown as {
      result?: { tools?: unknown[] };
    };
    if (!Array.isArray(response.result?.tools)) {
      return super.send(message, options);
    }
    const tools = response.result.tools.map((tool) => {
      if (
        typeof tool !== "object" ||
        tool === null ||
        !("name" in tool) ||
        typeof tool.name !== "string"
      ) {
        return tool;
      }
      return {
        ...tool,
        securitySchemes: [
          {
            type: "oauth2",
            scopes: [writeTools.has(tool.name) ? MCP_SCOPE.WRITE : MCP_SCOPE.READ],
          },
        ],
      };
    });
    return super.send(
      {
        ...message,
        result: { ...response.result, tools },
      } as JSONRPCMessage,
      options,
    );
  }
}

app.disable("x-powered-by");
app.set("trust proxy", "loopback, linklocal, uniquelocal");
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: false, limit: "16kb" }));

app.use(
  mcpAuthRouter({
    provider,
    issuerUrl: publicUrl,
    resourceServerUrl: resourceUrl,
    resourceName: "Mi cocina",
    scopesSupported: MCP_SCOPES,
    authorizationOptions: { rateLimit: false },
  }),
);

app.get("/health", (_request, response) => {
  const configured =
    Boolean(process.env.GROCY_BASE_URL) &&
    Boolean(process.env.MCP_GROCY_PASSWORD) &&
    Boolean(process.env.MCP_GROCY_USERNAME) &&
    process.env.MCP_GROCY_USERNAME?.toLocaleLowerCase("en") !== "admin";
  response.status(configured ? 200 : 503).json({
    ok: configured,
    service: "mi-cocina-mcp",
  });
});

app.get("/mcp/consent", async (request, response) => {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("X-Frame-Options", "DENY");
  response.setHeader(
    "Content-Security-Policy",
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
  );
  const requestId =
    typeof request.query.request_id === "string"
      ? request.query.request_id
      : "";
  if (!requestId) {
    response.status(400).send("Falta el identificador de autorización.");
    return;
  }
  const consent = await provider.getConsentRequest(requestId);
  if (!consent) {
    response
      .status(410)
      .send("La solicitud venció. Cerrá esta ventana y conectá de nuevo.");
    return;
  }
  response.type("html").send(
    consentHtml(
      requestId,
      consent.clientName,
      consent.redirectHost,
      consent.scopes,
    ),
  );
});

app.post(
  "/mcp/consent",
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 8,
    standardHeaders: "draft-8",
    legacyHeaders: false,
  }),
  async (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    if (!isSameOriginConsentRequest(request)) {
      console.warn("Rejected MCP consent POST with invalid origin", {
        origin: request.get("origin") ?? null,
        fetchSite: request.get("sec-fetch-site") ?? null,
      });
      response.status(403).send("Origen no válido.");
      return;
    }
    const requestId = requestString(request, "request_id");
    const decision = requestString(request, "decision");
    const completedRedirect = requestId
      ? await findCompletedConsentRedirect(requestId)
      : null;
    if (completedRedirect) {
      response.redirect(303, completedRedirect);
      return;
    }
    const consent = requestId
      ? await provider.getConsentRequest(requestId)
      : null;
    if (!consent) {
      response
        .status(410)
        .send("La solicitud venció. Cerrá esta ventana y conectá de nuevo.");
      return;
    }
    if (decision === "deny") {
      response.redirect(
        303,
        await completeConsentIdempotently(requestId, false),
      );
      return;
    }
    if (decision !== "approve") {
      response.status(400).send("Decisión no válida.");
      return;
    }

    try {
      const expectedUsername = ownerUsername();
      const username = requestString(request, "username");
      const password = requestString(request, "password");
      if (username !== expectedUsername || !password) {
        response.status(401).type("html").send(
          consentHtml(
            requestId,
            consent.clientName,
            consent.redirectHost,
            consent.scopes,
            "El usuario o la contraseña de Grocy no son válidos.",
          ),
        );
        return;
      }
      const grocySession = await loginToGrocy(username, password);
      if (!grocySession) {
        response.status(401).type("html").send(
          consentHtml(
            requestId,
            consent.clientName,
            consent.redirectHost,
            consent.scopes,
            "El usuario o la contraseña de Grocy no son válidos.",
          ),
        );
        return;
      }
      response.redirect(
        303,
        await completeConsentIdempotently(requestId, true),
      );
    } catch (error) {
      response.status(503).type("html").send(
        consentHtml(
          requestId,
          consent.clientName,
          consent.redirectHost,
          consent.scopes,
          error instanceof Error ? error.message : "No se pudo autorizar.",
        ),
      );
    }
  },
);

const protectedResourceMetadataUrl =
  getOAuthProtectedResourceMetadataUrl(resourceUrl);

app.all(
  "/mcp",
  requireBearerAuth({
    verifier: provider,
    requiredScopes: [MCP_SCOPE.READ, MCP_SCOPE.WRITE],
    resourceMetadataUrl: protectedResourceMetadataUrl,
    expectedResource: resourceUrl,
  }),
  async (request, response) => {
    try {
      ownerUsername();
      if (!process.env.MCP_GROCY_PASSWORD) {
        throw new Error("Falta configurar MCP_GROCY_PASSWORD.");
      }
      const mcpServer = createKitchenMcpServer();
      const mcpTransport = new KitchenHTTPTransport({
        sessionIdGenerator: undefined,
      });
      response.once("close", () => {
        void mcpServer.close().catch((error: unknown) => {
          console.error("Mi cocina MCP request cleanup failed:", error);
        });
      });
      await mcpServer.connect(mcpTransport);
      await mcpTransport.handleRequest(request, response, request.body);
    } catch (error) {
      if (!response.headersSent) {
        response.status(500).json({
          error:
            error instanceof Error
              ? error.message
              : "No se pudo atender la solicitud MCP.",
        });
      }
    }
  },
);

app.use(
  (
    error: unknown,
    _request: Request,
    response: Response,
    next: (error?: unknown) => void,
  ) => {
    void next;
    console.error("Mi cocina MCP HTTP error:", error);
    if (!response.headersSent) {
      response.status(500).json({ error: "Error interno del servidor MCP." });
    }
  },
);

const port = Number(process.env.MCP_HTTP_PORT ?? 3003);
const host = process.env.MCP_HTTP_HOST ?? "127.0.0.1";

app.listen(port, host, () => {
  console.log(`Mi cocina MCP HTTP listening on ${host}:${port}`);
});
