import { NextRequest, NextResponse } from "next/server";
import { loginToGrocy } from "@/lib/grocy-server";
import {
  sealGrocySession,
  SESSION_COOKIE_NAME,
  SESSION_DURATION,
} from "@/lib/session";

function isLoopbackOriginAlias(origin: string, expectedOrigin: string) {
  try {
    const actual = new URL(origin);
    const expected = new URL(expectedOrigin);
    const loopbackHosts = new Set(["localhost", "127.0.0.1"]);
    return (
      actual.protocol === expected.protocol &&
      actual.port === expected.port &&
      loopbackHosts.has(actual.hostname) &&
      loopbackHosts.has(expected.hostname)
    );
  } catch {
    return false;
  }
}

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  const expectedOrigin = process.env.APP_PUBLIC_URL
    ? new URL(process.env.APP_PUBLIC_URL).origin
    : request.nextUrl.origin;
  if (
    origin &&
    origin !== expectedOrigin &&
    !isLoopbackOriginAlias(origin, expectedOrigin)
  ) {
    return NextResponse.json({ error: "Solicitud no válida." }, { status: 403 });
  }

  if (
    !process.env.GROCY_BASE_URL ||
    !process.env.APP_SESSION_SECRET ||
    process.env.APP_SESSION_SECRET.length < 32
  ) {
    return NextResponse.json(
      { error: "Falta configurar Grocy y la clave de sesión de Mi cocina." },
      { status: 503 },
    );
  }

  let credentials: unknown;
  try {
    credentials = await request.json();
  } catch {
    return NextResponse.json({ error: "Datos inválidos." }, { status: 400 });
  }

  if (
    typeof credentials !== "object" ||
    credentials === null ||
    !("username" in credentials) ||
    !("password" in credentials) ||
    typeof credentials.username !== "string" ||
    typeof credentials.password !== "string" ||
    !credentials.username ||
    !credentials.password
  ) {
    return NextResponse.json(
      { error: "Ingresá el usuario y la contraseña de Grocy." },
      { status: 400 },
    );
  }

  let grocyCookieHeader: string | null;
  try {
    grocyCookieHeader = await loginToGrocy(
      credentials.username,
      credentials.password,
    );
  } catch {
    return NextResponse.json(
      { error: "No se pudo conectar con Grocy. Revisá GROCY_BASE_URL." },
      { status: 502 },
    );
  }

  if (!grocyCookieHeader) {
    return NextResponse.json(
      { error: "Grocy rechazó el usuario o la contraseña." },
      { status: 401 },
    );
  }

  const response = NextResponse.json({ success: true });
  response.cookies.set(
    SESSION_COOKIE_NAME,
    sealGrocySession(grocyCookieHeader),
    {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      maxAge: SESSION_DURATION,
    },
  );
  return response;
}
