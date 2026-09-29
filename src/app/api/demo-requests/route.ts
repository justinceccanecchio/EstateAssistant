import { z } from "zod";
import { getRepo } from "@/lib/db";
import { handle, readJson } from "@/lib/http";
import { checkRateLimit } from "@/lib/services/accounts";

const Schema = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(120),
  email: z.string().trim().toLowerCase().email("Enter a valid email address.").max(200),
  company: z.string().trim().min(1, "Enter your company.").max(160),
  phone: z.string().trim().max(40).optional().transform((v) => v || null),
  sales_per_year: z.string().trim().max(40).optional().transform((v) => v || null),
  message: z.string().trim().max(3000).optional().transform((v) => v || null),
});

export const POST = (req: Request) =>
  handle(async () => {
    const input = Schema.parse(await readJson(req));
    checkRateLimit(`demo-request:${req.headers.get("x-forwarded-for") ?? "local"}`, 5, 60 * 60_000);
    const repo = await getRepo();
    await repo.insertRow("demo_requests", { ...input, phone: input.phone ?? null, sales_per_year: input.sales_per_year ?? null, message: input.message ?? null });
    return { ok: true };
  });
