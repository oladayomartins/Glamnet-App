import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Sent = { body: string; key: string | null };

/** Answers each POST /payment_intents with the next reply, recording what was sent. */
function stubIntents(replies: Array<{ status: number; body: unknown }>) {
  const sent: Sent[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: { body: string; headers: Record<string, string> }) => {
      sent.push({ body: decodeURIComponent(init.body), key: init.headers["idempotency-key"] ?? null });
      const reply = replies.shift();
      if (!reply) throw new Error("unexpected call");
      return new Response(JSON.stringify(reply.body), { status: reply.status });
    }),
  );
  return sent;
}

const OK = { status: 200, body: { id: "pi_1", client_secret: "secret", status: "requires_payment_method" } };
const HOLD = { bookingId: "b1", amountMinor: 5000, customerEmail: "a@example.com", description: "Hair" };

async function gateway() {
  vi.resetModules();
  const { paymentGateway } = await import("../payments");
  return paymentGateway();
}

describe("checkout payment method types", () => {
  beforeEach(() => vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x"));
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("offers Klarna alongside cards on a booking hold", async () => {
    const sent = stubIntents([OK]);
    await (await gateway()).authorise(HOLD);
    expect(sent[0].body).toContain("payment_method_types[0]=card");
    expect(sent[0].body).toContain("payment_method_types[1]=klarna");
    expect(sent[0].body).toContain("capture_method=manual");
  });

  it("follows STRIPE_PAYMENT_METHOD_TYPES, always keeping cards", async () => {
    vi.stubEnv("STRIPE_PAYMENT_METHOD_TYPES", "klarna");
    const sent = stubIntents([OK]);
    await (await gateway()).authorise(HOLD);
    expect(sent[0].body).toContain("payment_method_types[0]=card");
    expect(sent[0].body).toContain("payment_method_types[1]=klarna");
  });

  it("falls back to cards alone when Stripe refuses Klarna", async () => {
    const sent = stubIntents([
      { status: 400, body: { error: { message: "The payment method type \"klarna\" is invalid." } } },
      OK,
    ]);
    await expect((await gateway()).authorise(HOLD)).resolves.toMatchObject({ paymentIntentId: "pi_1" });
    expect(sent).toHaveLength(2);
    expect(sent[1].body).toContain("payment_method_types[0]=card");
    expect(sent[1].body).not.toContain("klarna");
    expect(sent[1].key).not.toBe(sent[0].key);
  });

  it("does not retry other refusals", async () => {
    const sent = stubIntents([{ status: 400, body: { error: { message: "Amount must be at least £0.30" } } }]);
    await expect((await gateway()).authorise(HOLD)).rejects.toThrow("Amount must be");
    expect(sent).toHaveLength(1);
  });

  it("holds with Klarna alone when the customer chose it, without a card fallback", async () => {
    const sent = stubIntents([OK]);
    await (await gateway()).authorise({ ...HOLD, klarnaOnly: true });
    expect(sent[0].body).toContain("payment_method_types[0]=klarna");
    expect(sent[0].body).not.toContain("=card");
    expect(sent[0].body).toContain("capture_method=manual");
    expect(sent[0].key).toBe("hold-b1-klarna");
  });
});
