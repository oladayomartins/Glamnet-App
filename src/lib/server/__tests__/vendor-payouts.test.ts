import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Payouts to vendors' banks (lib/server/vendor-payouts.ts), against a small
 * in-memory database so a second run sees what the first one wrote.
 */

type Row = Record<string, unknown> & { id: string };

const store = vi.hoisted(() => ({
  bookings: [] as Row[],
  providers: [] as Row[],
  payouts: [] as Row[],
  events: [] as Row[],
  notifications: [] as Row[],
}));

/** Apply a Prisma-style update, increments included. */
function apply(row: Row, data: Record<string, unknown>) {
  for (const [key, value] of Object.entries(data)) {
    if (key === "events") continue;
    if (value && typeof value === "object" && "increment" in (value as object)) {
      row[key] = (row[key] as number) + (value as { increment: number }).increment;
    } else {
      row[key] = value;
    }
  }
}

const db = vi.hoisted(() => {
  const byId = (rows: Row[], id: unknown) => {
    const row = rows.find((candidate) => candidate.id === id);
    if (!row) throw new Error(`no row ${String(id)}`);
    return row;
  };
  return {
    booking: {
      findMany: vi.fn(async () =>
        store.bookings
          .filter((b) => b.vendorPayoutSettledAt === null && (b.transferId || b.reviewTipTransferId))
          .map((b) => ({
            ...b,
            provider: store.providers.find((p) => p.id === b.providerId) ?? null,
            vendorPayouts: store.payouts.filter((p) => p.bookingId === b.id).sort((x, y) => (x.sequence as number) - (y.sequence as number)),
          })),
      ),
      findUnique: vi.fn(async ({ where, include }: { where: { id: string }; include?: unknown }) => {
        const b = store.bookings.find((row) => row.id === where.id);
        if (!b) return null;
        return include
          ? {
              ...b,
              provider: store.providers.find((p) => p.id === b.providerId) ?? null,
              vendorPayouts: store.payouts.filter((p) => p.bookingId === b.id),
            }
          : { ...b };
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = byId(store.bookings, where.id);
        apply(row, data);
        return { ...row };
      }),
    },
    vendorPayout: {
      create: vi.fn(async ({ data }: { data: Omit<Row, "id"> }) => {
        if (store.payouts.some((p) => p.bookingId === data.bookingId && p.sequence === data.sequence)) {
          throw new Error("Unique constraint failed");
        }
        const row = { id: `row${store.payouts.length + 1}`, status: "PENDING", stripePayoutId: "", failureReason: "", approvedBy: "", approvalNote: "", ...data };
        store.payouts.push(row);
        return { ...row };
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = byId(store.payouts, where.id);
        apply(row, data);
        return { ...row };
      }),
    },
    provider: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => store.providers.find((p) => p.id === where.id) ?? null),
      findMany: vi.fn(async () => store.providers.filter((p) => p.stripeAccountId)),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = byId(store.providers, where.id);
        apply(row, data);
        return { ...row };
      }),
    },
    bookingStatusEvent: { create: vi.fn(async ({ data }: { data: Row }) => store.events.push(data)) },
    notification: { create: vi.fn(async ({ data }: { data: Row }) => store.notifications.push(data)) },
    $transaction: vi.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
  };
});

const gateway = vi.hoisted(() => ({
  mode: "stripe" as const,
  transferNet: vi.fn(),
  vendorAccountState: vi.fn(),
  applyPayoutControls: vi.fn(),
  createVendorPayout: vi.fn(),
  reverseTransfer: vi.fn(),
}));

const email = vi.hoisted(() => ({ sendEmails: vi.fn(async () => ({ ok: true, sent: 1 })) }));

vi.mock("@/lib/server/prisma", () => ({ prisma: db }));
vi.mock("@/lib/server/payments", () => {
  class PaymentError extends Error {}
  return { paymentGateway: () => gateway, PaymentError };
});
vi.mock("@/lib/server/email", () => email);
vi.mock("@/lib/server/gift-vouchers", () => ({ voucherAppliedToBooking: vi.fn(async () => 0) }));

const { payOutDueBookings, payOutBookingNow, checkVendorBalances, recoverVendorShare } = await import("../vendor-payouts");
const { PaymentError } = await import("../payments");

const DAY = 24 * 60 * 60_000;
const released = new Date("2026-12-01T12:00:00Z");
const at = (days: number) => new Date(released.getTime() + days * DAY);

