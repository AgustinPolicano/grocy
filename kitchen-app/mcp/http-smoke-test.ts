import assert from "node:assert/strict";
import { createServer } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createKitchenMcpServer } from "./server";

const httpServer = createServer(async (request, response) => {
  const server = createKitchenMcpServer();
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });

  response.once("close", () => {
    void server.close().catch((error: unknown) => {
      console.error("MCP HTTP smoke-test cleanup failed:", error);
    });
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(request, response);
  } catch (error) {
    console.error("MCP HTTP smoke-test request failed:", error);
    if (!response.headersSent) {
      response.statusCode = 500;
      response.end("MCP request failed");
    }
  }
});

async function verifyClient(baseUrl: URL) {
  const client = new Client({
    name: "mi-cocina-http-smoke-test",
    version: "1.0.0",
  });
  const transport = new StreamableHTTPClientTransport(baseUrl);

  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    assert.equal(tools.length, 18);
  } finally {
    await client.close();
  }
}

async function main() {
  await new Promise<void>((resolve, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(0, "127.0.0.1", resolve);
  });

  const address = httpServer.address();
  assert.ok(address && typeof address !== "string");
  const baseUrl = new URL(`http://127.0.0.1:${address.port}/mcp`);

  try {
    await verifyClient(baseUrl);
    await verifyClient(baseUrl);
    console.log("MCP HTTP smoke test OK. Sequential stateless clients exposed 18 tools.");
  } finally {
    await new Promise<void>((resolve, reject) => {
      httpServer.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
