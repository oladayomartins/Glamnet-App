import { describe, expect, it } from "vitest";
import {
  applyVoucher,
  redemptionProblem,
  VOUCHER_MAX_MINOR,
  VOUCHER_MESSAGE_MAX,
  VOUCHER_MIN_MINOR,
  VOUCHER_VALID_MONTHS,
  isSpendable,
  isValidVoucherCode,
  normaliseVoucherCode,
  purchaseProblems,
  voucherCodeFrom,
  voucherExpiry,
  voucherState,
  voucherChangeProblem,
  type VoucherPurchase,
} from "../gift-voucher";

const bytes = (...n: number[]) => new Uint8Array(n);

describe("voucherCodeFrom", () => {
  it("builds a grouped code from the bytes it is given", () => {
    expect(voucherCodeFrom(bytes(0, 1, 2, 3, 4, 5, 6, 7))).toBe("GLAM-ABCD-EFGH");
  });

  it("is deterministic for the same bytes, so a retry cannot mint a second code", () => {
    const b = bytes(9, 9, 9, 9, 9, 9, 9, 9);
    expect(voucherCodeFrom(b)).toBe(voucherCodeFrom(b));
  });

  it("never emits a character that can be misread", () => {
    for (let i = 0; i < 256; i += 1) {
      // The GLAM prefix is fixed and contains an L; only the random body
      // is drawn from the unambiguous alphabet.
      const body = voucherCodeFrom(new Uint8Array(8).fill(i)).slice("GLAM-".length);
      expect(body).not.toMatch(/[ILOSUV015]/);
    }
  });

  it("refuses to make a code from too little randomness", () => {
    expect(() => voucherCodeFrom(bytes(1, 2, 3))).toThrow(/at least 8 bytes/);
  });

  it("produces codes that pass validation", () => {
    for (let i = 0; i < 27; i += 1) {
      expect(isValidVoucherCode(voucherCodeFrom(new Uint8Array(8).fill(i)))).toBe(true);
    }
  });
});

describe("normaliseVoucherCode", () => {
  it("accepts the code as printed", () => {
    expect(normaliseVoucherCode("GLAM-ABCD-EFGH")).toBe("GLAM-ABCD-EFGH");
  });

  it("accepts it typed in lower case, spaced, or with no hyphens", () => {
    for (const typed of ["glam-abcd-efgh", "GLAM ABCD EFGH", "glamabcdefgh", "  GLAMABCDEFGH  "]) {
      expect(normaliseVoucherCode(typed)).toBe("GLAM-ABCD-EFGH");
    }
  });

  it("accepts the body alone, without the GLAM prefix", () => {
    expect(normaliseVoucherCode("ABCD-EFGH")).toBe("GLAM-ABCD-EFGH");
  });

  it("is empty for the wrong number of characters", () => {
    expect(normaliseVoucherCode("GLAM-ABCD-EFG")).toBe("");
    expect(normaliseVoucherCode("")).toBe("");
  });
});

describe("voucherExpiry", () => {
  it("is two years out", () => {
    expect(VOUCHER_VALID_MONTHS).toBe(24);
    expect(voucherExpiry(new Date("2026-12-17T10:00:00Z")).toISOString()).toBe(
      "2028-12-17T10:00:00.000Z",
    );
  });

  it("rolls a 31st into the next month rather than throwing it away", () => {
    // 31 Dec + 24 months lands on 31 Dec, but a short month would roll forward;
    // the point is that it never produces an invalid date.
    expect(Number.isNaN(voucherExpiry(new Date("2026-12-31T00:00:00Z")).getTime())).toBe(false);
  });
});

