/** Safeguards for a public deployment: the queue tick, photo serving and temporary storage. */
import { afterEach, describe, expect, it, vi } from "vitest";

const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
  vi.resetModules();
});

const tick = async () => (await import("@/app/api/queue/tick/route")).GET;

describe("queue tick", () => {
  it("refuses to run in production without CRON_SECRET", async () => {
    vi.stubEnv("NODE_ENV", "production");
    delete process.env.CRON_SECRET;
    const res = await (await tick())(new Request("http://x/api/queue/tick"));
    expect(res.status).toBe(503);
    vi.unstubAllEnvs();
  });

  it("requires the bearer secret when one is set", async () => {
    process.env.CRON_SECRET = "s3cret-value";
    const GET = await tick();
    expect((await GET(new Request("http://x/api/queue/tick"))).status).toBe(401);
    expect((await GET(new Request("http://x/api/queue/tick", { headers: { authorization: "Bearer wrong" } }))).status).toBe(401);
  });
});

describe("photo serving", () => {
  it("asks signed-out callers to sign in without revealing whether a photo exists", async () => {
    vi.doMock("@/lib/auth/context", () => ({ getSessionContext: async () => null }));
    const getPhoto = vi.fn();
    vi.doMock("@/lib/db", () => ({ getRepo: async () => ({ getPhoto, getItem: vi.fn() }), getStorage: vi.fn() }));
    const { GET } = await import("@/app/api/photos/[photoId]/route");
    const res = await GET(new Request("http://x/api/photos/abc"), { params: Promise.resolve({ photoId: "abc" }) } as never);
    expect(res.status).toBe(401);
    expect(getPhoto).not.toHaveBeenCalled();
    vi.doUnmock("@/lib/auth/context");
    vi.doUnmock("@/lib/db");
  });
});

describe("storage on Vercel", () => {
  it("refuses temporary local storage instead of silently losing data", async () => {
    process.env.VERCEL = "1";
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.ALLOW_TEMPORARY_STORAGE;
    const { getRepo } = await import("@/lib/db");
    await expect(getRepo()).rejects.toThrow(/Supabase is not configured/);
  });
});

describe("Stripe webhook with billing off", () => {
  const load = async () => (await import("@/lib/billing/stripe")).handleWebhook;
  const event = JSON.stringify({ id: "evt_1", object: "event", type: "customer.subscription.updated", livemode: true, data: { object: { id: "sub_1" } } });

  it("still verifies the signature when a signing secret is set, and does nothing else", async () => {
    process.env.BILLING_ENABLED = "false";
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_unit_test_secret";
    process.env.STRIPE_SECRET_KEY = "sk_live_unit";
    const handleWebhook = await load();
    const Stripe = (await import("stripe")).default;
    const sign = (secret: string) => new Stripe("sk_unused").webhooks.generateTestHeaderString({ payload: event, secret });
    await expect(handleWebhook(event, null)).rejects.toMatchObject({ status: 400, message: "Missing signature." });
    await expect(handleWebhook(event, sign("whsec_some_other_secret"))).rejects.toMatchObject({ status: 400, message: "Invalid signature." });
    await expect(handleWebhook(event, sign("whsec_unit_test_secret"))).resolves.toMatchObject({
      received: true,
      type: "customer.subscription.updated",
      livemode: true,
      signatureVerified: true,
      ignored: "billing is off on this server",
    });
  });

  it("without a signing secret, acknowledges and ignores", async () => {
    process.env.BILLING_ENABLED = "false";
    delete process.env.STRIPE_WEBHOOK_SECRET;
    const handleWebhook = await load();
    await expect(handleWebhook(event, null)).resolves.toMatchObject({ received: true, ignored: "billing is off on this server" });
  });
});
