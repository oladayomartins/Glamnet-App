import { createHash } from "node:crypto";
import { prisma } from "./prisma";
import {
  clientIpFrom,
  RATE_LIMIT_RETENTION_SECONDS,
  secondsUntilWindowEnds,
  windowStartFor,
  type RateLimitRule,
} from "@/lib/domain/rate-limit";

export interface RateLimitResult {
  allowed: boolean;
  /** Seconds until this window ends, for a Retry-After header. */
  retryAfterSeconds: number;
}

/**
 * Count one hit against `key` in the current window and say whether it is
 * within the rule's limit. One atomic statement, so two requests racing
 * can't both slip in under the limit.
 */
export async function hitRateLimit(key: string, rule: RateLimitRule, now = new Date()): Promise<RateLimitResult> {
  const windowStart = windowStartFor(now, rule.windowSeconds);
  const [row] = await prisma.$queryRaw<Array<{ count: number }>>`
    INSERT INTO "RateLimitCounter" ("key", "windowStart", "count")
    VALUES (${key}, ${windowStart}, 1)
    ON CONFLICT ("key", "windowStart")
    DO UPDATE SET "count" = "RateLimitCounter"."count" + 1
    RETURNING "count"`;
  return {
    allowed: Number(row?.count ?? 1) <= rule.limit,
    retryAfterSeconds: secondsUntilWindowEnds(now, rule.windowSeconds),
  };
}

/**
 * Check several rules for one request, counting the hit against each, and
 * report the first one exceeded (or allowed). Every rule is counted even after
 * one fails, so a sender hammering the endpoint stays over the limit.
 */
export async function hitRateLimits(
  checks: Array<{ key: string; rule: RateLimitRule }>,
  now = new Date(),
): Promise<RateLimitResult> {
  const results = await Promise.all(checks.map(({ key, rule }) => hitRateLimit(key, rule, now)));
  const refused = results.filter((result) => !result.allowed);
  if (refused.length === 0) return { allowed: true, retryAfterSeconds: 0 };
  return { allowed: false, retryAfterSeconds: Math.max(...refused.map((result) => result.retryAfterSeconds)) };
}

/**
 * A stable, anonymous id for whoever sent this request: a hash of their IP
 * (and, with `withAgent`, their browser's user agent, so people sharing one
 * office or mobile-network IP count separately where that is safe). The raw IP
 * is never stored. Salted with RATE_LIMIT_SALT, or CRON_SECRET when that isn't
 * set, so the stored hashes can't be reversed by hashing every IPv4 address.
 */
export function visitorId(headers: Headers, { withAgent = false } = {}): string {
  const salt = process.env.RATE_LIMIT_SALT?.trim() || process.env.CRON_SECRET?.trim() || "glamnet";
  const agent = withAgent ? (headers.get("user-agent") ?? "").slice(0, 512) : "";
  return createHash("sha256").update(`${salt}|${clientIpFrom(headers)}|${agent}`).digest("base64url").slice(0, 22);
}

/** Delete counters past every window. Run daily from the settlements cron. */
export async function pruneRateLimits(now = new Date()): Promise<number> {
  const before = new Date(now.getTime() - RATE_LIMIT_RETENTION_SECONDS * 1_000);
  const { count } = await prisma.rateLimitCounter.deleteMany({ where: { windowStart: { lt: before } } });
  return count;
}
