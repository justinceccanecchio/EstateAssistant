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

describe("plan switching permissions", () => {
  const call = async (role: "owner" | "admin" | "pricer" | "staff") => {
    vi.resetModules();
    vi.doMock("@/lib/auth/context", async (orig) => ({
      ...(await orig<typeof import("@/lib/auth/context")>()),
      getRequestContext: async () => ({ workspaceId: "org", userId: "u", role, email: "x@y.test", isPlatformAdmin: false }),
    }));
    const { POST } = await import("@/app/api/billing/switch/route");
    const res = await POST(new Request("http://x/api/billing/switch", { method: "POST", headers: { "Content-Type": "application/json", Origin: "http://x" }, body: JSON.stringify({ action: "preview", to: "unlimited" }) }), { params: Promise.resolve({}) } as never);
    vi.doUnmock("@/lib/auth/context");
    return res.status;
  };
  it("only owners can preview or confirm a plan change", async () => {
    process.env.BILLING_ENABLED = "false";
    for (const role of ["admin", "pricer", "staff"] as const) expect(await call(role)).toBe(403);
    expect(await call("owner")).toBe(404); // owner passes the permission check; billing is off here
  });
});

describe("billing lock shared by all servers", () => {
  it("one holder at a time; expired leases can be taken over; only the holder releases", async () => {
    const { mkdtempSync, rmSync } = await import("node:fs");
    const os = await import("node:os");
    const path = await import("node:path");
    const dir = mkdtempSync(path.join(os.tmpdir(), "ea-lock-"));
    const { LocalRepository } = await import("@/lib/db/local");
    // Two repository instances over the same folder stand in for two servers.
    const a = new LocalRepository(dir), b = new LocalRepository(dir);
    expect(await a.acquireLock("billing:org", "server-a", 60_000)).toBe(true);
    expect(await b.acquireLock("billing:org", "server-b", 60_000)).toBe(false);
    await b.releaseLock("billing:org", "server-b"); // not the holder: no effect
    expect(await b.acquireLock("billing:org", "server-b", 60_000)).toBe(false);
    await a.releaseLock("billing:org", "server-a");
    expect(await b.acquireLock("billing:org", "server-b", 1)).toBe(true);
    await new Promise((r) => setTimeout(r, 20)); // server-b "crashes"; its lease expires
    expect(await a.acquireLock("billing:org", "server-a", 60_000)).toBe(true);
    expect(await a.acquireLock("billing:other-org", "server-a", 60_000)).toBe(true); // per business
    rmSync(dir, { recursive: true, force: true });
  });

  it("a second request while a change is in progress gets a clear answer and does nothing", async () => {
    const { mkdtempSync } = await import("node:fs");
    const os = await import("node:os");
    const path = await import("node:path");
    process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), "ea-lock2-"));
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.VERCEL;
    const { withBillingLock } = await import("@/lib/billing/lock");
    let release!: () => void;
    let ran = 0;
    const first = withBillingLock("org1", () => new Promise<void>((r) => { ran++; release = r; }));
    await new Promise((r) => setTimeout(r, 30));
    await expect(withBillingLock("org1", async () => { ran++; })).rejects.toMatchObject({ status: 409, details: { code: "billing_in_progress" } });
    release();
    await first;
    await expect(withBillingLock("org1", async () => { ran++; })).resolves.toBeUndefined();
    expect(ran).toBe(2);
  });
});
