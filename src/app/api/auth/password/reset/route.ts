import { handle, readJson } from "@/lib/http";
import { ResetSchema } from "@/lib/schemas-auth";
import { resetPassword } from "@/lib/services/accounts";

export const POST = (req: Request) =>
  handle(async () => {
    const { token, password } = ResetSchema.parse(await readJson(req));
    await resetPassword(token, password);
    return { ok: true };
  });
