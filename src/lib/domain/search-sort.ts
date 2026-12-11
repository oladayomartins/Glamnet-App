import { byDistance, kmToMiles } from "./postcode";

/**
 * How a customer can order search results.
 *
 * "Best match" is the default: how well the vendor's service answers what was
 * typed, then soonest — the order offers already arrive in. With no query
 * every match is equal, so it is simply soonest. "Nearest" needs a postcode to
 * measure from; without one it falls back to soonest. Every other order also
 * breaks ties on the soonest start, so it is stable and still useful.
 */
export type SearchSort = "relevance" | "distance" | "soonest" | "price" | "rating";

export const DEFAULT_SORT: SearchSort = "relevance";

export const SORT_OPTIONS: readonly { value: SearchSort; label: string; needsPlace?: boolean }[] = [
  { value: "relevance", label: "Best match" },
  { value: "distance", label: "Nearest", needsPlace: true },
  { value: "soonest", label: "Soonest" },
  { value: "price", label: "Lowest price" },
  { value: "rating", label: "Top rated" },
];

export function parseSort(value: string | undefined): SearchSort {
  return SORT_OPTIONS.some((option) => option.value === value) ? (value as SearchSort) : DEFAULT_SORT;
}

/** The distance filter, in miles. The largest is the furthest a search reaches. */
export const RADIUS_OPTIONS: readonly { value: string; label: string }[] = [
  { value: "", label: "Any distance" },
  { value: "1", label: "Within 1 mile" },
  { value: "3", label: "Within 3 miles" },
  { value: "5", label: "Within 5 miles" },
];

export function parseRadius(value: string | undefined): number | undefined {
  return RADIUS_OPTIONS.some((option) => option.value && option.value === value) ? Number(value) : undefined;
}

interface Sortable {
  startAt: Date | string;
  totalMinor: number;
  rating: number;
  reviewCount: number;
  relevance?: number;
  distanceKm?: number | null;
}

const time = (value: Date | string) => new Date(value).getTime();

/** Offers arrive soonest first; every sort here is stable on top of that. */
export function sortOffers<T extends Sortable>(offers: T[], sort: SearchSort): T[] {
  if (sort === "soonest") return offers;
  const byStart = (a: T, b: T) => time(a.startAt) - time(b.startAt);
  return [...offers].sort((a, b) => {
    switch (sort) {
      case "relevance":
        return (b.relevance ?? 0) - (a.relevance ?? 0) || byStart(a, b);
      case "distance":
        return byDistance(a.distanceKm ?? null, b.distanceKm ?? null) || byStart(a, b);
      case "price":
        return a.totalMinor - b.totalMinor || byStart(a, b);
      case "rating": {
        // A vendor with no reviews has a default rating, not an earned one, so
        // they sort after everyone who has actually been rated.
        const rated = Number(b.reviewCount > 0) - Number(a.reviewCount > 0);
        return rated || b.rating - a.rating || b.reviewCount - a.reviewCount || byStart(a, b);
      }
    }
  });
}

/**
 * "0.6 mi away", "3 mi away". Rounded, and never finer than a tenth of a mile:
 * it says how far, not where — the vendor's exact address stays private until
 * a booking is confirmed.
 */
export function formatDistanceAway(km: number): string {
  const miles = kmToMiles(km);
  if (miles < 0.25) return "Under ¼ mi away";
  if (miles < 1) return `${miles.toFixed(1)} mi away`;
  if (miles < 10) return `${Math.round(miles * 2) / 2} mi away`;
  return `${Math.round(miles)} mi away`;
}
