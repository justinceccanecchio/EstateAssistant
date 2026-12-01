import { cookies } from "next/headers";
import { GOOGLE_PENDING_COOKIE } from "@/lib/auth/constants";
import { handle, readJson } from "@/lib/http";
import { GoogleLinkConfirmSchema } from "@/lib/schemas-auth";
import { confirmLinkProof } from "@/lib/services/google-accounts";
import { applyOutcome } from "../../responses";

export const POST = (req: Request) =>
  handle(async () => {
    const { token: proof } = GoogleLinkConfirmSchema.parse(await readJson(req));
    const token = (await cookies()).get(GOOGLE_PENDING_COOKIE)?.value;
    return { ok: true, redirect: await applyOutcome(await confirmLinkProof(token, proof, new URL(req.url).origin)) };
  });
