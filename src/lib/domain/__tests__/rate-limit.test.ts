import { describe, expect, it } from "vitest";
import { clientIpFrom, secondsUntilWindowEnds, windowStartFor } from "../rate-limit";

describe("windowStartFor", () => {
  it("rounds down to the start of the window", () => {
    const now = new Date("2026-12-16T10:47:31.250Z");
    expect(windowStartFor(now, 60 * 60).toISOString()).toBe("2026-12-16T10:00:00.000Z");
    expect(windowStartFor(now, 10 * 60).toISOString()).toBe("2026-12-16T10:40:00.000Z");
    expect(windowStartFor(now, 24 * 60 * 60).toISOString()).toBe("2026-12-16T00:00:00.000Z");
  });

  it("puts a time exactly on a boundary in the new window", () => {
    const now = new Date("2026-12-16T11:00:00.000Z");
    expect(windowStartFor(now, 60 * 60).toISOString()).toBe("2026-12-16T11:00:00.000Z");
  });
});

describe("secondsUntilWindowEnds", () => {
  it("counts the seconds left, at least one", () => {
    expect(secondsUntilWindowEnds(new Date("2026-12-16T10:59:00Z"), 3_600)).toBe(60);
    expect(secondsUntilWindowEnds(new Date("2026-12-16T10:59:59.900Z"), 3_600)).toBe(1);
    expect(secondsUntilWindowEnds(new Date("2026-12-16T10:00:00Z"), 3_600)).toBe(3_600);
  });
});

describe("clientIpFrom", () => {
  it("takes the first X-Forwarded-For entry", () => {
    expect(clientIpFrom(new Headers({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" }))).toBe("203.0.113.7");
  });

  it("falls back to X-Real-IP, then to one shared bucket", () => {
    expect(clientIpFrom(new Headers({ "x-real-ip": "198.51.100.2" }))).toBe("198.51.100.2");
    expect(clientIpFrom(new Headers())).toBe("unknown");
    expect(clientIpFrom(new Headers({ "x-forwarded-for": " , " }))).toBe("unknown");
  });
});
