/**
 * Where a storefront booking came from, decided on the server.
 *
 * The source sets real money: a DIRECT_LINK booking (the vendor's own bio
 * link) pays the direct trust fee and Rule A commission, a MARKETPLACE one
 * (a click-through from GLAMNET's directory) pays the standard trust fee and
 * the discovery commission. It used to be read from `?via=directory` and
 * then posted back by the browser, so anyone could strip the marker, or post
 * DIRECT_LINK, and skip both.
 *
 * Now the server remembers directory visits itself, in a first-party
 * HttpOnly cookie written when the directory link is followed (see
 * src/proxy.ts). A visit to a vendor from the directory within the last
 * {@link DIRECTORY_ATTRIBUTION_DAYS} days makes a booking with that vendor
 * MARKETPLACE whatever the client claims; the client can only ever raise the
 * source to MARKETPLACE, never lower it.
 */
export const DIRECTORY_ATTRIBUTION_COOKIE = "glamnet_via";
export const DIRECTORY_ATTRIBUTION_DAYS = 30;
/** Vendors remembered at once; the oldest visits drop off first. */
const MAX_ENTRIES = 30;

export type StorefrontSource = "MARKETPLACE" | "DIRECT_LINK";

const SLUG = /^[a-z0-9-]{1,60}$/;
const ttlSeconds = DIRECTORY_ATTRIBUTION_DAYS * 24 * 60 * 60;
const toSeconds = (now: Date) => Math.floor(now.getTime() / 1000);

/** The remembered visits, slug → epoch seconds; expired and malformed entries are dropped. */
export function parseDirectoryVisits(value: string | undefined | null, now: Date): Map<string, number> {
  const visits = new Map<string, number>();
  if (!value) return visits;
  const cutoff = toSeconds(now) - ttlSeconds;
  for (const entry of value.split(".")) {
    const [slug, at] = entry.split("~");
    const seconds = Number(at);
    if (!slug || !SLUG.test(slug) || !Number.isInteger(seconds) || seconds < cutoff) continue;
    visits.set(slug, Math.max(seconds, visits.get(slug) ?? 0));
  }
  return visits;
}

/** The cookie value after a directory visit to `slug`. */
export function withDirectoryVisit(value: string | undefined | null, slug: string, now: Date): string {
  const visits = parseDirectoryVisits(value, now);
  const key = slug.toLowerCase();
  if (SLUG.test(key)) {
    visits.delete(key);
    visits.set(key, toSeconds(now));
  }
  return [...visits.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_ENTRIES)
    .map(([entrySlug, at]) => `${entrySlug}~${at}`)
    .join(".");
}

/** How long the cookie lives, in seconds. */
export const DIRECTORY_ATTRIBUTION_MAX_AGE = ttlSeconds;

/**
 * The source a storefront booking is charged as.
 *
 * MARKETPLACE if the request carries the directory marker, the client asks
 * for it, or the visitor reached this vendor from the directory recently;
 * DIRECT_LINK only when none of those hold.
 */
export function resolveStorefrontSource(input: {
  slug: string;
  cookie: string | undefined | null;
  now: Date;
  /** What the client sent, if anything. It can raise the source, not lower it. */
  claimed?: StorefrontSource;
  /** `?via=directory` on this request. */
  viaDirectory?: boolean;
}): StorefrontSource {
  if (input.viaDirectory || input.claimed === "MARKETPLACE") return "MARKETPLACE";
  return parseDirectoryVisits(input.cookie, input.now).has(input.slug.toLowerCase()) ? "MARKETPLACE" : "DIRECT_LINK";
}
