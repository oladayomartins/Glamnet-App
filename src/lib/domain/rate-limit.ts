/**
 * Fixed-window rate limits, counted in Postgres (see src/lib/server/rate-limit.ts).
 *
 * The app runs on serverless functions, each with its own memory, so a counter
 * kept in a Map would reset with every cold start and never be shared between
 * two instances. A row per (key, window) in the database is shared by all.
 */

export interface RateLimitRule {
  /** Length of a window, in seconds. Windows start on multiples of this since the epoch. */
  windowSeconds: number;
  /** How many hits a key may make in one window. */
  limit: number;
}

/** The contact form. The per-email limit lives in support.ts, on its own rows. */
export const SUPPORT_LIMITS = {
  /** One sender (by IP): a handful an hour is plenty for a person. */
  perVisitorHour: { windowSeconds: 60 * 60, limit: 5 },
  perVisitorDay: { windowSeconds: 24 * 60 * 60, limit: 20 },
  /** Everyone together: a flood from many IPs can't bury the inbox or burn the email quota. */
  everyoneHour: { windowSeconds: 60 * 60, limit: 200 },
} satisfies Record<string, RateLimitRule>;

/**
 * Ad counts. A visitor counts once per ad per window: a carousel looping past
 * the same ad, a page reloaded, or a script calling the endpoint in a loop
 * adds one, not hundreds.
 */
export const AD_COUNT_WINDOWS = {
  impressions: { windowSeconds: 10 * 60, limit: 1 },
  clicks: { windowSeconds: 60 * 60, limit: 1 },
} satisfies Record<"impressions" | "clicks", RateLimitRule>;

/** Counter rows older than this are deleted by the daily cron. Longer than any window. */
export const RATE_LIMIT_RETENTION_SECONDS = 2 * 24 * 60 * 60;

/** The start of the window `now` falls in. */
export function windowStartFor(now: Date, windowSeconds: number): Date {
  const size = windowSeconds * 1_000;
  return new Date(Math.floor(now.getTime() / size) * size);
}

/** Seconds from `now` until the window it falls in ends: for a Retry-After header. */
export function secondsUntilWindowEnds(now: Date, windowSeconds: number): number {
  const end = windowStartFor(now, windowSeconds).getTime() + windowSeconds * 1_000;
  return Math.max(1, Math.ceil((end - now.getTime()) / 1_000));
}

/**
 * The client's IP, as the platform reports it. On Vercel both headers are set
 * by the edge from the connection itself (a client-sent value is overwritten),
 * so the first X-Forwarded-For entry is the visitor. Elsewhere, with nothing
 * set, every request shares one "unknown" bucket — stricter, never looser.
 */
export function clientIpFrom(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded.slice(0, 64);
  const real = headers.get("x-real-ip")?.trim();
  if (real) return real.slice(0, 64);
  return "unknown";
}
