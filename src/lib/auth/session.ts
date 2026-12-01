import "server-only";
import { cookies } from "next/headers";
import { getRepo } from "../db";
import { DEMO_SESSION_HOURS, RETURN_COOKIE, SESSION_COOKIE, SESSION_DAYS } from "./constants";
import { hashToken, newToken } from "./crypto";

export const cookieOpts = (expires: Date) => ({
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production" && !process.env.E2E,
  path: "/",
  expires,
});

/** Create a session row and set the httpOnly cookie (route handlers / server actions only). */
/** orgId null = a platform-admin session without a customer company. */
export async function startSession(userId: string, orgId: string | null, opts: { demo?: boolean } = {}) {
  const repo = await getRepo();
  const token = newToken();
  const expires = new Date(Date.now() + (opts.demo ? DEMO_SESSION_HOURS * 3600_000 : SESSION_DAYS * 86_400_000));
  await repo.insertRow("sessions", { token_hash: hashToken(token), user_id: userId, org_id: orgId, expires_at: expires.toISOString() });
  await repo.updateRow("users", userId, { last_login_at: new Date().toISOString() });
  (await cookies()).set(SESSION_COOKIE, token, cookieOpts(expires));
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

/** The session row behind a raw cookie token, if it's still valid. */
async function validSession(token: string | undefined) {
  if (!token) return null;
  const repo = await getRepo();
  const [session] = await repo.selectRows("sessions", { match: { token_hash: hashToken(token) }, limit: 1 });
  return session && session.expires_at > new Date().toISOString() ? session : null;
}

/**
 * Before entering the demo company: keep a real session aside (untouched in
 * the database) so Exit demo can restore it. A previous demo session is ended.
 */
export async function setAsideSessionForDemo(isDemoCompany: (orgId: string | null) => Promise<boolean>) {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  const session = await validSession(token);
  if (!session) return;
  if (await isDemoCompany(session.org_id)) {
    await endSession();
    return;
  }
  jar.set(RETURN_COOKIE, token!, cookieOpts(new Date(session.expires_at)));
  jar.delete(SESSION_COOKIE);
}

/** Leave the demo: end the demo session and restore the real one if there was one. Returns true if restored. */
export async function exitDemo(isDemoCompany: (orgId: string | null) => Promise<boolean>): Promise<boolean> {
  const jar = await cookies();
  const current = await validSession(jar.get(SESSION_COOKIE)?.value);
  if (current && !(await isDemoCompany(current.org_id))) return true; // already in a real company
  await endSession();
  const saved = jar.get(RETURN_COOKIE)?.value;
  jar.delete(RETURN_COOKIE);
  const session = await validSession(saved);
  if (!session || (await isDemoCompany(session.org_id))) return false;
  jar.set(SESSION_COOKIE, saved!, cookieOpts(new Date(session.expires_at)));
  return true;
}
