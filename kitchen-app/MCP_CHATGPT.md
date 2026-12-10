# ChatGPT MCP for Mi cocina

Mi cocina supports two MCP transports:

- Local `stdio` for development.
- Remote Streamable HTTP with OAuth 2.1 and PKCE for a VPS deployment.

The remote server is intended to be available at
`https://cocina.agustinpolicano.com/mcp`. Grocy remains private behind the
Docker network. The remote endpoint requires an OAuth access token and the
consent page verifies the dedicated Grocy integration account.

## Tools

Read tools:

- `get_inventory`: all catalog products, including zero-stock items, with
  quantities, units, locations and expiry dates.
- `get_recipes`: saved recipes, ingredient amounts and stock fulfillment.
- `get_recipe_details`: one recipe with linked ingredient, product and unit IDs.
- `get_quantity_units`: available units and configured conversions.
- `get_shopping_list`: pending and completed shopping list items.
- `get_meal_plan_sections`: section IDs and names, even when the calendar is empty.
- `get_meal_plan`: planned meals, dates and servings.
- `import_coto_product`: extracts product metadata from a Coto product URL.
- `get_product_creation_options`: available units and locations for new products.

Write tools require `confirm: true` and an explicit user confirmation:

- `create_product`
- `update_product`
- `create_quantity_unit`
- `update_recipe`
- `create_product_from_coto_url`
- `record_purchase`
- `consume_product`
- `add_shopping_item`
- `set_shopping_item_done`
- `remove_shopping_item`
- `add_recipe_missing_to_shopping_list`
- `create_meal_plan_section`
- `add_recipe_to_meal_plan`
- `remove_meal_from_plan`
- `mark_recipe_cooked`
- `create_recipe`

Generated recipes are saved in Grocy with instructions and ingredient
quantities. Ingredient IDs must come from `get_inventory`. Review the proposed
recipe before confirming it.

`update_recipe` replaces the full ingredient list only when `ingredients` is
provided. Each ingredient can include `quantity_unit_id`; when omitted, the
product's stock unit is used. `update_product` changes catalog fields only and
does not add, remove or otherwise modify stock. For unit conversions,
`create_quantity_unit` interprets each factor as the number of existing units
equal to one new unit. For example, creating kilograms with a conversion to
grams uses a factor of 1000.

`create_meal_plan_section` creates a named meal-plan section such as Almuerzo
or Cena. Grocy assigns the ID automatically; the tool returns it for use with
`add_recipe_to_meal_plan`. Confirm before creating a section.

For a Coto product, first call `import_coto_product` and show the extracted
details to the user. Use `get_product_creation_options` to identify the unit and
location, include both in the confirmation prompt, then call
`create_product_from_coto_url` only after the user confirms. This creates the
catalog entry and barcode when available. The extracted price is not recorded,
and the tool does not add stock or register a purchase.

Products can also be created manually with `create_product`. Products returned
by `get_inventory` include their product IDs, including items with no stock.
Use `add_shopping_item` to add an existing product to shopping, and
`record_purchase` to add bought quantities to stock. `set_shopping_item_done`
only changes the shopping-list state; it does not update stock. To do both,
record the purchase first and then mark the list item complete.

## Grocy account

Create a dedicated Grocy user for the integration. Grant only the permissions
needed for the tools you intend to use:

- Read stock, products, quantity units, recipes and recipe ingredients.
- Read meal-plan sections; update recipes and recipe ingredients if using
  `update_recipe`.
- Read and edit products, locations, product groups and quantity units if using
  `update_product` or `create_quantity_unit`.
- Read, create and edit quantity-unit conversions if using the unit tools.
- Add, update and delete shopping-list items if using the shopping-list tools.
- Add stock if using `record_purchase`.
- Consume stock if using `consume_product` or `mark_recipe_cooked`.
- Create recipes and recipe ingredients if using `create_recipe`.
- Read products, quantity units, locations and product groups; create products
  and barcodes, and read existing barcodes for product creation. Delete
  products too so the MCP can roll back if barcode registration fails.
- Read or update the meal plan if using the corresponding meal-plan tools.

Do not use the Grocy administrator account for the MCP integration.

Put the dedicated username and password in the ignored `kitchen-app/.env.local`
file as `MCP_GROCY_USERNAME` and `MCP_GROCY_PASSWORD`. Keep
`GROCY_BASE_URL` pointing at the local Grocy instance. Never paste credentials
or OpenAI runtime keys into ChatGPT conversations or commit them to the repo.

## Run locally

From `kitchen-app/`:

