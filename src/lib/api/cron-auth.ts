/**
 * Whether a request comes from Vercel Cron, which sends
 * `Authorization: Bearer $CRON_SECRET`. Without CRON_SECRET set every request
 * is refused, rather than leaving the jobs open to the internet.
 */
export function isCronRequest(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  return Boolean(secret) && request.headers.get("authorization") === `Bearer ${secret}`;
}

/** Vercel Cron identifies itself in the user agent ("vercel-cron/1.0"). */
function fromVercelCron(request: Request): boolean {
  return /vercel-cron/i.test(request.headers.get("user-agent") ?? "");
}

/**
 * Say so when Vercel's own scheduler is turned away: otherwise a missing or
 * wrong CRON_SECRET stops every money job without a trace (it went unnoticed
 * for weeks once). Anyone else knocking is refused silently, so strangers
 * can't fill the logs.
 */
export function logCronRefusal(request: Request, job: string): void {
  if (!fromVercelCron(request)) return;
  const reason = process.env.CRON_SECRET?.trim()
    ? "its secret doesn't match CRON_SECRET (redeploy after changing it)"
    : "CRON_SECRET is not set in this deployment";
  console.error(`[cron ${job}] refused a Vercel Cron run: ${reason}. The job did not run.`);
}

/**
 * One line per run, so the Vercel logs show each job ran and what it did
 * (a run that changes nothing still logs, which is how a missed run shows).
 */
export function logCronRun(job: string, startedAt: number, result: Record<string, unknown>): void {
  console.info(`[cron ${job}] ran in ${Date.now() - startedAt}ms: ${JSON.stringify(result)}`);
}
