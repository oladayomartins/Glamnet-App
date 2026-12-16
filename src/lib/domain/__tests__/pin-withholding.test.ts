import { describe, expect, it } from "vitest";
import { pinWithholdingLevel, pinWithholdingSince } from "../pin-withholding";

describe("PIN withholding flag", () => {
  it("leaves a single incident alone: often just a forgotten PIN", () => {
    expect(pinWithholdingLevel({ autoReleased: 0, rejectedDisputes: 0 })).toBe("NONE");
    expect(pinWithholdingLevel({ autoReleased: 1, rejectedDisputes: 0 })).toBe("NONE");
  });

  it("watches at two and flags a repeat withholder at three, either kind counting", () => {
    expect(pinWithholdingLevel({ autoReleased: 1, rejectedDisputes: 1 })).toBe("WATCH");
    expect(pinWithholdingLevel({ autoReleased: 2, rejectedDisputes: 1 })).toBe("REPEAT");
    expect(pinWithholdingLevel({ autoReleased: 0, rejectedDisputes: 4 })).toBe("REPEAT");
  });

  it("counts the last year only", () => {
    expect(pinWithholdingSince(new Date("2026-12-16T00:00:00Z"))).toEqual(new Date("2025-12-16T00:00:00Z"));
  });
});