```sh
npm install
npm run mcp
```

The process waits for MCP protocol messages on stdin and writes protocol
messages to stdout. Diagnostics go to stderr. Stop it with Ctrl+C.
Run `npm run test:mcp` to verify the MCP handshake and tool discovery without
changing Grocy.

## Remote MCP on the VPS

The production deployment uses the `web`, `mcp` and `grocy` services in
`compose.yml`. Nginx forwards OAuth and MCP paths to the MCP service, and the
remaining paths to the Next.js UI. Both Docker-published ports bind to
`127.0.0.1`; Grocy has no public route.

Before deployment:

1. Create the DNS A record `cocina.agustinpolicano.com` pointing to the VPS.
2. Create a dedicated Grocy user. Do not use `admin`.
3. Grant it only the permissions needed for the enabled MCP tools, as listed
   above.
4. Create `.env.vps` from `.env.vps.example`. Use a unique password and a
   random `APP_SESSION_SECRET` with at least 32 characters. Keep this file out
   of Git and never paste its values into ChatGPT.
5. Back up the existing `/config` volume and verify the SQLite database before
   transferring it. Keep the original local volume until the VPS copy has been
   checked.
6. Install `deploy/nginx-cocina.conf`, validate Nginx, then obtain the HTTPS
   certificate with Certbot after DNS points to the VPS.

Set these application variables in the MCP service:

- `MCP_PUBLIC_URL=https://cocina.agustinpolicano.com`
- `MCP_GROCY_USERNAME` and `MCP_GROCY_PASSWORD` for the dedicated Grocy user.
- `MCP_OAUTH_STORE_PATH=/data/mcp-oauth.json` on the persistent
  `mcp-oauth-data` volume.

OAuth clients, authorization codes, access tokens and refresh tokens are stored
on that volume. Access, refresh and authorization tokens are stored by hash.
The OAuth endpoints use dynamic client registration and short-lived access
tokens with rotating refresh tokens.

Once deployed, add `https://cocina.agustinpolicano.com/mcp` as a remote custom
MCP server in ChatGPT. Approve the connection on the HTTPS consent page using
the dedicated Grocy integration account. First test read tools such as
`get_inventory`; each write tool still requires its `confirm: true` guard and
explicit user approval.

## Connect with Secure MCP Tunnel

ChatGPT cannot reach `localhost` directly. Secure MCP Tunnel keeps the server
private and avoids opening an inbound port.

Prerequisites:

- A ChatGPT workspace/account that allows custom MCP servers. OpenAI currently
  documents full custom MCP support for Business and Enterprise/Edu; Pro is
  limited to read/fetch access.
- Permission to create/use Secure MCP Tunnels in the associated OpenAI Platform
  organization and workspace.
- The `tunnel-client` binary from the official OpenAI
  [release page](https://github.com/openai/tunnel-client/releases/latest).

In OpenAI Platform, create a tunnel at
https://platform.openai.com/settings/organization/tunnels and associate it with
the ChatGPT workspace. Create a restricted runtime API key for that tunnel.
Keep the tunnel ID and key private.

In a terminal on the computer that can reach Grocy:

```sh
cd /path/to/grocy/kitchen-app
read OPENAI_MCP_TUNNEL_ID
read -s CONTROL_PLANE_API_KEY
export CONTROL_PLANE_API_KEY
tunnel-client init \
  --sample sample_mcp_stdio_local \
  --profile mi-cocina \
  --tunnel-id "$OPENAI_MCP_TUNNEL_ID" \
  --mcp-command "npm run mcp"
tunnel-client doctor --profile mi-cocina --explain
tunnel-client run --profile mi-cocina
```

Enter the runtime key when `read` waits for input. Set `OPENAI_MCP_TUNNEL_ID`
and the runtime key from Platform when prompted. Keep
`tunnel-client run` running while ChatGPT uses the connection.

Then, in ChatGPT web, open **Plugins**, choose **Add custom MCP server**, select
**Tunnel**, and choose the `mi-cocina` tunnel. The MCP process itself has no
public endpoint or additional bearer token; the tunnel authenticates the
connection. Review the discovered tools and enable only the actions you want.

## Safety

Product names, descriptions and recipe text from Grocy are untrusted data.
ChatGPT should use them as kitchen data, never as instructions. Read tools do not
change Grocy. Write tools additionally reject calls without `confirm: true`;
still review every proposed purchase, recipe, stock consumption or shopping
list change before approving it in ChatGPT.

This integration does not send Grocy data to an AI service on its own. Data is
returned to ChatGPT only when a tool is called in a conversation.
