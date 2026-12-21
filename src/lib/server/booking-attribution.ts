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
 * Only a click inside GLAMNET counts. A `?via=directory` link followed from
 * another website (a vendor who pasted a directory URL into their Instagram
 * bio, say) is that vendor's own traffic: the proxy records nothing and
 * redirects to the same address without the marker.
 *
 * GLAMNET's own emails arrive from another website too (a mail app), so a
 * storefront link in an email carries a signed token as well: see
 * signedStorefrontUrl(). The proxy accepts a valid token from anywhere. Only
 * GLAMNET holds DISCOVERY_LINK_SECRET, so a vendor cannot make one.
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

/** Just the request headers this module reads. */
export interface HeaderSource {
  get(name: string): string | null;
}

/**
 * Whether this request was a link followed from another website.
 *
 * Browsers say so in `Sec-Fetch-Site`: "cross-site" is another site, while
 * "same-origin" and "same-site" are GLAMNET's own pages and "none" is an
 * address typed, bookmarked or opened from an app. Older browsers that send
 * no such header are judged by the Referer instead; with neither, the click
 * is given the benefit of the doubt and counts.
 */
export function arrivedFromAnotherSite(headers: HeaderSource, host: string): boolean {
  const site = headers.get("sec-fetch-site");
  if (site) return site === "cross-site";
  const referer = headers.get("referer");
  if (!referer) return false;
  let refererHost: string;
  try {
    refererHost = new URL(referer).host;
  } catch {
    return false;
  }
  const bare = (value: string) => value.toLowerCase().replace(/^www\./, "");
  return bare(refererHost) !== bare(host);
}

/** The query parameter carrying a signed discovery token. */
export const DISCOVERY_TOKEN_PARAM = "dt";

/** How long a signed email link counts: emails get opened weeks later. */
export const DISCOVERY_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 60;

/** Below this the secret is treated as unset: a short one can be guessed. */
const MIN_SECRET_LENGTH = 32;

/** The signing secret, or null when it is missing or too short to trust. */
export function discoveryLinkSecret(): string | null {
  const secret = process.env.DISCOVERY_LINK_SECRET?.trim();
  return secret && secret.length >= MIN_SECRET_LENGTH ? secret : null;
}

async function signature(secret: string, slug: string, expires: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, encoder.encode(`glam_found:v1:${slug}:${expires}`)),
  );
  let binary = "";
  for (const byte of mac) binary += String.fromCharCode(byte);
  // 128 bits of the MAC is plenty for a link, and keeps it short.
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "").slice(0, 22);
}

/** A token saying GLAMNET sent this link to `slug`, valid until `expiresAt`. */
export async function signDiscoveryToken(slug: string, expiresAt: Date, secret: string): Promise<string> {
  const expires = Math.floor(expiresAt.getTime() / 1000).toString(36);
  return `${expires}.${await signature(secret, slug.trim().toLowerCase(), expires)}`;
}

/** Whether `token` is GLAMNET's, for this storefront, and not yet expired. */
export async function verifyDiscoveryToken(
  token: string,
  slug: string,
  secret: string | null,
  now = new Date(),
): Promise<boolean> {
  if (!secret) return false;
  const match = /^([0-9a-z]{1,10})\.([A-Za-z0-9_-]{22})$/.exec(token);
  if (!match) return false;
  const [, expires, given] = match;
  if (parseInt(expires, 36) * 1000 <= now.getTime()) return false;
  const expected = await signature(secret, slug.trim().toLowerCase(), expires);
  let difference = 0;
  for (let i = 0; i < expected.length; i++) difference |= expected.charCodeAt(i) ^ given.charCodeAt(i);
  return difference === 0;
}

/**
 * The address to put in a GLAMNET email that sends a customer to a
 * storefront, so the visit counts as found through GLAMNET however their
 * mail app opens it. Use it only for GLAMNET's own recommendations, never
 * for a link the vendor shares.
 *
 * Without DISCOVERY_LINK_SECRET it falls back to the plain storefront
 * address: the link still works, it just books as a direct link.
 */
export async function signedStorefrontUrl(
  origin: string,
  slug: string,
  now = new Date(),
  secret = discoveryLinkSecret(),
): Promise<string> {
  const clean = slug.trim().toLowerCase();
  const url = new URL(`/pro/${encodeURIComponent(clean)}`, origin);
  if (!secret || !SLUG.test(clean)) return url.toString();
  const expiresAt = new Date(now.getTime() + DISCOVERY_TOKEN_TTL_SECONDS * 1000);
  url.searchParams.set("via", "directory");
  url.searchParams.set(DISCOVERY_TOKEN_PARAM, await signDiscoveryToken(clean, expiresAt, secret));
  return url.toString();
}

/** The booking source for a storefront, from the discovery cookie alone. */
export function storefrontSource(
  cookieValue: string | undefined | null,
  slug: string,
): Extract<BookingSource, "MARKETPLACE" | "DIRECT_LINK"> {
  return discoveredSlugs(cookieValue).includes(slug.trim().toLowerCase()) ? "MARKETPLACE" : "DIRECT_LINK";
}
