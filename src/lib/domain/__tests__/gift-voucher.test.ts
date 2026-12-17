import { describe, expect, it } from "vitest";
import {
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
