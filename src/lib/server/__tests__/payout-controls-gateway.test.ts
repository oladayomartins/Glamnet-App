import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The Stripe requests behind the payout guardrails: every vendor account on
 * manual payouts with bank debits and GLAMNET responsible for losses, the
 * read-back that confirms it, and payouts made on the vendor's account.
 */

interface Call {
  key: string;
  body: URLSearchParams;
  headers: Record<string, string>;
}

function stubStripe(replies: Record<string, unknown>) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: { method: string; body?: string; headers: Record<string, string> }) => {
      const parsed = new URL(url);
      const key = `${init.method} ${parsed.pathname.replace(/^\/v1/, "")}`;
      calls.push({ key, body: new URLSearchParams(init.body ?? parsed.search), headers: init.headers });
      if (!(key in replies)) throw new Error(`unexpected ${key}`);
      return new Response(JSON.stringify(replies[key]), { status: 200 });
    }),
  );
  return calls;
}

async function gateway() {
  vi.resetModules();
  const { paymentGateway } = await import("../payments");
  return paymentGateway();
}

const GUARDED = {
  id: "acct_1",
  payouts_enabled: true,
  settings: { payouts: { schedule: { interval: "manual" }, debit_negative_balances: true } },
  controller: { losses: { payments: "application" } },
  requirements: { disabled_reason: null },
  external_accounts: { data: [{ object: "bank_account", default_for_currency: true }] },
};

describe("payout guardrails at Stripe", () => {
  beforeEach(() => vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x"));
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("creates a vendor account on manual payouts with bank debits, GLAMNET covering losses", async () => {
    const calls = stubStripe({ "POST /accounts": { id: "acct_new" } });
    await expect((await gateway()).createConnectedAccount({ email: "v@x.test", providerId: "p1" })).resolves.toBe("acct_new");

    const body = calls[0].body;
    expect(body.get("settings[payouts][schedule][interval]")).toBe("manual");
    expect(body.get("settings[payouts][debit_negative_balances]")).toBe("true");
    expect(body.get("controller[losses][payments]")).toBe("application");
    expect(body.get("controller[stripe_dashboard][type]")).toBe("express");
    expect(body.get("controller[fees][payer]")).toBe("application");
    expect(body.get("type")).toBeNull();
  });

  it("applies the controls to an existing account and reads back what Stripe holds", async () => {
    const calls = stubStripe({ "POST /accounts/acct_1": GUARDED });
    await expect((await gateway()).applyPayoutControls("acct_1")).resolves.toEqual({
      manualPayouts: true,
      debitNegativeBalances: true,
      lossesOnPlatform: true,
    });
    expect(calls[0].body.get("settings[payouts][schedule][interval]")).toBe("manual");
    expect(calls[0].body.get("settings[payouts][debit_negative_balances]")).toBe("true");
  });

  it("reports an account Stripe left on automatic payouts or without loss cover", async () => {
    stubStripe({
      "POST /accounts/acct_1": { ...GUARDED, settings: { payouts: { schedule: { interval: "daily" } } }, controller: {} },
    });
    await expect((await gateway()).applyPayoutControls("acct_1")).resolves.toEqual({
      manualPayouts: false,
      debitNegativeBalances: false,
      lossesOnPlatform: false,
    });
  });

  it("reads the vendor's GBP balance on their own account", async () => {
    const calls = stubStripe({
      "GET /accounts/acct_1": { ...GUARDED, external_accounts: { data: [{ object: "card", default_for_currency: true }] } },
      "GET /balance": {
        available: [{ amount: 12_000, currency: "gbp" }, { amount: 500, currency: "eur" }],
        pending: [{ amount: -300, currency: "gbp" }],
      },
    });
    await expect((await gateway()).vendorAccountState("acct_1")).resolves.toEqual({
      availableMinor: 12_000,
      pendingMinor: -300,
      payoutsEnabled: true,
      underReview: false,
      paysToCard: true,
    });
    expect(calls[1].headers["stripe-account"]).toBe("acct_1");
  });

  it("pays out in pence, on the vendor's account, under the given idempotency key", async () => {
    const calls = stubStripe({ "POST /payouts": { id: "po_1" } });
    await expect(
      (await gateway()).createVendorPayout({ accountId: "acct_1", bookingId: "b1", amountMinor: 8_000, idempotencyKey: "vendor-payout-row1" }),
    ).resolves.toEqual({ payoutId: "po_1" });
    expect(calls[0].headers["stripe-account"]).toBe("acct_1");
    expect(calls[0].headers["idempotency-key"]).toBe("vendor-payout-row1");
    expect(calls[0].body.get("amount")).toBe("8000");
    expect(calls[0].body.get("currency")).toBe("gbp");
  });

  it("reads what a transfer still leaves with the vendor", async () => {
    stubStripe({ "GET /transfers/tr_1": { amount: 8_000, amount_reversed: 2_000 } });
    await expect((await gateway()).transferNet("tr_1")).resolves.toBe(6_000);
  });

  it("reverses a transfer under its own key, so a chargeback and a refund can both be taken back", async () => {
    const calls = stubStripe({ "POST /transfers/tr_1/reversals": { id: "trr_1" } });
    await (await gateway()).reverseTransfer({ bookingId: "b1", transferId: "tr_1", amountMinor: 4_000, idempotencyKey: "chargeback-reversal-dp_1" });
    expect(calls[0].headers["idempotency-key"]).toBe("chargeback-reversal-dp_1");
  });
});
