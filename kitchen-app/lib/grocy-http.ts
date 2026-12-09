const GROCY_USER_AGENT = "MiCocina/1.0";

function getGrocyBaseUrl() {
  const configuredUrl = process.env.GROCY_BASE_URL?.replace(/\/+$/, "");
  if (!configuredUrl) {
    throw new Error("Falta configurar GROCY_BASE_URL.");
  }
  return configuredUrl.replace(/\/api$/i, "");
}

export async function loginToGrocy(username: string, password: string) {
  const response = await fetch(`${getGrocyBaseUrl()}/login`, {
    method: "POST",
    redirect: "manual",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": GROCY_USER_AGENT,
    },
    body: new URLSearchParams({ username, password }),
    cache: "no-store",
  });
  const location = response.headers.get("location") ?? "";
  const cookies = response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";", 1)[0])
    .filter((cookie) =>
      /^grocy_session_(access_token|remember_me_token)=.+$/.test(cookie),
    );

  if (/invalid=true/i.test(location) || cookies.length === 0) return null;

  const cookieHeader = cookies.join("; ");
  const result = await fetch(`${getGrocyBaseUrl()}/api/stock`, {
    headers: {
      Accept: "application/json",
      Cookie: cookieHeader,
      "User-Agent": GROCY_USER_AGENT,
    },
    cache: "no-store",
  });
  if (!result.ok) return null;
  return cookieHeader;
}

export async function logoutFromGrocy(cookieHeader: string) {
  try {
    await fetch(`${getGrocyBaseUrl()}/logout`, {
      headers: { Cookie: cookieHeader, "User-Agent": GROCY_USER_AGENT },
      cache: "no-store",
    });
  } catch {
    // Clearing the local session must still work if Grocy is unreachable.
  }
}

export async function grocyRequest(
  path: string,
  cookieHeader: string,
  init?: RequestInit,
) {
  const apiBase = `${getGrocyBaseUrl()}/api`;
  const response = await fetch(`${apiBase}/${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      Accept: "application/json",
      Cookie: cookieHeader,
      "User-Agent": GROCY_USER_AGENT,
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });

  return {
    status: response.status,
    body: await response.text(),
    contentType: response.headers.get("content-type") ?? "application/json",
  };
}
