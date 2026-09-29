import { route, readJson } from "@/lib/http";
import { RoleChangeSchema } from "@/lib/schemas-auth";
import { changeRole, removeMember } from "@/lib/services/accounts";

export const PATCH = route<{ userId: string }>({ perm: "members" }, async ({ ctx, req, params }) => {
  const { role } = RoleChangeSchema.parse(await readJson(req));
  await changeRole(ctx, params.userId, role);
  return { ok: true };
});

export const DELETE = route<{ userId: string }>({ perm: "members" }, async ({ ctx, params }) => {
  await removeMember(ctx, params.userId);
  return { ok: true };
});
