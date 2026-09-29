import "server-only";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { getRepo } from "../db";
import type { Role, Workspace } from "../types";
import { hashToken } from "./crypto";
import { isPlatformAdminUser } from "../admin/access";
import { can, type Permission } from "./permissions";
import { SESSION_COOKIE } from "./constants";

export { DEFAULT_WORKSPACE_ID, DEFAULT_WORKSPACE_NAME } from "./constants";

/** Who is acting, for which company, with which role. */
export interface RequestContext {
  workspaceId: string;
  userId: string | null;
  role: Role;
  email?: string;
  name?: string;
  sessionId?: string;
  isPlatformAdmin?: boolean;
  emailVerified?: boolean;
}

export class AuthError extends Error {
  constructor(
    message: string,
    public status: 401 | 403 = 401,
  ) {
    super(message);
  }
}

/** Resolve the session cookie → user, company and role. Cached per request. */
export const getSessionContext = cache(async (): Promise<RequestContext | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const repo = await getRepo();
  const [session] = await repo.selectRows("sessions", { match: { token_hash: hashToken(token) }, limit: 1 });
  if (!session || session.expires_at < new Date().toISOString()) return null;
  const [user, [membership]] = await Promise.all([
    repo.getRow("users", session.user_id),
    repo.selectRows("memberships", { match: { org_id: session.org_id, user_id: session.user_id }, limit: 1 }),
  ]);
  if (!user || !membership) return null;
  return {
    workspaceId: session.org_id,
    userId: user.id,
    role: membership.role,
    email: user.email,
    name: user.name,
    sessionId: session.id,
    // Re-checked on every request, so revoked access ends even for open sessions.
    isPlatformAdmin: await isPlatformAdminUser(user),
    emailVerified: Boolean(user.email_verified_at),
  };
});

/** For API routes and services: throws AuthError when signed out. */
export async function getRequestContext(): Promise<RequestContext> {
  const ctx = await getSessionContext();
  if (!ctx) throw new AuthError("Please sign in.");
  return ctx;
}

/** For pages: redirects to sign-in when signed out. */
export async function requirePageContext(permission?: Permission): Promise<RequestContext> {
  const ctx = await getSessionContext();
  if (!ctx) redirect("/signin");
  if (permission && !can(ctx.role, permission)) redirect("/dashboard?denied=1");
  return ctx;
}

export function requirePermission(ctx: RequestContext, permission: Permission) {
  if (!can(ctx.role, permission)) throw new AuthError("Your role doesn't allow this. Ask an owner or admin.", 403);
}

export const getCompany = cache(async (workspaceId: string): Promise<Workspace> => {
  const repo = await getRepo();
  const ws = await repo.getWorkspace(workspaceId);
  if (!ws) throw new AuthError("Company not found.", 403);
  return ws;
});

/**
 * Platform-admin pages: anyone who isn't a verified platform admin gets a
 * plain "not found" (company owners and admins included).
 */
export async function requirePlatformAdmin(): Promise<RequestContext> {
  const ctx = await getSessionContext();
  if (!ctx) redirect("/signin?next=/admin");
  if (!ctx.isPlatformAdmin) notFound();
  return ctx;
}
