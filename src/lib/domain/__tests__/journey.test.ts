import { describe, expect, it } from "vitest";
import {
  clientStepBlocker,
  customerNotice,
  journeyStage,
  journeySteps,
  stageCopy,
  type HistoryEvent,
} from "../journey";
import { rescheduleBlocker } from "../reschedule";

const at = (minute: number) => new Date(Date.UTC(2026, 0, 5, 10, minute));
const event = (toStatus: string, minute: number, fromStatus: string | null = null, note = ""): HistoryEvent => ({
  fromStatus,
  toStatus,
  note,
  createdAt: at(minute),
});
const shop = (status: string) => ({ status, serviceLocation: "VENDOR_PREMISES" });
const home = (status: string) => ({ status, serviceLocation: "CUSTOMER_ADDRESS" });
const stages = (booking: ReturnType<typeof shop>, events: HistoryEvent[] = []) =>
  journeySteps(booking, events, "CUSTOMER").map((step) => step.stage);

describe("the two flows", () => {
  it("has the client travel to the vendor by default, and never the vendor", () => {
    expect(stages(shop("CONFIRMED"))).toEqual([
      "CONFIRMED", "CLIENT_EN_ROUTE", "CLIENT_ARRIVED", "IN_PROGRESS", "COMPLETED", "PAYMENT_RELEASED",
    ]);
  });

  it("has the vendor travel for home service, and never the client", () => {
    expect(stages(home("CONFIRMED"))).toEqual([
      "CONFIRMED", "ADDRESS_UNLOCKED", "PROVIDER_EN_ROUTE", "ARRIVED", "IN_PROGRESS", "COMPLETED", "PAYMENT_RELEASED",
    ]);
    expect(journeyStage(home("CONFIRMED"), [event("CLIENT_ARRIVED", 1)])).toBe("CONFIRMED");
  });

  it("ends with every step ticked, reviewed or not", () => {
    for (const booking of [shop, home]) {
      const unreviewed = journeySteps(booking("PAYMENT_RELEASED"), [], "CUSTOMER");
      expect(unreviewed.at(-1)?.stage).toBe("PAYMENT_RELEASED");
      const reviewed = journeySteps(booking("REVIEWED"), [event("REVIEWED", 9, "PAYMENT_RELEASED")], "CUSTOMER");
      expect(reviewed.at(-1)?.stage).toBe("REVIEWED");
      for (const steps of [unreviewed, reviewed]) expect(steps.every((step) => step.state === "DONE")).toBe(true);
    }
  });

  it("only tells a home service client that the vendor is travelling", () => {
    expect(customerNotice("PROVIDER_EN_ROUTE", "CUSTOMER_ADDRESS")?.title).toBe("Your vendor is on the way");
    expect(customerNotice("PROVIDER_EN_ROUTE", "VENDOR_PREMISES")).toBeNull();
    expect(customerNotice("IN_PROGRESS", "VENDOR_PREMISES")?.title).toBe("Appointment in progress");
    expect(customerNotice("ADDRESS_UNLOCKED", "CUSTOMER_ADDRESS")).toBeNull();
  });

  it("words each step from the reader's side", () => {
    expect(stageCopy("SHOP", "CLIENT_EN_ROUTE", "PROVIDER")?.headline).toBe("Your client is on the way");
    expect(stageCopy("SHOP", "CLIENT_EN_ROUTE", "CUSTOMER")?.headline).toBe("You're on your way");
    expect(stageCopy("SHOP", "CANCELLED", "CUSTOMER")).toBeNull();
  });
});

describe("a client's own steps", () => {
  const events = [event("CONFIRMED", 0, "ACCEPTED"), event("CLIENT_EN_ROUTE", 5, "CONFIRMED")];

  it("follows them, with times", () => {
    expect(journeyStage(shop("CONFIRMED"), events)).toBe("CLIENT_EN_ROUTE");
    const steps = journeySteps(shop("CONFIRMED"), events, "PROVIDER");
    expect(steps.slice(0, 3).map((step) => step.state)).toEqual(["DONE", "CURRENT", "TODO"]);
    expect(steps[1].at).toEqual(at(5));
  });

  it("starts again when the booking is moved", () => {
    const moved = [...events, event("CONFIRMED", 9, "CONFIRMED", "Moved from A to B.")];
    expect(journeyStage(shop("CONFIRMED"), moved)).toBe("CONFIRMED");
  });

  it("doesn't claim a client said they'd set off when they never did", () => {
    const steps = journeySteps(shop("IN_PROGRESS"), [event("CONFIRMED", 0), event("IN_PROGRESS", 9, "CONFIRMED")], "PROVIDER");
    expect(steps.map((step) => step.stage)).not.toContain("CLIENT_EN_ROUTE");
    expect(steps.find((step) => step.stage === "CLIENT_ARRIVED")?.at).toEqual(at(9));
  });

  const booking = {
    status: "CONFIRMED",
    paymentStatus: "AUTHORISED",
    serviceLocation: "VENDOR_PREMISES",
    appointmentStartAt: at(0),
    reservedUntilAt: at(59),
  };

  it("can only be sent on the day, paid, before work starts, and never for home service", () => {
    expect(clientStepBlocker(booking, at(0))).toBeNull();
    expect(clientStepBlocker(booking, new Date(at(0).getTime() - 5 * 3_600_000))).toContain("4 hours");
    expect(clientStepBlocker(booking, new Date(at(59).getTime() + 1))).not.toBeNull();
    expect(clientStepBlocker({ ...booking, paymentStatus: "AUTHORISATION_FAILED" }, at(0))).not.toBeNull();
    expect(clientStepBlocker({ ...booking, status: "IN_PROGRESS" }, at(0))).not.toBeNull();
    expect(clientStepBlocker({ ...booking, serviceLocation: "CUSTOMER_ADDRESS" }, at(0))).not.toBeNull();
  });

  it("stops the booking being moved once they've set off", () => {
    const movable = { ...booking, providerId: "p", holdAuthorisedAt: null, rescheduleCount: 0 };
    expect(rescheduleBlocker({ ...movable, events: [] })).toBeNull();
    expect(rescheduleBlocker({ ...movable, events })).toContain("already set off");
  });
});