/** £100 charged, £80 transferred to the vendor at release. */
function booking(overrides: Record<string, unknown> = {}): Row {
  return {
    id: "b1",
    providerId: "p1",
    status: "PAYMENT_RELEASED",
    settlementStatus: "CLOSED_UNCONTESTABLE",
    bookingType: "NORMAL",
    totalInvoicePriceMinor: 10_000,
    tipMinor: 0,
    discountMinor: 0,
    providerPayoutMinor: 8_000,
    cancellationFeeMinor: 0,
    cancellationFeePayoutMinor: 0,
    paymentStatus: "ESCROW_RELEASED",
    noShowAt: null,
    transferId: "tr_1",
    reviewTipTransferId: "",
    reviewTipMinor: 0,
    payoutHeld: false,
    refundId: "",
    clawbackMinor: 0,
    transferReversalId: "",
    payoutFrozen: false,
    payoutFrozenReason: "",
    payoutHoldReason: "",
    vendorPaidOutMinor: 0,
    vendorPayoutSettledAt: null,
    payoutAgeAlertedAt: null,
    escrowReleasedAt: released,
    disputeWindowClosesAt: released,
    disputeResolvedAt: null,
    reviewTipPaidAt: null,
    ...overrides,
  };
}

const vendor = (overrides: Record<string, unknown> = {}): Row => ({
  id: "p1",
  name: "Amara",
  stripeAccountId: "acct_v",
  createdAt: new Date("2026-01-01T00:00:00Z"),
  payoutControlsAt: new Date("2026-11-01T00:00:00Z"),
  negativeBalanceAlertedAt: null,
  ...overrides,
});

const healthy = { availableMinor: 50_000, pendingMinor: 0, payoutsEnabled: true, underReview: false, paysToCard: false };

beforeEach(() => {
  vi.clearAllMocks();
  store.bookings = [booking()];
  store.providers = [vendor()];
  store.payouts = [];
  store.events = [];
  store.notifications = [];
  vi.stubEnv("ADMIN_EMAILS", "ops@glamnet.test");
  gateway.transferNet.mockImplementation(async (id: string) => (id === "tr_1" ? 8_000 : id === "tr_tip" ? 500 : 0));
  gateway.vendorAccountState.mockResolvedValue(healthy);
  gateway.applyPayoutControls.mockResolvedValue({ manualPayouts: true, debitNegativeBalances: true, lossesOnPlatform: true });
  gateway.createVendorPayout.mockImplementation(async ({ idempotencyKey }: { idempotencyKey: string }) => ({ payoutId: `po_${idempotencyKey}` }));
  gateway.reverseTransfer.mockResolvedValue({ reversalId: "trr_1" });
});

