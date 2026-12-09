import "server-only";

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import { cookies } from "next/headers";

export const SESSION_COOKIE_NAME = "mi_cocina_session";
export const SESSION_DURATION = 60 * 60 * 24 * 7;

interface GrocySession {
  cookieHeader: string;
  expiresAt: number;
}

function getEncryptionKey() {
  const secret = process.env.APP_SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("APP_SESSION_SECRET debe tener al menos 32 caracteres.");
  }
  return createHash("sha256").update(secret).digest();
}

export function sealGrocySession(cookieHeader: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", getEncryptionKey(), iv);
  const session: GrocySession = {
    cookieHeader,
    expiresAt: Math.floor(Date.now() / 1000) + SESSION_DURATION,
  };
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(session), "utf8"),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString(
    "base64url",
  );
}

export function unsealGrocySession(value: string | undefined) {
  if (!value) return null;

  try {
    const payload = Buffer.from(value, "base64url");
    if (payload.length < 29) return null;

    const iv = payload.subarray(0, 12);
    const authTag = payload.subarray(12, 28);
    const encrypted = payload.subarray(28);
    const decipher = createDecipheriv("aes-256-gcm", getEncryptionKey(), iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([
      decipher.update(encrypted),
      decipher.final(),
    ]).toString("utf8");
    const session = JSON.parse(decrypted) as Partial<GrocySession>;

    if (
      typeof session.cookieHeader !== "string" ||
      !session.cookieHeader ||
      typeof session.expiresAt !== "number" ||
      session.expiresAt <= Date.now() / 1000
    ) {
      return null;
    }
    return session as GrocySession;
  } catch {
    return null;
  }
}

export async function getGrocySession() {
  const cookieStore = await cookies();
  return unsealGrocySession(cookieStore.get(SESSION_COOKIE_NAME)?.value);
}

export async function hasValidSession() {
  return (await getGrocySession()) !== null;
}
