import { describe, expect, it } from "vitest";
import { ADDRESS_UNLOCK_LEAD_MINUTES, addressUnlockOpensAt, canUnlockAddressAt } from "../address-unlock";

const start = new Date("2026-12-20T14:00:00Z");

describe("address unlock timing", () => {
  it("opens the lead time before the appointment", () => {
    expect(ADDRESS_UNLOCK_LEAD_MINUTES).toBe(180);
    expect(addressUnlockOpensAt(start).toISOString()).toBe("2026-12-20T11:00:00.000Z");
  });

  it("refuses earlier and allows from the opening moment on", () => {
    expect(canUnlockAddressAt(start, new Date("2026-12-17T14:00:00Z"))).toBe(false);
    expect(canUnlockAddressAt(start, new Date("2026-12-20T10:59:59Z"))).toBe(false);
    expect(canUnlockAddressAt(start, new Date("2026-12-20T11:00:00Z"))).toBe(true);
    expect(canUnlockAddressAt(start, new Date("2026-12-20T13:30:00Z"))).toBe(true);
  });

  it("lets a short-notice job inside the window unlock straight away", () => {
    const soon = new Date("2026-12-20T12:00:00Z");
    expect(canUnlockAddressAt(soon, new Date("2026-12-20T10:30:00Z"))).toBe(true);
  });
});
