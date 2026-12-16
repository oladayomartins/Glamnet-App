/**
 * Whether a request comes from Vercel Cron, which sends
 * `Authorization: Bearer $CRON_SECRET`. Without CRON_SECRET set every request
 * is refused, rather than leaving the jobs open to the internet.
 */
export function isCronRequest(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  return Boolean(secret) && request.headers.get("authorization") === `Bearer ${secret}`;
}
