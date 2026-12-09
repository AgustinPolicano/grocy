import { NextRequest, NextResponse } from "next/server";
import { grocyRequest } from "@/lib/grocy-server";
import { getGrocySession } from "@/lib/session";

const READ_ROUTES = [
  /^stock$/,
  /^stock\/volatile$/,
  /^stock\/products\/\d+$/,
  /^objects\/(products|product_groups|locations|recipes|recipes_pos|meal_plan|meal_plan_sections|shopping_list|quantity_units|shopping_locations)$/,
  /^recipes\/fulfillment$/,
  /^recipes\/\d+\/fulfillment$/,
  /^stock\/products\/by-barcode\/\d+$/,
  /^stock\/barcodes\/external-lookup\/\d+$/,
];

function isAllowed(method: string, segments: string[]) {
  if (segments.some((segment) => !segment || segment === "." || segment === "..")) {
    return false;
  }
  const path = segments.join("/");

  if (method === "GET") return READ_ROUTES.some((route) => route.test(path));
  if (method === "POST") {
    return (
      /^objects\/products$/.test(path) ||
      /^objects\/(product_groups|product_barcodes)$/.test(path) ||
      /^objects\/(shopping_list|meal_plan)$/.test(path) ||
      /^stock\/products\/\d+\/(add|consume)$/.test(path) ||
      /^stock\/products\/by-barcode\/\d+\/add$/.test(path) ||
      /^stock\/shoppinglist\/(add-product|remove-product)$/.test(path) ||
      /^recipes\/\d+\/(consume|add-not-fulfilled-products-to-shoppinglist)$/.test(
        path,
      )
    );
  }
  if (method === "PUT" || method === "DELETE") {
    return /^objects\/(shopping_list|meal_plan)\/\d+$/.test(path);
  }
  return false;
}

async function handle(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const session = await getGrocySession();
  if (!session) {
    return NextResponse.json(
      { error: "Iniciá sesión nuevamente." },
      { status: 401 },
    );
  }

  const { path } = await context.params;
  if (!isAllowed(request.method, path)) {
    return NextResponse.json(
      { error: "Operación no permitida." },
      { status: 403 },
    );
  }

  try {
    const query = request.nextUrl.search;
    const body = ["POST", "PUT", "PATCH"].includes(request.method)
      ? await request.text()
      : undefined;
    const result = await grocyRequest(
      `${path.map(encodeURIComponent).join("/")}${query}`,
      session.cookieHeader,
      {
        method: request.method,
        ...(body ? { body } : {}),
      },
    );
    return new NextResponse(result.body || null, {
      status: result.status,
      headers: { "Content-Type": result.contentType },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "No se pudo conectar con Grocy.";
    const status = message.startsWith("Falta configurar") ? 503 : 502;
    return NextResponse.json({ error: message }, { status });
  }
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const DELETE = handle;
