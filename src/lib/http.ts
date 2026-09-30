import "server-only";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AuthError, getAdminContext, getCompany, getRequestContext, requirePermission, type AdminContext, type RequestContext } from "./auth/context";
import type { Permission } from "./auth/permissions";
import { assertWritable } from "./billing/entitlements";
import { NotFoundError } from "./db/repository";
import { ServiceError } from "./errors";
import { UploadError } from "./services/photos";

/**
 * Wrap a route handler so failures become friendly JSON messages instead of
 * raw 500s. Details are logged server-side only.
 */
export async function handle(fn: () => Promise<Response | unknown>): Promise<Response> {
  try {
    const result = await fn();
    if (result instanceof Response) return result;
    return NextResponse.json(result ?? { ok: true });
  } catch (err) {
    if (err instanceof ZodError) {
      const issue = err.issues[0];
      const field = issue?.path?.join(".");
      return NextResponse.json({ error: issue ? `${field ? `${field}: ` : ""}${issue.message}` : "Invalid input", issues: err.issues }, { status: 400 });
    }
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    if (err instanceof ServiceError) return NextResponse.json({ error: err.message, details: err.details }, { status: err.status });
    if (err instanceof UploadError) return NextResponse.json({ error: err.message }, { status: 400 });
    if (err instanceof NotFoundError) return NextResponse.json({ error: "Not found." }, { status: 404 });
    console.error("[api]", err);
    return NextResponse.json({ error: "Something went wrong on our side. Your saved data is safe — please try again." }, { status: 500 });
  }
}

export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new ServiceError("Request body must be JSON.");
  }
}

/**
 * Authenticated route: resolves the signed-in user and company, checks the
 * role permission, and (for writes) that the company's plan allows changes.
 */
export function route<P = Record<string, never>>(
  opts: { perm: Permission; write?: boolean },
  fn: (args: { ctx: RequestContext; req: Request; params: P }) => Promise<unknown>,
) {
  return (req: Request, routeCtx: { params: Promise<P> }) =>
    handle(async () => {
      const ctx = await getRequestContext();
      requirePermission(ctx, opts.perm);
      if (opts.write) assertWritable(await getCompany(ctx.workspaceId));
      return fn({ ctx, req, params: await routeCtx.params });
    });
}

/**
 * Platform-admin API route: anyone who isn't a verified platform admin gets
 * 404 (not 403), so the endpoints don't reveal themselves. Customer roles
 * never pass this check.
 */
export function adminRoute<P = Record<string, never>>(fn: (args: { ctx: AdminContext; req: Request; params: P }) => Promise<unknown>) {
  return (req: Request, routeCtx: { params: Promise<P> }) =>
    handle(async () => {
      const ctx = await getAdminContext();
      if (!ctx?.isPlatformAdmin) return NextResponse.json({ error: "Not found." }, { status: 404 });
      return fn({ ctx, req, params: await routeCtx.params });
    });
}