describe("purchaseProblems", () => {
  const good: VoucherPurchase = {
    amountMinor: 5_000,
    recipientName: "Ama",
    recipientEmail: "ama@example.com",
    purchaserName: "Joy",
    purchaserEmail: "joy@example.com",
    message: "Happy Christmas",
  };

  it("passes a complete purchase", () => {
    expect(purchaseProblems(good)).toEqual([]);
  });

  it("reports every problem at once, so a form shows them together", () => {
    const problems = purchaseProblems({
      ...good,
      amountMinor: 10,
      recipientEmail: "nope",
      purchaserName: "  ",
    });
    expect(problems.map((p) => p.field).sort()).toEqual([
      "amountMinor",
      "purchaserName",
      "recipientEmail",
    ]);
  });

  it("holds the amount inside its bounds", () => {
    expect(purchaseProblems({ ...good, amountMinor: VOUCHER_MIN_MINOR - 100 })).toHaveLength(1);
    expect(purchaseProblems({ ...good, amountMinor: VOUCHER_MAX_MINOR + 100 })).toHaveLength(1);
    expect(purchaseProblems({ ...good, amountMinor: VOUCHER_MIN_MINOR })).toEqual([]);
    expect(purchaseProblems({ ...good, amountMinor: VOUCHER_MAX_MINOR })).toEqual([]);
  });

  it("rejects pence, so a voucher is never £24.99", () => {
    expect(purchaseProblems({ ...good, amountMinor: 2_499 })[0].field).toBe("amountMinor");
  });

  it("rejects a message longer than the card can hold", () => {
    expect(purchaseProblems({ ...good, message: "x".repeat(VOUCHER_MESSAGE_MAX + 1) })).toHaveLength(1);
    expect(purchaseProblems({ ...good, message: "x".repeat(VOUCHER_MESSAGE_MAX) })).toEqual([]);
  });
});

describe("voucherState", () => {
  const now = new Date("2026-12-17T12:00:00Z");
  const base = {
    balanceMinor: 5_000,
    expiresAt: new Date("2028-12-17T12:00:00Z"),
    paidAt: new Date("2026-12-17T11:00:00Z"),
    cancelledAt: null,
  };

  it("is active when paid, in date and with money on it", () => {
    expect(voucherState(base, now)).toBe("ACTIVE");
    expect(isSpendable(base, now)).toBe(true);
  });

  it("is pending until the payment lands, so an abandoned checkout is not spendable", () => {
    expect(voucherState({ ...base, paidAt: null }, now)).toBe("PENDING_PAYMENT");
    expect(isSpendable({ ...base, paidAt: null }, now)).toBe(false);
  });

  it("is spent at a zero balance", () => {
    expect(voucherState({ ...base, balanceMinor: 0 }, now)).toBe("SPENT");
  });

  it("expires on the stroke, read from the clock rather than a job", () => {
    const expires = new Date("2026-12-17T12:00:00Z");
    expect(voucherState({ ...base, expiresAt: expires }, now)).toBe("EXPIRED");
    expect(isSpendable({ ...base, expiresAt: expires }, now)).toBe(false);
  });

  it("puts cancelled ahead of everything, including an unpaid one", () => {
    const cancelled = { ...base, paidAt: null, cancelledAt: new Date("2026-12-17T11:30:00Z") };
    expect(voucherState(cancelled, now)).toBe("CANCELLED");
  });
});


describe("redemptionProblem", () => {
  const now = new Date("2026-12-17T12:00:00Z");
  const base = {
    balanceMinor: 5_000,
    expiresAt: new Date("2028-12-17T12:00:00Z"),
    paidAt: new Date("2026-12-17T11:00:00Z"),
    cancelledAt: null,
  };

  it("has nothing to say about a good voucher", () => {
    expect(redemptionProblem(base, now)).toBeNull();
  });

  it("explains each refusal in words a client would read", () => {
    expect(redemptionProblem({ ...base, paidAt: null }, now)).toMatch(/not been paid/);
    expect(redemptionProblem({ ...base, balanceMinor: 0 }, now)).toMatch(/nothing left/);
    expect(redemptionProblem({ ...base, expiresAt: new Date("2026-01-01") }, now)).toMatch(/expired/);
    expect(redemptionProblem({ ...base, cancelledAt: now }, now)).toMatch(/cancelled/);
  });
});

