/**
 * Whether `prisma/seed.ts` may run against the database it is pointed at.
 *
 * The seed opens by deleting every provider, customer, booking and service.
 * That is exactly what a development reset should do, and exactly what must
 * never happen to production — and nothing about `npm run seed` makes the
 * difference visible, because DATABASE_URL points wherever the current .env
 * says. One command in the wrong terminal is all it takes.
 *
 * So the rule is: a local database runs without ceremony, anything else has
 * to be asked for in writing, and the live site cannot be seeded at all.
 */

export const SEED_OVERRIDE_VAR = "GLAMNET_SEED_I_MEAN_IT";
const SEED_OVERRIDE_VALUE = "yes";

/** Hosts treated as a developer's own machine. */
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "0.0.0.0"]);

export type SeedVerdict =
  | { allowed: true; warning: string | null }
  | { allowed: false; reason: string };

export interface SeedEnv {
  databaseUrl?: string;
  override?: string;
  vercelEnv?: string;
}

/**
 * The host a Postgres connection string points at, or null if it cannot be
 * read. A connection over a Unix socket has no host, which only happens on
 * the machine running the server, so that counts as local.
 */
export function seedTargetHost(databaseUrl: string): string | null {
  try {
    const { hostname } = new URL(databaseUrl);
    return hostname === "" ? "localhost" : hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function seedVerdict(env: SeedEnv): SeedVerdict {
  const url = env.databaseUrl?.trim();
  if (!url) {
    return { allowed: false, reason: "DATABASE_URL is not set, so there is nothing to seed." };
  }

  // The live site is never seedable, whatever else is set. An override exists
  // for a remote database a developer owns, not for the one with real
  // customers and real bookings in it.
  if (env.vercelEnv === "production") {
    return {
      allowed: false,
      reason:
        "Refusing to seed: VERCEL_ENV is \"production\". The seed deletes every " +
        "provider, customer and booking, and there is no override for the live site.",
    };
  }

  const host = seedTargetHost(url);
  if (host === null) {
    return { allowed: false, reason: "DATABASE_URL could not be parsed, so the target is unknown." };
  }

  if (LOCAL_HOSTS.has(host)) return { allowed: true, warning: null };

  if (env.override === SEED_OVERRIDE_VALUE) {
    return {
      allowed: true,
      warning:
        `Seeding the NON-LOCAL database at "${host}". Every provider, customer, ` +
        `booking and service there is about to be deleted.`,
    };
  }

  return {
    allowed: false,
    reason:
      `Refusing to seed: DATABASE_URL points at "${host}", which is not a local ` +
      `database. The seed deletes every provider, customer, booking and service ` +
      `first. If that is genuinely what you want, re-run with ` +
      `${SEED_OVERRIDE_VAR}=${SEED_OVERRIDE_VALUE}.`,
  };
}
