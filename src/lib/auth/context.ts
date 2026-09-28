/**
 * Request context: who is acting, and in which workspace.
 *
 * Today this is a single-operator prototype, so every request resolves to
 * the demo workspace. To add authentication later:
 *   1. Resolve the signed-in user here (e.g. Supabase Auth via cookies()).
 *   2. Look up the user's workspace membership and return that workspace id.
 *   3. Enable the RLS policies sketched in supabase/migrations (workspace_members).
 * Every repository call already receives workspace_id, so no data-layer
 * rewrite is required.
 */
export const DEFAULT_WORKSPACE_ID = "00000000-0000-4000-8000-000000000001";
export const DEFAULT_WORKSPACE_NAME = "Demo Workspace";

export interface RequestContext {
  workspaceId: string;
  /** Null until authentication exists. */
  userId: string | null;
}

export async function getRequestContext(): Promise<RequestContext> {
  return { workspaceId: DEFAULT_WORKSPACE_ID, userId: null };
}
