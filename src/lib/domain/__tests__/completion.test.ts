import { describe, expect, it } from "vitest";
import {
  autoReleaseAt,
  canDispute,
  canDisputeService,
  disputeWindowClosesAt,
  effectiveSettlementStatus,
  formatPin,
  isWellFormedPin,
  pinMatches,
  serviceDisputeClosesAt,
} from "../completion";

describe("completion PIN", () => {
  it("is always four digits", () => {
    expect(formatPin(7)).toBe("0007");
    expect(formatPin(9_999)).toBe("9999");
    expect(formatPin(12_345)).toBe("2345");
    expect(isWellFormedPin(formatPin(0))).toBe(true);
  });

  it("matches only the exact code", () => {
    expect(pinMatches("0421", "0421")).toBe(true);
    expect(pinMatches("0421", "0412")).toBe(false);
    expect(pinMatches("0421", "421")).toBe(false);
    expect(pinMatches("", "")).toBe(false);
  });
});

describe("24-hour fee dispute lockout", () => {
  const releasedAt = new Date("2026-09-01T12:00:00Z");
  const booking = {
    escrowReleasedAt: releasedAt,
    disputeWindowClosesAt: disputeWindowClosesAt(releasedAt),
    settlementStatus: "OPEN",
  };

  it("closes exactly 24 hours after the fee is taken", () => {
    expect(booking.disputeWindowClosesAt.toISOString()).toBe(
      "2026-09-02T12:00:00.000Z",
    );
  });

  it("allows a dispute inside the window and not a second after", () => {
    expect(canDispute(booking, new Date("2026-09-02T11:59:59Z"))).toBe(true);
    expect(canDispute(booking, new Date("2026-09-02T12:00:00Z"))).toBe(false);
  });

  it("is closed_uncontestable once the window passes, even before the sweep", () => {
    expect(
      effectiveSettlementStatus(booking, new Date("2026-09-03T00:00:00Z")),
    ).toBe("CLOSED_UNCONTESTABLE");
    expect(effectiveSettlementStatus(booking, releasedAt)).toBe("OPEN");
  });

  it("never offers a dispute before release or after one was filed", () => {
    expect(
      canDispute(
        { escrowReleasedAt: null, disputeWindowClosesAt: null, settlementStatus: "OPEN" },
        releasedAt,
      ),
    ).toBe(false);
    expect(canDispute({ ...booking, settlementStatus: "DISPUTED" }, releasedAt)).toBe(
      false,
    );
  });
});

describe("automatic release (policy §4.3)", () => {
  it("is 24 hours after the scheduled end, not the start", () => {
    const start = new Date("2026-11-29T10:00:00Z");
    expect(autoReleaseAt({ appointmentStartAt: start, serviceDurationMinutes: 90 })).toEqual(
      new Date("2026-11-30T11:30:00Z"),
    );
  });

  it("is unchanged when the job was finished on time", () => {
    const start = new Date("2026-11-29T10:00:00Z");
    expect(
      autoReleaseAt({
        appointmentStartAt: start,
        serviceDurationMinutes: 90,
        completionPinIssuedAt: new Date("2026-11-29T11:40:00Z"),
      }),
    ).toEqual(new Date("2026-11-30T11:30:00Z"));
  });

  it("never comes before the customer's 2 hours to report a late-finished job", () => {
    // Marked complete 30 hours after the start: the release waits for the
    // report window that opened then, instead of firing on the next run.
    const start = new Date("2026-11-29T10:00:00Z");
    expect(
      autoReleaseAt({
        appointmentStartAt: start,
        serviceDurationMinutes: 90,
        completionPinIssuedAt: new Date("2026-11-30T16:00:00Z"),
      }),
    ).toEqual(new Date("2026-11-30T18:00:00Z"));
  });
});

describe("2-hour service dispute window (Mirror Check)", () => {
  // 10:00 start, 90 minutes: scheduled end 11:30.
  const job = {
    status: "COMPLETED",
    settlementStatus: "OPEN",
    appointmentStartAt: new Date("2026-12-01T10:00:00Z"),
    serviceDurationMinutes: 90,
    completionPinIssuedAt: new Date("2026-12-01T11:25:00Z"),
  };

  it("closes 2 hours after the scheduled end", () => {
    expect(serviceDisputeClosesAt(job)).toEqual(new Date("2026-12-01T13:30:00Z"));
    expect(canDisputeService(job, new Date("2026-12-01T13:29:59Z"))).toBe(true);
    expect(canDisputeService(job, new Date("2026-12-01T13:30:00Z"))).toBe(false);
  });

  it("runs from the PIN when the vendor finished late", () => {
    const late = { ...job, completionPinIssuedAt: new Date("2026-12-01T14:00:00Z") };
    expect(serviceDisputeClosesAt(late)).toEqual(new Date("2026-12-01T16:00:00Z"));
  });

  it("is gone once the PIN is given, or a dispute is already open", () => {
    const now = new Date("2026-12-01T12:00:00Z");
    expect(canDisputeService({ ...job, status: "PAYMENT_RELEASED", settlementStatus: "CLOSED_UNCONTESTABLE" }, now)).toBe(false);
    expect(canDisputeService({ ...job, status: "DISPUTED", settlementStatus: "DISPUTED" }, now)).toBe(false);
  });

  it("is never offered before the vendor has finished", () => {
    expect(canDisputeService({ ...job, status: "IN_PROGRESS" }, new Date("2026-12-01T11:00:00Z"))).toBe(false);
  });
});
