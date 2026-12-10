/**
 * Run database reads one after another and return their results as a tuple,
 * in the same shape `Promise.all` would.
 *
 * For work that is cached and rebuilt in the background (the marketing data
 * and the discovery rows): a rebuild that fires all its queries at once can
 * take every connection in the per-instance Prisma pool, on top of whatever
 * page is being rendered, and the queries then time out waiting (P2024).
 * Running them in turn holds one connection at a time. The extra latency is
 * paid in the background, never by a visitor.
 */
export async function inSequence<const T extends readonly (() => unknown)[]>(
  tasks: T,
): Promise<{ -readonly [K in keyof T]: Awaited<ReturnType<T[K]>> }> {
  const results: unknown[] = [];
  for (const task of tasks) {
    results.push(await task());
  }
  return results as { -readonly [K in keyof T]: Awaited<ReturnType<T[K]>> };
}
