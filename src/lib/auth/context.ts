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

/** The signed-in user from the session cookie, with or without a company. Cached per request. */
export const getAuthSession = cache(async () => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const repo = await getRepo();
  const [session] = await repo.selectRows("sessions", { match: { token_hash: hashToken(token) }, limit: 1 });
  if (!session || session.expires_at < new Date().toISOString()) return null;
  const user = await repo.getRow("users", session.user_id);
  return user ? { session, user } : null;
});

/**
 * Customer app context: user, company and role. Sessions without a company
 * (platform admins who aren't customers) have no customer context. Cached per request.
 */
export const getSessionContext = cache(async (): Promise<RequestContext | null> => {
  const auth = await getAuthSession();
  const orgId = auth?.session.org_id;
  if (!auth || !orgId) return null;
  const { session, user } = auth;
  const repo = await getRepo();
  const [membership] = await repo.selectRows("memberships", { match: { org_id: orgId, user_id: session.user_id }, limit: 1 });
  if (!membership) return null;
  return {
    workspaceId: orgId,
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

/** Platform-admin identity: needs no company. */
export interface AdminContext {
  userId: string;
  email: string;
  name: string;
  sessionId: string;
  hasCompany: boolean;
  isPlatformAdmin: boolean;
}

/** Re-checks platform-admin access on every request (approved grant + confirmed email). */
export const getAdminContext = cache(async (): Promise<AdminContext | null> => {
  const auth = await getAuthSession();
  if (!auth) return null;
  const { session, user } = auth;
  return {
    userId: user.id,
    email: user.email,
    name: user.name,
    sessionId: session.id,
    hasCompany: Boolean(session.org_id),
    isPlatformAdmin: await isPlatformAdminUser(user),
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
 * Platform-admin pages. Signed out → /admin/signin. Signed in without admin
 * access (company owners and admins included) → plain "not found".
 */
export async function requirePlatformAdmin(): Promise<AdminContext> {
  const ctx = await getAdminContext();
  if (!ctx) redirect("/admin/signin");
  if (!ctx.isPlatformAdmin) notFound();
  return ctx;
}
