import "server-only";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { NotFoundError } from "./db/repository";
import { ServiceError } from "./services/items";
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
    if (err instanceof ServiceError) return NextResponse.json({ error: err.message, details: err.details }, { status: err.status });
    if (err instanceof UploadError) return NextResponse.json({ error: err.message }, { status: 400 });
    if (err instanceof NotFoundError) return NextResponse.json({ error: "Not found." }, { status: 404 });
    console.error("[api]", err);
    return NextResponse.json(
      { error: "Something went wrong on our side. Your saved data is safe — please try again." },
      { status: 500 },
    );
  }
}

export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new ServiceError("Request body must be JSON.");
  }
}
