import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());
void import("./http-server").catch((error: unknown) => {
  console.error("Mi cocina MCP HTTP failed to start:", error);
  process.exitCode = 1;
});
