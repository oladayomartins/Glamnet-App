import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { refundIdempotencyKey, reversalIdempotencyKey } from "../payments";

describe("refund and reversal idempotency keys", () => {
  const base = { bookingId: "bk_1", alreadyRefundedMinor: 0, amountMinor: 2_000 };

  it("stay the same for an identical retry, so a lost reply can't pay twice", () => {
    expect(refundIdempotencyKey(base)).toBe(refundIdempotencyKey({ ...base }));
  });

  it("differ for a retry with another amount, and for a later refund of the same amount", () => {
    expect(refundIdempotencyKey({ ...base, amountMinor: 1_500 })).not.toBe(refundIdempotencyKey(base));
    expect(refundIdempotencyKey({ ...base, alreadyRefundedMinor: 2_000 })).not.toBe(refundIdempotencyKey(base));
  });

  it("work the same way for reversals", () => {
    const reversal = { bookingId: "bk_1", alreadyReversedMinor: 0, amountMinor: 500 };
    expect(reversalIdempotencyKey(reversal)).toBe(reversalIdempotencyKey({ ...reversal }));
    expect(reversalIdempotencyKey({ ...reversal, amountMinor: 400 })).not.toBe(reversalIdempotencyKey(reversal));
    expect(reversalIdempotencyKey({ ...reversal, alreadyReversedMinor: 500 })).not.toBe(reversalIdempotencyKey(reversal));
  });
});

describe("StripeGateway refunds", () => {
  const sent: Array<{ key: string; idempotency: string | null; body: string }> = [];

  beforeEach(() => {
    sent.length = 0;
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => {
        const path = new URL(url).pathname.replace(/^\/v1/, "");
        sent.push({ key: `${init.method} ${path}`, idempotency: init.headers["idempotency-key"] ?? null, body: init.body ?? "" });
        if (path === "/refunds") return new Response(JSON.stringify({ id: "re_1" }), { status: 200 });
        if (path === "/transfers/tr_1/reversals") return new Response(JSON.stringify({ id: "trr_1" }), { status: 200 });
        if (path === "/payment_intents/pi_1") {
          return new Response(JSON.stringify({ latest_charge: { amount_refunded: 1_200 } }), { status: 200 });
        }
        if (path === "/transfers/tr_1") return new Response(JSON.stringify({ amount_reversed: 300 }), { status: 200 });
        throw new Error(`unexpected ${path}`);
      }),
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  async function gateway() {
    vi.resetModules();
    const { paymentGateway } = await import("../payments");
    return paymentGateway();
  }

  it("keys each refund and reversal by its step and amount", async () => {
    const stripe = await gateway();
    await stripe.refund({ bookingId: "bk_1", paymentIntentId: "pi_1", amountMinor: 800, alreadyRefundedMinor: 1_200 });
    await stripe.reverseTransfer({ bookingId: "bk_1", transferId: "tr_1", amountMinor: 200, alreadyReversedMinor: 300 });
    expect(sent.map(({ key, idempotency }) => [key, idempotency])).toEqual([
      ["POST /refunds", "refund-bk_1-1200-800"],
      ["POST /transfers/tr_1/reversals", "reversal-bk_1-300-200"],
    ]);
    expect(sent[0].body).toContain("amount=800");
  });

  it("reads what Stripe has already refunded and reversed", async () => {
    const stripe = await gateway();
    expect(await stripe.refundedSoFar("pi_1")).toBe(1_200);
    expect(await stripe.reversedSoFar("tr_1")).toBe(300);
    expect(sent[0].key).toBe("GET /payment_intents/pi_1");
  });
});
