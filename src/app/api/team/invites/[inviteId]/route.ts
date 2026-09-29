import { route } from "@/lib/http";
import { revokeInvite } from "@/lib/services/accounts";

export const DELETE = route<{ inviteId: string }>({ perm: "members" }, async ({ ctx, params }) => {
  await revokeInvite(ctx, params.inviteId);
  return { ok: true };
});
