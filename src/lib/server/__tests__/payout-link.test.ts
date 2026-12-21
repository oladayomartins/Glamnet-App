import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Where "link / change my bank" sends a vendor: Stripe's onboarding form until
 * payouts work, then their Express dashboard, which is the only place an
 * Express account can change a linked bank.
 */

const db = vi.hoisted(() => ({
  provider: { findUniqueOrThrow: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn(), update: vi.fn() },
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

async function refresh(providerId = "p1") {
  vi.resetModules();
  const { refreshPayoutStatus } = await import("../provider-portal");
  return refreshPayoutStatus(providerId);
}

const FOREIGN = {
  status: 400,
  body: { error: { message: "You requested an account link for an account that is not connected to your platform or does not exist." } },
};

/** Payout guardrails already confirmed on the account (vendor-payouts.ts). */
const CONFIRMED = new Date("2026-12-01T00:00:00Z");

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

  it("puts an account made before the payout guardrails on manual payouts and bank debits first", async () => {
    db.provider.findUniqueOrThrow.mockResolvedValue({ id: "p1", email: "v@x.test", stripeAccountId: "acct_1", payoutsEnabled: false, payoutControlsAt: null });
    db.provider.findUnique.mockResolvedValue({ id: "p1", stripeAccountId: "acct_1" });
    const calls = stubStripe({
      "POST /accounts/acct_1": {
        status: 200,
        body: {
          id: "acct_1",
          settings: { payouts: { schedule: { interval: "manual" }, debit_negative_balances: true } },
          controller: { losses: { payments: "application" } },
        },
      },
      [ACCOUNT_LINK]: { status: 200, body: { url: "https://connect.stripe.com/setup/x" } },
    });

    await expect(start()).resolves.toBe("https://connect.stripe.com/setup/x");
    expect(calls).toEqual(["POST /accounts/acct_1", ACCOUNT_LINK]);
    expect(db.provider.update).toHaveBeenCalledWith({ where: { id: "p1" }, data: { payoutControlsAt: expect.any(Date) } });
  });

  it("sends a vendor whose bank is linked to their Express dashboard", async () => {
    db.provider.findUniqueOrThrow.mockResolvedValue({ id: "p1", email: "v@x.test", payoutControlsAt: CONFIRMED, stripeAccountId: "acct_1", payoutsEnabled: true });
    const calls = stubStripe({ [LOGIN_LINK]: { status: 200, body: { url: "https://connect.stripe.com/express/x" } } });

    await expect(start()).resolves.toBe("https://connect.stripe.com/express/x");
    expect(calls).toEqual([LOGIN_LINK]);
  });

  it("falls back to the onboarding form when Stripe refuses the dashboard link", async () => {
    db.provider.findUniqueOrThrow.mockResolvedValue({ id: "p1", email: "v@x.test", payoutControlsAt: CONFIRMED, stripeAccountId: "acct_1", payoutsEnabled: true });
    const calls = stubStripe({
      [LOGIN_LINK]: { status: 400, body: { error: { message: "Cannot create a login link for an account that has not completed onboarding." } } },
      [ACCOUNT_LINK]: { status: 200, body: { url: "https://connect.stripe.com/setup/x" } },
    });

    await expect(start()).resolves.toBe("https://connect.stripe.com/setup/x");
    expect(calls).toEqual([LOGIN_LINK, ACCOUNT_LINK]);
  });

  it("resumes onboarding for a vendor who started but can't be paid yet", async () => {
    db.provider.findUniqueOrThrow.mockResolvedValue({ id: "p1", email: "v@x.test", payoutControlsAt: CONFIRMED, stripeAccountId: "acct_1", payoutsEnabled: false });
    const calls = stubStripe({ [ACCOUNT_LINK]: { status: 200, body: { url: "https://connect.stripe.com/setup/x" } } });

    await expect(start()).resolves.toBe("https://connect.stripe.com/setup/x");
    expect(calls).toEqual([ACCOUNT_LINK]);
  });

  it("creates the connected account for a vendor's first visit", async () => {
    db.provider.findUniqueOrThrow.mockResolvedValue({ id: "p1", email: "v@x.test", payoutControlsAt: CONFIRMED, stripeAccountId: "", payoutsEnabled: false });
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

  it("replaces a stored account Stripe doesn't recognise with a fresh one", async () => {
    db.provider.findUniqueOrThrow
      .mockResolvedValueOnce({ id: "p1", email: "v@x.test", payoutControlsAt: CONFIRMED, stripeAccountId: "acct_old", payoutsEnabled: false })
      .mockResolvedValueOnce({ id: "p1", email: "v@x.test", payoutControlsAt: CONFIRMED, stripeAccountId: "", payoutsEnabled: false });
    db.provider.updateMany.mockResolvedValue({ count: 1 });
    let accountLinks = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: { method: string; body?: string }) => {
        const path = new URL(url).pathname.replace(/^\/v1/, "");
        if (path === "/accounts") return new Response(JSON.stringify({ id: "acct_new" }), { status: 200 });
        if (path === "/account_links") {
          accountLinks += 1;
          const reply = init.body?.includes("acct_old") ? FOREIGN : { status: 200, body: { url: "https://connect.stripe.com/setup/new" } };
          return new Response(JSON.stringify(reply.body), { status: reply.status });
        }
        throw new Error(`unexpected ${path}`);
      }),
    );

    await expect(start()).resolves.toBe("https://connect.stripe.com/setup/new");
    expect(accountLinks).toBe(2);
    expect(db.provider.updateMany).toHaveBeenCalledWith({
      where: { id: "p1", stripeAccountId: "acct_old" },
      data: { stripeAccountId: "", payoutsEnabled: false },
    });
  });

  it("never treats a simulated account id as a real Stripe account", async () => {
    db.provider.findUniqueOrThrow
      .mockResolvedValueOnce({ id: "p1", email: "v@x.test", payoutControlsAt: CONFIRMED, stripeAccountId: "sim_acct_p1", payoutsEnabled: true })
      .mockResolvedValueOnce({ id: "p1", email: "v@x.test", payoutControlsAt: CONFIRMED, stripeAccountId: "", payoutsEnabled: false });
    db.provider.updateMany.mockResolvedValue({ count: 1 });
    const calls = stubStripe({
      "POST /accounts": { status: 200, body: { id: "acct_new" } },
      [ACCOUNT_LINK]: { status: 200, body: { url: "https://connect.stripe.com/setup/x" } },
    });

    await expect(start()).resolves.toBe("https://connect.stripe.com/setup/x");
    expect(calls).toEqual(["POST /accounts", ACCOUNT_LINK]);
    expect(db.provider.updateMany).toHaveBeenCalledWith({
      where: { id: "p1", stripeAccountId: "sim_acct_p1" },
      data: { stripeAccountId: "", payoutsEnabled: false },
    });
  });

  it("gives up rather than looping if the fresh account is refused too", async () => {
    db.provider.findUniqueOrThrow
      .mockResolvedValueOnce({ id: "p1", email: "v@x.test", payoutControlsAt: CONFIRMED, stripeAccountId: "acct_old", payoutsEnabled: false })
      .mockResolvedValueOnce({ id: "p1", email: "v@x.test", payoutControlsAt: CONFIRMED, stripeAccountId: "", payoutsEnabled: false });
    db.provider.updateMany.mockResolvedValue({ count: 1 });
    stubStripe({ "POST /accounts": { status: 200, body: { id: "acct_new" } }, [ACCOUNT_LINK]: FOREIGN });

    await expect(start()).rejects.toThrow(/not connected to your platform/);
  });
});

describe("refreshPayoutStatus", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("marks a vendor unlinked when their stored account isn't on this platform", async () => {
    db.provider.findUniqueOrThrow.mockResolvedValue({ id: "p1", stripeAccountId: "acct_old", payoutsEnabled: true });
    db.provider.updateMany.mockResolvedValue({ count: 1 });
    stubStripe({ "GET /accounts/acct_old": { status: 404, body: { error: { message: "No such account: 'acct_old'" } } } });

    await expect(refresh()).resolves.toBe(false);
    expect(db.provider.updateMany).toHaveBeenCalledWith({
      where: { id: "p1", stripeAccountId: "acct_old" },
      data: { stripeAccountId: "", payoutsEnabled: false },
    });
  });
});