describe("paying out a booking to the vendor's bank", () => {
  it("doesn't pay out before the 7-day refund window has closed", async () => {
    const result = await payOutDueBookings(at(6));

    expect(gateway.createVendorPayout).not.toHaveBeenCalled();
    expect(result.held).toBe(1);
    expect(store.bookings[0].payoutHoldReason).toMatch(/refund window/);
  });

  it("pays out what was transferred once the window has closed, keyed on the recorded payout", async () => {
    const result = await payOutDueBookings(at(7));

    expect(result).toMatchObject({ paid: 1, paidMinor: 8_000 });
    expect(gateway.createVendorPayout).toHaveBeenCalledWith({
      accountId: "acct_v",
      bookingId: "b1",
      amountMinor: 8_000,
      idempotencyKey: "vendor-payout-row1",
    });
    expect(store.payouts[0]).toMatchObject({ status: "PAID", stripePayoutId: "po_vendor-payout-row1", amountMinor: 8_000 });
    expect(store.bookings[0]).toMatchObject({ vendorPaidOutMinor: 8_000, payoutHoldReason: "" });
  });

  it("pays the vendor once however many times the job runs", async () => {
    await payOutDueBookings(at(7));
    const second = await payOutDueBookings(at(8));
    await payOutDueBookings(at(9));

    expect(gateway.createVendorPayout).toHaveBeenCalledTimes(1);
    expect(second.settled).toBe(1);
    expect(store.bookings[0].vendorPayoutSettledAt).toEqual(at(8));
  });

  it("sends a payout that may have gone again under the same key, rather than a second one", async () => {
    gateway.createVendorPayout.mockRejectedValueOnce(new Error("socket hang up"));
    const first = await payOutDueBookings(at(7));
    expect(first.failed).toBe(1);
    expect(store.payouts[0].status).toBe("PENDING");

    await payOutDueBookings(at(8));
    expect(gateway.createVendorPayout).toHaveBeenCalledTimes(2);
    expect(gateway.createVendorPayout.mock.calls[1][0].idempotencyKey).toBe("vendor-payout-row1");
    expect(store.payouts).toHaveLength(1);
    expect(store.payouts[0].status).toBe("PAID");
  });

  it("records a payout Stripe refused as failed, and tries afresh next time", async () => {
    gateway.createVendorPayout.mockRejectedValueOnce(new PaymentError("Insufficient funds in Stripe account."));
    await payOutDueBookings(at(7));

    expect(store.payouts[0]).toMatchObject({ status: "FAILED", failureReason: "Insufficient funds in Stripe account." });
    expect(store.bookings[0].payoutHoldReason).toMatch(/Stripe refused the payout/);

    await payOutDueBookings(at(8));
    expect(store.payouts[1]).toMatchObject({ sequence: 1, status: "PAID", amountMinor: 8_000 });
  });

  it("pays out only what a reversal has left with the vendor", async () => {
    gateway.transferNet.mockResolvedValue(5_000);
    await payOutDueBookings(at(7));
    expect(gateway.createVendorPayout).toHaveBeenCalledWith(expect.objectContaining({ amountMinor: 5_000 }));
  });

  it("pays out a tip added after the booking was settled, and only the tip", async () => {
    store.payouts = [{ id: "row0", bookingId: "b1", sequence: 0, amountMinor: 8_000, status: "PAID" }];
    store.bookings = [booking({ vendorPaidOutMinor: 8_000, reviewTipTransferId: "tr_tip", reviewTipPaidAt: at(2), vendorPayoutSettledAt: null })];

    await payOutDueBookings(at(8));
    expect(gateway.createVendorPayout).not.toHaveBeenCalled();
    await payOutDueBookings(at(9));
    expect(gateway.createVendorPayout).toHaveBeenCalledWith(expect.objectContaining({ amountMinor: 500 }));
  });

  it("holds the payout while a chargeback is open or a refund is being made", async () => {
    store.bookings = [booking({ payoutFrozen: true, payoutFrozenReason: "A card chargeback is open." }), booking({ id: "b2", refundId: "pending" })];
    const result = await payOutDueBookings(at(10));

    expect(gateway.createVendorPayout).not.toHaveBeenCalled();
    expect(result.held).toBe(2);
    expect(store.bookings[0].payoutHoldReason).toBe("A card chargeback is open.");
  });

  it("holds every payout for a vendor whose balance is negative", async () => {
    gateway.vendorAccountState.mockResolvedValue({ ...healthy, pendingMinor: -1_200 });
    await payOutDueBookings(at(10));
    expect(gateway.createVendorPayout).not.toHaveBeenCalled();
    expect(store.bookings[0].payoutHoldReason).toMatch(/negative/);
  });

  it("holds payouts the available balance can't cover, counting what this run already paid", async () => {
    gateway.vendorAccountState.mockResolvedValue({ ...healthy, availableMinor: 10_000 });
    store.bookings = [booking(), booking({ id: "b2" })];
    const result = await payOutDueBookings(at(10));

    expect(result).toMatchObject({ paid: 1, held: 1 });
    expect(store.bookings[1].payoutHoldReason).toMatch(/available Stripe balance/);
  });

  it("sets the payout controls on a vendor account that hasn't confirmed them, before paying", async () => {
    store.providers = [vendor({ payoutControlsAt: null })];
    await payOutDueBookings(at(10));

    expect(gateway.applyPayoutControls).toHaveBeenCalledWith("acct_v");
    expect(gateway.createVendorPayout).toHaveBeenCalledTimes(1);
  });

  it("doesn't pay a vendor whose account Stripe won't confirm GLAMNET covers losses for", async () => {
    store.providers = [vendor({ payoutControlsAt: null })];
    gateway.applyPayoutControls.mockResolvedValue({ manualPayouts: true, debitNegativeBalances: true, lossesOnPlatform: false });
    await payOutDueBookings(at(10));

    expect(gateway.createVendorPayout).not.toHaveBeenCalled();
    expect(store.bookings[0].payoutHoldReason).toMatch(/hasn't confirmed/);
  });

  it("alerts GLAMNET once when money has waited 75 days", async () => {
    gateway.vendorAccountState.mockResolvedValue({ ...healthy, payoutsEnabled: false });
    await payOutDueBookings(at(75));
    await payOutDueBookings(at(76));

    expect(store.notifications.filter((n) => n.audience === "ADMIN")).toHaveLength(1);
    expect(email.sendEmails).toHaveBeenCalledTimes(1);
    expect(store.bookings[0].payoutAgeAlertedAt).toEqual(at(75));
  });
});

describe("a staff override", () => {
  it("pays out inside the refund window and records who approved it and why", async () => {
    const outcome = await payOutBookingNow("b1", { actorEmail: "ops@glamnet.test", note: "Vendor's rent is due; long-standing vendor." }, at(1));

    expect(outcome).toEqual({ kind: "paid", amountMinor: 8_000 });
    expect(store.payouts[0]).toMatchObject({ approvedBy: "ops@glamnet.test", approvalNote: "Vendor's rent is due; long-standing vendor.", status: "PAID" });
    expect(store.events.at(-1)?.note).toMatch(/approved by ops@glamnet\.test/);
  });

  it("still never pays twice", async () => {
    await payOutBookingNow("b1", { actorEmail: "ops@glamnet.test", note: "Approved by the team." }, at(1));
    const again = await payOutBookingNow("b1", { actorEmail: "ops@glamnet.test", note: "Approved by the team." }, at(1));

    expect(again.kind).not.toBe("paid");
    expect(gateway.createVendorPayout).toHaveBeenCalledTimes(1);
  });
});

describe("taking the vendor's share back", () => {
  it("reverses the vendor's share of a lost chargeback, under the chargeback's key", async () => {
    const taken = await recoverVendorShare("b1", { lostMinor: 5_000, idempotencyKey: "chargeback-reversal-dp_1", reason: "a card chargeback was lost." });

    expect(taken).toBe(4_000);
    expect(gateway.reverseTransfer).toHaveBeenCalledWith({ bookingId: "b1", transferId: "tr_1", amountMinor: 4_000, idempotencyKey: "chargeback-reversal-dp_1" });
    expect(store.bookings[0].clawbackMinor).toBe(4_000);
  });

  it("never reverses more than the transfer still holds", async () => {
    gateway.transferNet.mockResolvedValue(1_000);
    await expect(recoverVendorShare("b1", { lostMinor: 10_000, idempotencyKey: "k", reason: "refund." })).resolves.toBe(1_000);
  });

  it("keeps the share back from a payout still held, instead of reversing", async () => {
    store.bookings = [booking({ transferId: "", payoutHeld: true })];
    await expect(recoverVendorShare("b1", { lostMinor: 10_000, idempotencyKey: "k", reason: "refund." })).resolves.toBe(8_000);
    expect(gateway.reverseTransfer).not.toHaveBeenCalled();
    expect(store.bookings[0].clawbackMinor).toBe(8_000);
  });

  it("takes a lost tip chargeback back from the tip in full", async () => {
    store.bookings = [booking({ reviewTipTransferId: "tr_tip", reviewTipMinor: 500 })];
    await expect(recoverVendorShare("b1", { lostMinor: 500, idempotencyKey: "k", reason: "tip chargeback.", tip: true })).resolves.toBe(500);
    expect(gateway.reverseTransfer).toHaveBeenCalledWith(expect.objectContaining({ transferId: "tr_tip", amountMinor: 500 }));
    expect(store.bookings[0].clawbackMinor).toBe(0);
  });
});

describe("watching for negative vendor balances", () => {
  it("alerts GLAMNET once per shortfall, and again after the balance recovers and drops", async () => {
    gateway.vendorAccountState.mockResolvedValue({ ...healthy, availableMinor: -2_500 });
    await expect(checkVendorBalances(at(1))).resolves.toEqual({ checked: 1, negative: 1 });
    await checkVendorBalances(at(2));
    expect(email.sendEmails).toHaveBeenCalledTimes(1);
    expect(store.providers[0].negativeBalanceAlertedAt).toEqual(at(1));

    gateway.vendorAccountState.mockResolvedValue(healthy);
    await checkVendorBalances(at(3));
    expect(store.providers[0].negativeBalanceAlertedAt).toBeNull();

    gateway.vendorAccountState.mockResolvedValue({ ...healthy, pendingMinor: -100 });
    await checkVendorBalances(at(4));
    expect(email.sendEmails).toHaveBeenCalledTimes(2);
  });
});
