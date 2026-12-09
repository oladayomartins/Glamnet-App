import { describe, expect, it } from "vitest";
import { directionLinks } from "@/components/directions";

describe("directionLinks", () => {
  it("hands the address to each map app, encoded", () => {
    const links = directionLinks("12 High St, Sheffield S10 2AB");
    const q = "12%20High%20St%2C%20Sheffield%20S10%202AB";
    expect(links.google).toBe(`https://www.google.com/maps/dir/?api=1&destination=${q}`);
    expect(links.apple).toBe(`https://maps.apple.com/?daddr=${q}`);
    expect(links.waze).toBe(`https://waze.com/ul?q=${q}&navigate=yes`);
    expect(links.geo).toBe(`geo:0,0?q=${q}`);
  });
});
