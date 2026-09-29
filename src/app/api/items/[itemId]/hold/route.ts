import { z } from "zod";
import { route, readJson } from "@/lib/http";
import { setHold } from "@/lib/services/selling";

const Schema = z.object({ name: z.string().trim().min(1, "Who is it held for?").max(120), phone: z.string().trim().max(40).nullable().optional(), hours: z.number().min(0.25).max(72).default(2) });

export const POST = route<{ itemId: string }>({ perm: "sell", write: true }, async ({ ctx, req, params }) => ({ item: await setHold(ctx, params.itemId, Schema.parse(await readJson(req))) }));
export const DELETE = route<{ itemId: string }>({ perm: "sell", write: true }, async ({ ctx, params }) => ({ item: await setHold(ctx, params.itemId, null) }));
