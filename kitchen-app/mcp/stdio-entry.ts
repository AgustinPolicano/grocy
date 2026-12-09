import { loadEnvConfig } from "@next/env";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

loadEnvConfig(process.cwd());

async function main() {
  const { createKitchenMcpServer } = await import("./server");
  const transport = new StdioServerTransport();
  await createKitchenMcpServer().connect(transport);
}

main().catch((error: unknown) => {
  console.error("Mi cocina MCP failed to start:", error);
  process.exitCode = 1;
});
