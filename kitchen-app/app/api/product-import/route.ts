import { NextRequest, NextResponse } from "next/server";
import { importProductFromUrl } from "@/lib/product-import";
import { hasValidSession } from "@/lib/session";

export async function POST(request: NextRequest) {
  if (!(await hasValidSession())) {
    return NextResponse.json(
      { error: "Iniciá sesión nuevamente." },
      { status: 401 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Datos inválidos." }, { status: 400 });
  }

  if (
    typeof body !== "object" ||
    body === null ||
    !("url" in body) ||
    typeof body.url !== "string"
  ) {
    return NextResponse.json(
      { error: "Pegá el link de un producto." },
      { status: 400 },
    );
  }

  try {
    return NextResponse.json(await importProductFromUrl(body.url));
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "No se pudo importar el producto.";
    const status = message.startsWith("Pegá un link") ? 400 : 422;
    return NextResponse.json({ error: message }, { status });
  }
}
