/**
 * Where a storefront booking came from, decided on the server.
 *
 * A booking is MARKETPLACE when the customer found the vendor through
 * GLAMNET (the directory, search or home page) and DIRECT_LINK when they came
 * straight from the vendor's own link. That choice sets the commission rule
 * (Rule B on a first discovery booking, Rule A otherwise) and the booking
 * fee, so it must not be something the browser simply declares.
 *
 * Every GLAMNET listing links to a storefront with `?via=directory`. When the
 * proxy sees that marker it records the vendor in an HttpOnly cookie, and
 * checkout reads the cookie rather than the request body. Removing the marker
 * from a later URL, or editing the checkout request, no longer turns a
 * marketplace booking into a direct one.
 *
 * Kept free of server-only imports: the proxy uses it too.
 */

import type { BookingSource } from "@/lib/domain/settlement";

/** The cookie that lists the vendors this browser found through GLAMNET. */
export const DISCOVERY_COOKIE = "glam_found";

/** How long a discovery counts: long enough to come back and book later. */
export const DISCOVERY_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

/** Enough for anyone's browsing; the oldest entries drop off first. */
const MAX_VENDORS = 40;

const SLUG = /^[a-z0-9][a-z0-9-]{0,79}$/;

/** The storefront slugs a cookie value names. Anything malformed is ignored. */
export function discoveredSlugs(value: string | undefined | null): string[] {
  if (!value) return [];
  return value
    .split(".")
    .map((slug) => slug.trim().toLowerCase())
    .filter((slug) => SLUG.test(slug));
}

/**
 * The cookie value with `slug` added, newest last. Returns null for a slug
 * that cannot be one, so the caller leaves the cookie alone.
 */
export function withDiscovered(value: string | undefined | null, slug: string): string | null {
  const clean = slug.trim().toLowerCase();
  if (!SLUG.test(clean)) return null;
  const slugs = discoveredSlugs(value).filter((existing) => existing !== clean);
  slugs.push(clean);
  return slugs.slice(-MAX_VENDORS).join(".");
}

/**
 * The storefront slug a GLAMNET listing sent this request to, or null: only
 * `/pro/<slug>` with `via=directory` counts.
 */
export function discoveryTarget(pathname: string, searchParams: URLSearchParams): string | null {
  if (searchParams.get("via") !== "directory") return null;
  const match = /^\/pro\/([^/]+)\/?$/.exec(pathname);
  if (!match) return null;
  let slug: string;
  try {
    slug = decodeURIComponent(match[1]);
  } catch {
    return null;
  }
  return SLUG.test(slug.toLowerCase()) ? slug.toLowerCase() : null;
}

/** The booking source for a storefront, from the discovery cookie alone. */
export function storefrontSource(
  cookieValue: string | undefined | null,
  slug: string,
): Extract<BookingSource, "MARKETPLACE" | "DIRECT_LINK"> {
  return discoveredSlugs(cookieValue).includes(slug.trim().toLowerCase()) ? "MARKETPLACE" : "DIRECT_LINK";
}
