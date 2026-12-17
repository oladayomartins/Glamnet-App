import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import {
  DIRECTORY_ATTRIBUTION_COOKIE,
  DIRECTORY_ATTRIBUTION_MAX_AGE,
  withDirectoryVisit,
} from "@/lib/domain/attribution";

/**
 * A click-through from the directory to a storefront (`/pro/<slug>?via=
 * directory`) is remembered on the server's side, so the booking it leads to
 * is charged as a marketplace booking even if the marker is later dropped
 * from the URL or the request. See lib/domain/attribution.ts.
 */
function directoryVisit(request: NextRequest): string | null {
  const match = /^\/pro\/([^/]+)\/?$/.exec(request.nextUrl.pathname);
  if (!match || request.nextUrl.searchParams.get("via") !== "directory") return null;
  let slug: string;
  try {
    slug = decodeURIComponent(match[1]);
  } catch {
    return null;
  }
  return withDirectoryVisit(request.cookies.get(DIRECTORY_ATTRIBUTION_COOKIE)?.value, slug, new Date());
}

function rememberDirectoryVisit(response: NextResponse, value: string | null) {
  if (value === null) return response;
  response.cookies.set(DIRECTORY_ATTRIBUTION_COOKIE, value, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: DIRECTORY_ATTRIBUTION_MAX_AGE,
  });
  return response;
}

/**
 * Refreshes the Supabase session cookie on each request.
 *
 * Session refresh only — deliberately not the authorisation layer. Next's own
 * guidance is that proxy should not be used for authorisation, and it would be
 * the wrong place regardless: a redirect here is cosmetic, and anything that
 * matters must be re-checked where the data is read. Every protected page
 * calls requireRole() and every mutating route calls requireApiRole(), so
 * removing this file would cost users a re-login, not a security boundary.
 */
export async function proxy(request: NextRequest) {
  // Written into the request too, so the page rendering this very request
  // already sees the visit.
  const visit = directoryVisit(request);
  if (visit !== null) request.cookies.set(DIRECTORY_ATTRIBUTION_COOKIE, visit);

  let response = NextResponse.next({ request });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  // Auth not configured yet: pass through rather than 500 the whole site.
  if (!url || !key) return rememberDirectoryVisit(response, visit);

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

  return rememberDirectoryVisit(response, visit);
}

export const config = {
  // Skip static assets and image optimisation: refreshing a session for a
  // font or an icon is wasted work on every page load. Stripe's webhooks
  // carry no session either, and nor do ad view and click counts or
  // calendar apps fetching a feed.
  matcher: [
    "/((?!_next/static|_next/image|api/webhooks|api/unsubscribe|api/ads/|api/calendar/|sw.js|offline.html|favicon.ico|icon.svg|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
