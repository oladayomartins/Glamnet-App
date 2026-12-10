import { describe, expect, it } from "vitest";
import { parseSort, sortOffers } from "../search-sort";

const offer = (id: string, startAt: string, totalMinor: number, rating: number, reviewCount: number) => ({
  id,
  startAt: new Date(startAt),
  totalMinor,
  rating,
  reviewCount,
});

const offers = [
  offer("a", "2026-12-10T10:00:00Z", 9000, 4.2, 10),
  offer("b", "2026-12-10T12:00:00Z", 5000, 5, 0),
  offer("c", "2026-12-11T09:00:00Z", 5000, 4.8, 3),
];

describe("search sort", () => {
  it("falls back to soonest for unknown values", () => {
    expect(parseSort(undefined)).toBe("soonest");
    expect(parseSort("nonsense")).toBe("soonest");
    expect(parseSort("price")).toBe("price");
  });

  it("keeps the incoming order for soonest", () => {
    expect(sortOffers(offers, "soonest").map((o) => o.id)).toEqual(["a", "b", "c"]);
  });

  it("orders by price, soonest first on a tie", () => {
    expect(sortOffers(offers, "price").map((o) => o.id)).toEqual(["b", "c", "a"]);
  });

  it("puts rated vendors before unrated ones when sorting by rating", () => {
    expect(sortOffers(offers, "rating").map((o) => o.id)).toEqual(["c", "a", "b"]);
  });
});
