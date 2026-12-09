import { NextRequest, NextResponse } from "next/server";
import { logoutFromGrocy } from "@/lib/grocy-server";
import { getGrocySession, SESSION_COOKIE_NAME } from "@/lib/session";

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (origin && origin !== request.nextUrl.origin) {
    return NextResponse.json({ error: "Solicitud no válida." }, { status: 403 });
  }

  const session = await getGrocySession();
  if (session) await logoutFromGrocy(session.cookieHeader);

  const response = NextResponse.json({ success: true });
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
  return response;
}
