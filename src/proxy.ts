import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import {
  arrivedFromAnotherSite,
  DISCOVERY_COOKIE,
  DISCOVERY_MAX_AGE_SECONDS,
  DISCOVERY_TOKEN_PARAM,
  discoveryLinkSecret,
  discoveryTarget,
  verifyDiscoveryToken,
  withDiscovered,
} from "@/lib/server/booking-attribution";

/**
 * Refreshes the Supabase session cookie on each request, and remembers
 * vendors the visitor found through a GLAMNET listing.
 *
 * Session refresh only — deliberately not the authorisation layer. Next's own
 * guidance is that proxy should not be used for authorisation, and it would be
 * the wrong place regardless: a redirect here is cosmetic, and anything that
 * matters must be re-checked where the data is read. Every protected page
 * calls requireRole() and every mutating route calls requireApiRole(), so
 * removing this file would cost users a re-login, not a security boundary.
 */
export async function proxy(request: NextRequest) {
  const response = await refreshSession(request);
  return await rememberDiscovery(request, response);
}

/**
 * A storefront opened from a GLAMNET listing (`?via=directory`) is recorded
 * in an HttpOnly cookie, which checkout reads to decide the booking source.
 * The same link followed from another website records nothing and is sent
 * to the address without the marker, so the page, a refresh and the
 * sign-in return all agree with checkout. A link from a GLAMNET email
 * carries a signed token and counts from anywhere; it too is sent on
 * without the marker and the token, so neither stays in the address bar to
 * be copied and shared. See booking-attribution.ts.
 */
async function rememberDiscovery(request: NextRequest, response: NextResponse): Promise<NextResponse> {
  const { pathname, searchParams, host } = request.nextUrl;
  const slug = discoveryTarget(pathname, searchParams);
  if (!slug) return response;
  const token = searchParams.get(DISCOVERY_TOKEN_PARAM);
  const counts =
    (token !== null && (await verifyDiscoveryToken(token, slug, discoveryLinkSecret()))) ||
    !arrivedFromAnotherSite(request.headers, host);

  let result = response;
  if (token !== null || !counts) {
    const clean = request.nextUrl.clone();
    clean.searchParams.delete("via");
    clean.searchParams.delete(DISCOVERY_TOKEN_PARAM);
    result = NextResponse.redirect(clean, 307);
    // Keep any session cookie the refresh just rewrote.
    for (const cookie of response.cookies.getAll()) result.cookies.set(cookie);
  }
  if (!counts) return result;

  const value = withDiscovered(request.cookies.get(DISCOVERY_COOKIE)?.value, slug);
  if (!value) return result;
  result.cookies.set(DISCOVERY_COOKIE, value, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: DISCOVERY_MAX_AGE_SECONDS,
  });
  return result;
}

async function refreshSession(request: NextRequest): Promise<NextResponse> {
  let response = NextResponse.next({ request });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  // Auth not configured yet: pass through rather than 500 the whole site.
  if (!url || !key) return response;

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  // Touching the session is what performs the refresh and rewrites the
  // cookie. getClaims() refreshes an expired token and verifies the JWT's
  // signature locally against the project's published keys, where getUser()
  // made a round trip to Supabase on every request — on top of the one the
  // page itself makes. Pages still call getUser() for the authoritative check.
  await supabase.auth.getClaims();

  return response;
}

export const config = {
  matcher: [
    {
      // Skip static assets and image optimisation: refreshing a session for a
      // font or an icon is wasted work on every page load. Stripe's webhooks
      // carry no session either, and nor do ad view and click counts or
      // calendar apps fetching a feed.
      source:
        "/((?!_next/static|_next/image|api/webhooks|api/unsubscribe|api/ads/|api/calendar/|sw.js|offline.html|favicon.ico|icon.svg|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
      // Skip the router's prefetches too. Every directory card is a <Link>
      // to /pro/<slug>?via=directory, so a prefetch passing through here
      // recorded every vendor the customer merely scrolled past as found
      // through GLAMNET. Next strips this header before the proxy runs, so
      // the matcher is the only place to tell a prefetch apart.
      //
      // Safe because the storefront is dynamic (it reads cookies) and nothing
      // raises staleTimes or uses prefetch={true}: a click still makes its
      // own request, which comes through here and records the discovery.
      // Revisit this if either changes. Skipping a prefetch's session refresh
      // costs nothing; the click that follows refreshes it.
      missing: [{ type: "header", key: "next-router-prefetch" }],
    },
  ],
};
