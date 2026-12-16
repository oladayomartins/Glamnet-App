import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Where "link / change my bank" sends a vendor: Stripe's onboarding form until
 * payouts work, then their Express dashboard, which is the only place an
 * Express account can change a linked bank.
 */

const db = vi.hoisted(() => ({
  provider: { findUniqueOrThrow: vi.fn(), updateMany: vi.fn() },
}));

vi.mock("@/lib/server/prisma", () => ({ prisma: db }));

type Reply = { status: number; body: unknown };

function stubStripe(replies: Record<string, Reply>) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: { method: string }) => {
      const key = `${init.method} ${new URL(url).pathname.replace(/^\/v1/, "")}`;
      calls.push(key);
      const reply = replies[key];
      if (!reply) throw new Error(`unexpected ${key}`);
      return new Response(JSON.stringify(reply.body), { status: reply.status });
    }),
  );
  return calls;
}

async function start(providerId = "p1") {
  vi.resetModules();
  const { startPayoutOnboarding } = await import("../provider-portal");
  return startPayoutOnboarding(providerId, "https://glamnet.test");
}

const LOGIN_LINK = "POST /accounts/acct_1/login_links";
const ACCOUNT_LINK = "POST /account_links";

describe("startPayoutOnboarding", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("sends a vendor whose bank is linked to their Express dashboard", async () => {
    db.provider.findUniqueOrThrow.mockResolvedValue({ id: "p1", email: "v@x.test", stripeAccountId: "acct_1", payoutsEnabled: true });
    const calls = stubStripe({ [LOGIN_LINK]: { status: 200, body: { url: "https://connect.stripe.com/express/x" } } });

    await expect(start()).resolves.toBe("https://connect.stripe.com/express/x");
    expect(calls).toEqual([LOGIN_LINK]);
  });

  it("falls back to the onboarding form when Stripe refuses the dashboard link", async () => {
    db.provider.findUniqueOrThrow.mockResolvedValue({ id: "p1", email: "v@x.test", stripeAccountId: "acct_1", payoutsEnabled: true });
    const calls = stubStripe({
      [LOGIN_LINK]: { status: 400, body: { error: { message: "Cannot create a login link for an account that has not completed onboarding." } } },
      [ACCOUNT_LINK]: { status: 200, body: { url: "https://connect.stripe.com/setup/x" } },
    });

    await expect(start()).resolves.toBe("https://connect.stripe.com/setup/x");
    expect(calls).toEqual([LOGIN_LINK, ACCOUNT_LINK]);
  });

  it("resumes onboarding for a vendor who started but can't be paid yet", async () => {
    db.provider.findUniqueOrThrow.mockResolvedValue({ id: "p1", email: "v@x.test", stripeAccountId: "acct_1", payoutsEnabled: false });
    const calls = stubStripe({ [ACCOUNT_LINK]: { status: 200, body: { url: "https://connect.stripe.com/setup/x" } } });

    await expect(start()).resolves.toBe("https://connect.stripe.com/setup/x");
    expect(calls).toEqual([ACCOUNT_LINK]);
  });

  it("creates the connected account for a vendor's first visit", async () => {
    db.provider.findUniqueOrThrow.mockResolvedValue({ id: "p1", email: "v@x.test", stripeAccountId: "", payoutsEnabled: false });
    db.provider.updateMany.mockResolvedValue({ count: 1 });
    const calls = stubStripe({
      "POST /accounts": { status: 200, body: { id: "acct_new" } },
      [ACCOUNT_LINK]: { status: 200, body: { url: "https://connect.stripe.com/setup/x" } },
    });

    await expect(start()).resolves.toBe("https://connect.stripe.com/setup/x");
    expect(calls).toEqual(["POST /accounts", ACCOUNT_LINK]);
    expect(db.provider.updateMany).toHaveBeenCalledWith({
      where: { id: "p1", stripeAccountId: "" },
      data: { stripeAccountId: "acct_new" },
    });
  });
});
