import { describe, expect, it } from "vitest";
import { formatDistanceAway, parseRadius, parseSort, sortOffers } from "../search-sort";

const offer = (
  id: string,
  startAt: string,
  totalMinor: number,
  rating: number,
  reviewCount: number,
  relevance: number,
  distanceKm: number | null,
) => ({ id, startAt: new Date(startAt), totalMinor, rating, reviewCount, relevance, distanceKm });

const offers = [
  offer("a", "2026-12-10T10:00:00Z", 9000, 4.2, 10, 10, 6),
  offer("b", "2026-12-10T12:00:00Z", 5000, 5, 0, 20, null),
  offer("c", "2026-12-11T09:00:00Z", 5000, 4.8, 3, 20, 1.5),
];

const ids = (list: { id: string }[]) => list.map((o) => o.id);

describe("search sort", () => {
  it("defaults to best match for missing or unknown values", () => {
    expect(parseSort(undefined)).toBe("relevance");
    expect(parseSort("nonsense")).toBe("relevance");
    expect(parseSort("distance")).toBe("distance");
  });

  it("keeps the incoming order for soonest", () => {
    expect(ids(sortOffers(offers, "soonest"))).toEqual(["a", "b", "c"]);
  });

  it("orders by relevance, soonest first on a tie", () => {
    expect(ids(sortOffers(offers, "relevance"))).toEqual(["b", "c", "a"]);
  });

  it("orders by distance, unknown distances last", () => {
    expect(ids(sortOffers(offers, "distance"))).toEqual(["c", "a", "b"]);
  });

  it("orders by price, soonest first on a tie", () => {
    expect(ids(sortOffers(offers, "price"))).toEqual(["b", "c", "a"]);
  });

  it("puts rated vendors before unrated ones when sorting by rating", () => {
    expect(ids(sortOffers(offers, "rating"))).toEqual(["c", "a", "b"]);
  });
});

describe("radius", () => {
  it("accepts only the offered radii", () => {
    expect(parseRadius("3")).toBe(3);
    expect(parseRadius("")).toBeUndefined();
    expect(parseRadius("250")).toBeUndefined();
  });
});

describe("formatDistanceAway", () => {
  it("rounds so it never pinpoints a vendor", () => {
    expect(formatDistanceAway(0.2)).toBe("Under ¼ mi away");
    expect(formatDistanceAway(1)).toBe("0.6 mi away");
    expect(formatDistanceAway(4.9)).toBe("3 mi away");
    expect(formatDistanceAway(5.7)).toBe("3.5 mi away");
    expect(formatDistanceAway(30)).toBe("19 mi away");
  });
});
