/**
 * The first half of `npm run build`: apply pending migrations, but only where
 * the build is about to go live.
 *
 * Vercel sets VERCEL_ENV on every build. A preview build is an unmerged branch,
 * so it must never apply that branch's migrations to a shared database — and
 * Preview has no DIRECT_URL, so trying fails the build outright. Builds outside
 * Vercel (no VERCEL_ENV) still migrate, as before.
 */
import { spawnSync } from "node:child_process";

const env = process.env.VERCEL_ENV;
if (env && env !== "production") {
  console.log(`Skipping prisma migrate deploy on a ${env} build.`);
  process.exit(0);
}

/**
 * Migrations that failed in production and were then withdrawn from the
 * folder. Prisma refuses every later deploy while a failed one is on record,
 * so each is marked rolled back first. Safe to repeat, and an error (on a
 * database that never saw the migration) is ignored.
 *
 * 20261216040000_pin_withheld: timed out waiting for the Booking table while
 * the live site held it. Postgres ran the whole file as one transaction, so
 * nothing of it was applied; the flag it fed now reads the status history.
 */
const WITHDRAWN_FAILED_MIGRATIONS = ["20261216040000_pin_withheld"];
for (const name of WITHDRAWN_FAILED_MIGRATIONS) {
  const resolved = spawnSync("prisma", ["migrate", "resolve", "--rolled-back", name], { stdio: "pipe", shell: true });
  if (resolved.status === 0) console.log(`Marked failed migration ${name} as rolled back.`);
}

const result = spawnSync("prisma", ["migrate", "deploy"], { stdio: "inherit", shell: true });
process.exit(result.status ?? 1);
