/** Without an API key, analysis refuses clearly; it never falls back to placeholder results. */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "ea-noai-"));
process.env.DATA_DIR = dataDir;
delete process.env.AI_PROVIDER;
delete process.env.ANTHROPIC_API_KEY;
delete process.env.QWEN_API_KEY;
delete process.env.DASHSCOPE_API_KEY;
process.env.DEMO_SEED = "false";
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
afterAll(() => rmSync(dataDir, { recursive: true, force: true }));

describe("AI not configured", () => {
  it("explains the setup instead of returning mock results", async () => {
    const { activeAiProvider, AI_NOT_CONFIGURED_MESSAGE } = await import("@/lib/env");
    expect(activeAiProvider()).toBe("none");
    const repo = await (await import("@/lib/db")).getRepo();
    const svc = await import("@/lib/services/items");
    const photos = await import("@/lib/services/photos");
    const bulk = await import("@/lib/services/bulk");
    const ws = await repo.createWorkspace({ name: "No AI Co", plan: "trial", subscription_status: "trialing" });
    const ctx = { workspaceId: ws.id, userId: "u", role: "owner" as const };
    const sale = await repo.createSale({ workspace_id: ws.id, name: "P", address: null, city: null, state: null, zip: null, start_date: null, end_date: null, notes: null });
    const { item } = await svc.createItem(ctx, sale.id, { client_request_id: "no-ai-item-1" });
    await photos.savePhoto(item, { buffer: readFileSync(path.join(__dirname, "..", "fixtures", "lamp-full.jpg")), type: "image/jpeg", name: "a.jpg" });
    await expect(svc.queueAnalysis(ctx, item.id)).rejects.toThrow(AI_NOT_CONFIGURED_MESSAGE);
    await expect(bulk.runBulkAction(ctx, sale.id, { ids: [item.id] }, { action: "analyze" })).rejects.toThrow(/isn't set up/);
    const after = (await repo.getItem(item.id))!;
    expect(after.status).toBe("draft");
    expect(after.ai_draft).toBeNull();
    expect(await repo.listPhotos(item.id)).toHaveLength(1); // photos are kept
  });
});
