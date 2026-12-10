import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const client = new Client({ name: "mi-cocina-smoke-test", version: "1.0.0" });
const transport = new StdioClientTransport({
  command: process.execPath,
  args: ["node_modules/tsx/dist/cli.mjs", "mcp/stdio-entry.ts"],
  cwd: process.cwd(),
});

async function main() {
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    const toolNames = tools.map((tool) => tool.name);
    const expectedTools = [
      "get_inventory",
      "import_coto_product",
      "get_product_creation_options",
      "create_product_from_coto_url",
      "create_product",
      "update_product",
      "get_quantity_units",
      "create_quantity_unit",
      "get_recipes",
      "get_recipe_details",
      "update_recipe",
      "get_shopping_list",
      "add_shopping_item",
      "set_shopping_item_done",
      "remove_shopping_item",
      "get_meal_plan_sections",
      "create_meal_plan_section",
      "get_meal_plan",
      "add_recipe_to_meal_plan",
      "remove_meal_from_plan",
      "add_recipe_missing_to_shopping_list",
      "record_purchase",
      "consume_product",
      "mark_recipe_cooked",
      "create_recipe",
    ];

    for (const name of expectedTools) {
      assert(toolNames.includes(name), `MCP tool is missing: ${name}`);
    }
    console.log(`MCP handshake OK. Exposed ${toolNames.length} tools.`);
  } finally {
    await client.close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
