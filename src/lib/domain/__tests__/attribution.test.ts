import { describe, expect, it } from "vitest";
import {
  DIRECTORY_ATTRIBUTION_DAYS,
  parseDirectoryVisits,
  resolveStorefrontSource,
  withDirectoryVisit,
} from "../attribution";

const now = new Date("2026-12-16T12:00:00Z");
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);

describe("storefront source attribution", () => {
  it("is DIRECT_LINK with no directory trail, whatever else", () => {
    expect(resolveStorefrontSource({ slug: "amara-braids", cookie: undefined, now })).toBe("DIRECT_LINK");
    expect(resolveStorefrontSource({ slug: "amara-braids", cookie: undefined, now, claimed: "DIRECT_LINK" })).toBe("DIRECT_LINK");
  });

  it("can't be lowered by the client after a directory visit", () => {
    const cookie = withDirectoryVisit(undefined, "amara-braids", daysAgo(3));
    expect(resolveStorefrontSource({ slug: "amara-braids", cookie, now, claimed: "DIRECT_LINK" })).toBe("MARKETPLACE");
    // Case and other vendors are told apart.
    expect(resolveStorefrontSource({ slug: "Amara-Braids", cookie, now })).toBe("MARKETPLACE");
    expect(resolveStorefrontSource({ slug: "priya-bridal", cookie, now })).toBe("DIRECT_LINK");
  });

  it("follows the marker on the request and a client asking for MARKETPLACE", () => {
    expect(resolveStorefrontSource({ slug: "a", cookie: "", now, viaDirectory: true })).toBe("MARKETPLACE");
    expect(resolveStorefrontSource({ slug: "a", cookie: "", now, claimed: "MARKETPLACE" })).toBe("MARKETPLACE");
  });

  it("forgets a visit after the attribution window", () => {
    const old = withDirectoryVisit(undefined, "amara-braids", daysAgo(DIRECTORY_ATTRIBUTION_DAYS + 1));
    expect(resolveStorefrontSource({ slug: "amara-braids", cookie: old, now })).toBe("DIRECT_LINK");
  });

  it("keeps the newest visits and ignores junk", () => {
    let cookie = "";
    for (let i = 0; i < 40; i += 1) cookie = withDirectoryVisit(cookie, `vendor-${i}`, new Date(now.getTime() + i * 1000));
    const later = new Date(now.getTime() + 60_000);
    const visits = parseDirectoryVisits(cookie, later);
    expect(visits.size).toBe(30);
    expect(visits.has("vendor-39")).toBe(true);
    expect(visits.has("vendor-0")).toBe(false);
    expect(parseDirectoryVisits("bad slug~1.<x>~2.ok~nope", now).size).toBe(0);
  });
});
