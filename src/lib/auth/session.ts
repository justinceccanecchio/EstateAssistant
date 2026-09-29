import "server-only";
import { cookies } from "next/headers";
import { getRepo } from "../db";
import { SESSION_COOKIE, SESSION_DAYS } from "./constants";
import { hashToken, newToken } from "./crypto";

/** Create a session row and set the httpOnly cookie (route handlers / server actions only). */
export async function startSession(userId: string, orgId: string) {
  const repo = await getRepo();
  const token = newToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await repo.insertRow("sessions", { token_hash: hashToken(token), user_id: userId, org_id: orgId, expires_at: expires.toISOString() });
  await repo.updateRow("users", userId, { last_login_at: new Date().toISOString() });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" && !process.env.E2E,
    path: "/",
    expires,
  });
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) {
    const repo = await getRepo();
    await repo.deleteRows("sessions", { token_hash: hashToken(token) });
  }
  jar.delete(SESSION_COOKIE);
}
