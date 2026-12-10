/**
 * How a customer can order search results.
 *
 * "Soonest" is the default and the order the offers already come in; the
 * others are the orders people expect on any marketplace. Ties fall back to
 * the soonest start, so the order is stable and still useful.
 */
export type SearchSort = "soonest" | "price" | "rating";

export const SORT_OPTIONS: readonly { value: SearchSort; label: string }[] = [
  { value: "soonest", label: "Soonest" },
  { value: "price", label: "Lowest price" },
  { value: "rating", label: "Top rated" },
];

export function parseSort(value: string | undefined): SearchSort {
  return value === "price" || value === "rating" ? value : "soonest";
}

interface Sortable {
  startAt: Date | string;
  totalMinor: number;
  rating: number;
  reviewCount: number;
}

const time = (value: Date | string) => new Date(value).getTime();

export function sortOffers<T extends Sortable>(offers: T[], sort: SearchSort): T[] {
  if (sort === "soonest") return offers;
  const byStart = (a: T, b: T) => time(a.startAt) - time(b.startAt);
  return [...offers].sort((a, b) => {
    if (sort === "price") return a.totalMinor - b.totalMinor || byStart(a, b);
    // A vendor with no reviews has a default rating, not an earned one, so
    // they sort after everyone who has actually been rated.
    const rated = Number(b.reviewCount > 0) - Number(a.reviewCount > 0);
    return rated || b.rating - a.rating || b.reviewCount - a.reviewCount || byStart(a, b);
  });
}
