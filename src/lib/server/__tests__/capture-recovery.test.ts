import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Capturing a hold when Stripe answers "unexpected state": carry on if the
 * money was in fact already taken (never paying the vendor twice), and say so
 * plainly if the hold is gone.
 */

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

async function load() {
  vi.resetModules();
  const payments = await import("../payments");
  return { gateway: payments.paymentGateway(), HoldGoneError: payments.HoldGoneError };
}

const CAPTURE = "POST /payment_intents/pi_1/capture";
const INTENT = "GET /payment_intents/pi_1";
const TRANSFERS = "GET /transfers";
const TRANSFER = "POST /transfers";
const UNEXPECTED = (status: string) => ({
  status: 400,
  body: { error: { message: `This PaymentIntent could not be captured because it has a status of ${status}.` } },
});
const release = { bookingId: "b1", paymentIntentId: "pi_1", destinationAccountId: "acct_1", payoutMinor: 5_000 };

describe("StripeGateway.captureAndTransfer", () => {
  beforeEach(() => vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x"));
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("captures and pays as normal", async () => {
    const calls = stubStripe({
      [CAPTURE]: { status: 200, body: { latest_charge: "ch_1" } },
      [TRANSFER]: { status: 200, body: { id: "tr_new" } },
    });
    const { gateway } = await load();
    await expect(gateway.captureAndTransfer(release)).resolves.toEqual({ transferId: "tr_new" });
    expect(calls).toEqual([CAPTURE, TRANSFER]);
  });

  it("pays the vendor when the hold was already captured but they were never paid", async () => {
    const calls = stubStripe({
      [CAPTURE]: UNEXPECTED("succeeded"),
      [INTENT]: { status: 200, body: { status: "succeeded", latest_charge: "ch_1", amount_received: 6_000 } },
      [TRANSFERS]: { status: 200, body: { data: [] } },
      [TRANSFER]: { status: 200, body: { id: "tr_new" } },
    });
    const { gateway } = await load();
    await expect(gateway.captureAndTransfer(release)).resolves.toEqual({ transferId: "tr_new" });
    expect(calls).toEqual([CAPTURE, INTENT, TRANSFERS, TRANSFER]);
  });

  it("never pays twice: reuses the payout already made, ignoring tips", async () => {
    const calls = stubStripe({
      [CAPTURE]: UNEXPECTED("succeeded"),
      [INTENT]: { status: 200, body: { status: "succeeded", latest_charge: "ch_1", amount_received: 6_000 } },
      [TRANSFERS]: {
        status: 200,
        body: {
          data: [
            { id: "tr_tip", destination: "acct_1", metadata: { bookingId: "b1", tip: "true" } },
            { id: "tr_paid", destination: "acct_1", metadata: { bookingId: "b1" } },
          ],
        },
      },
    });
    const { gateway } = await load();
    await expect(gateway.captureAndTransfer(release)).resolves.toEqual({ transferId: "tr_paid" });
    expect(calls).not.toContain(TRANSFER);
  });

  it("refuses to carry on when a different amount was captured than this ruling asks", async () => {
    stubStripe({
      [CAPTURE]: UNEXPECTED("succeeded"),
      [INTENT]: { status: 200, body: { status: "succeeded", latest_charge: "ch_1", amount_received: 6_000 } },
    });
    const { gateway } = await load();
    await expect(gateway.captureAndTransfer({ ...release, captureMinor: 2_000 })).rejects.toThrow(/status of succeeded/);
  });

  it("reports a hold that is gone as HoldGoneError", async () => {
    stubStripe({
      [CAPTURE]: UNEXPECTED("canceled"),
      [INTENT]: { status: 200, body: { status: "canceled", latest_charge: null, amount_received: 0 } },
    });
    const { gateway, HoldGoneError } = await load();
    await expect(gateway.captureAndTransfer(release)).rejects.toBeInstanceOf(HoldGoneError);
  });

  it("passes other refusals through unchanged", async () => {
    stubStripe({
      [CAPTURE]: UNEXPECTED("requires_payment_method"),
      [INTENT]: { status: 200, body: { status: "requires_payment_method", latest_charge: null, amount_received: 0 } },
    });
    const { gateway, HoldGoneError } = await load();
    const error = await gateway.captureAndTransfer(release).catch((caught: unknown) => caught);
    expect(error).not.toBeInstanceOf(HoldGoneError);
    expect(String(error)).toMatch(/requires_payment_method/);
  });
});
