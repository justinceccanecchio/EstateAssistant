import { getCompany } from "@/lib/auth/context";
import { route, readJson } from "@/lib/http";
import { InviteSchema } from "@/lib/schemas-auth";
import { createInvite } from "@/lib/services/accounts";

export const POST = route({ perm: "members", write: true }, async ({ ctx, req }) => {
  const input = InviteSchema.parse(await readJson(req));
  const { invite, delivered, demoLink } = await createInvite(ctx, await getCompany(ctx.workspaceId), input, new URL(req.url).origin);
  return { invite: { id: invite.id, email: invite.email, role: invite.role, expires_at: invite.expires_at }, delivered, demoLink: demoLink ?? null };
});