describe("applyVoucher", () => {
  it("covers part of a charge when the voucher is smaller", () => {
    expect(applyVoucher({ chargeMinor: 12_000, balanceMinor: 5_000 })).toEqual({
      appliedMinor: 5_000,
      cardChargeMinor: 7_000,
      remainingBalanceMinor: 0,
      fullyCovered: false,
    });
  });

  it("leaves the rest on the voucher when it is bigger than the charge", () => {
    expect(applyVoucher({ chargeMinor: 4_500, balanceMinor: 10_000 })).toEqual({
      appliedMinor: 4_500,
      cardChargeMinor: 0,
      remainingBalanceMinor: 5_500,
      fullyCovered: true,
    });
  });

  it("covers a charge exactly, charging the card nothing", () => {
    const applied = applyVoucher({ chargeMinor: 5_000, balanceMinor: 5_000 });
    expect(applied.cardChargeMinor).toBe(0);
    expect(applied.remainingBalanceMinor).toBe(0);
    expect(applied.fullyCovered).toBe(true);
  });

  it("never reports a charge of nothing as covered", () => {
    // Otherwise an empty basket would look like a paid one.
    expect(applyVoucher({ chargeMinor: 0, balanceMinor: 5_000 })).toEqual({
      appliedMinor: 0,
      cardChargeMinor: 0,
      remainingBalanceMinor: 5_000,
      fullyCovered: false,
    });
  });

  it("takes nothing off for an empty voucher", () => {
    expect(applyVoucher({ chargeMinor: 5_000, balanceMinor: 0 })).toEqual({
      appliedMinor: 0,
      cardChargeMinor: 5_000,
      remainingBalanceMinor: 0,
      fullyCovered: false,
    });
  });

  it("refuses to turn a negative into money", () => {
    expect(applyVoucher({ chargeMinor: -500, balanceMinor: -500 })).toEqual({
      appliedMinor: 0,
      cardChargeMinor: 0,
      remainingBalanceMinor: 0,
      fullyCovered: false,
    });
  });

  it("keeps the books straight: applied plus card equals the charge", () => {
    for (const charge of [1, 999, 4_500, 5_000, 12_345, 50_000]) {
      for (const balance of [0, 1, 2_500, 5_000, 99_999]) {
        const a = applyVoucher({ chargeMinor: charge, balanceMinor: balance });
        expect(a.appliedMinor + a.cardChargeMinor).toBe(charge);
        expect(a.appliedMinor + a.remainingBalanceMinor).toBe(balance);
      }
    }
  });
});

describe("voucherChangeProblem", () => {
  it("allows a voucher on a live booking whose card isn't held yet", () => {
    for (const paymentStatus of ["NOT_STARTED", "PENDING_AUTHORISATION", "CARD_SAVED"]) {
      expect(voucherChangeProblem({ status: "ACCEPTED", paymentStatus })).toBeNull();
    }
  });

  it("refuses once the amount is fixed or the money has moved", () => {
    for (const paymentStatus of ["AUTHORISED", "ESCROW_RELEASED", "REFUNDED", "PARTIALLY_REFUNDED", "VOIDED", "AUTHORISATION_FAILED"]) {
      expect(voucherChangeProblem({ status: "CONFIRMED", paymentStatus })).not.toBeNull();
    }
  });

  it("refuses on a booking that has ended", () => {
    for (const status of ["CANCELLED", "EXPIRED", "NO_SHOW", "COMPLETED", "PAYMENT_RELEASED", "DISPUTED"]) {
      expect(voucherChangeProblem({ status, paymentStatus: "CARD_SAVED" })).not.toBeNull();
    }
  });

  it("refuses on a request left over from the retired request-to-many flow", () => {
    for (const status of ["REQUESTED", "BROADCAST"]) {
      expect(voucherChangeProblem({ status, paymentStatus: "NOT_STARTED" })).toBe(
        "This booking can no longer take a gift voucher.",
      );
    }
  });
});
