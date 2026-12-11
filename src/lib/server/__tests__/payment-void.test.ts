import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

async function gateway() {
  vi.resetModules();
  const { paymentGateway } = await import("../payments");
  return paymentGateway();
}

const CANCEL = "POST /payment_intents/pi_1/cancel";
const GET = "GET /payment_intents/pi_1";
const REFUSED = {
  status: 400,
  body: { error: { message: "You cannot cancel this PaymentIntent because it has a status of canceled." } },
};

describe("StripeGateway.void", () => {
  beforeEach(() => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("cancels a live hold", async () => {
    const calls = stubStripe({ [CANCEL]: { status: 200, body: { status: "canceled" } } });
    await expect((await gateway()).void("pi_1")).resolves.toBeUndefined();
    expect(calls).toEqual([CANCEL]);
  });

  it("treats a hold Stripe already cancelled as released", async () => {
    const calls = stubStripe({ [CANCEL]: REFUSED, [GET]: { status: 200, body: { status: "canceled" } } });
    await expect((await gateway()).void("pi_1")).resolves.toBeUndefined();
    expect(calls).toEqual([CANCEL, GET]);
  });

  it("still fails for a payment that was captured", async () => {
    stubStripe({
      [CANCEL]: { status: 400, body: { error: { message: "status of succeeded" } } },
      [GET]: { status: 200, body: { status: "succeeded" } },
    });
    await expect((await gateway()).void("pi_1")).rejects.toThrow("status of succeeded");
  });

  it("keeps the original error when the status check fails too", async () => {
    stubStripe({ [CANCEL]: REFUSED, [GET]: { status: 500, body: {} } });
    await expect((await gateway()).void("pi_1")).rejects.toThrow("status of canceled");
  });
});
