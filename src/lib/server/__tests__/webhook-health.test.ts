import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/server/stripe-webhooks", () => ({
  WEBHOOK_EVENT_TYPES: ["payment_intent.succeeded", "account.updated", "charge.refunded"],
}));

const { countWebhookSecrets, summariseWebhookHealth } = await import("@/lib/server/webhook-health");

describe("countWebhookSecrets", () => {
  it("counts comma-separated secrets, ignoring blanks and spaces", () => {
    expect(countWebhookSecrets(undefined)).toBe(0);
    expect(countWebhookSecrets("")).toBe(0);
    expect(countWebhookSecrets("whsec_a")).toBe(1);
    expect(countWebhookSecrets("whsec_a, whsec_b,")).toBe(2);
  });
});

describe("summariseWebhookHealth", () => {
  it("is healthy with both destinations' secrets", () => {
    const health = summariseWebhookHealth(2, new Map());
    expect(health.ok).toBe(true);
    expect(health.detail).toMatch(/2 signing secrets/);
  });

  it("warns that vendors' bank set-up goes unheard with only one secret", () => {
    const health = summariseWebhookHealth(1, new Map());
    expect(health.ok).toBe(false);
    expect(health.detail).toMatch(/connected-accounts/);
  });

  it("warns that every event is refused with no secret", () => {
    expect(summariseWebhookHealth(0, new Map()).detail).toMatch(/every Stripe event is refused/);
  });

  it("shows when each type last arrived, which destination sends it, and the latest overall", () => {
    const early = new Date("2026-12-10T09:00:00Z");
    const late = new Date("2026-12-16T13:00:00Z");
    const health = summariseWebhookHealth(
      2,
      new Map([
        ["payment_intent.succeeded", early],
        ["account.updated", late],
      ]),
    );
    expect(health.events).toEqual([
      { type: "payment_intent.succeeded", destination: "platform", lastReceivedAt: early },
      { type: "account.updated", destination: "connect", lastReceivedAt: late },
      { type: "charge.refunded", destination: "platform", lastReceivedAt: null },
    ]);
    expect(health.lastReceivedAt).toEqual(late);
  });
});
