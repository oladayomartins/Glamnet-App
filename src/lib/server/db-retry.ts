/**
 * One retry for a database read that failed only because a connection could
 * not be had: the database was briefly unreachable (P1001) or the pool had
 * no free connection in time (P2024).
 *
 * Both errors are raised before any SQL is sent, so nothing ran and a second
 * try is safe. Only reads are retried all the same, so a write can never be
 * attempted twice. One retry, after a short pause, rides out a blip without
 * piling extra load on a pool that is already full.
 */

/** Prisma error codes meaning "no connection was had; the query never ran". */
export const CONNECTION_ERROR_CODES = new Set(["P1001", "P2024"]);

/** Prisma operations that only read. */
export const READ_OPERATIONS = new Set([
  "findUnique",
  "findUniqueOrThrow",
  "findFirst",
  "findFirstOrThrow",
  "findMany",
  "count",
  "aggregate",
  "groupBy",
]);

export const RETRY_DELAY_MS = 300;

/**
 * The Prisma code on an error. A request error carries it as `code`; the
 * initialisation error raised when the very first connection fails carries
 * the same P1001 as `errorCode`.
 */
function prismaCode(error: unknown): string | null {
  const shape = error as { code?: unknown; errorCode?: unknown } | null;
  const code = shape?.code ?? shape?.errorCode;
  return typeof code === "string" ? code : null;
}

export function isConnectionError(error: unknown): boolean {
  const code = prismaCode(error);
  if (code !== null) return CONNECTION_ERROR_CODES.has(code);
  // The initialisation error often comes with no code at all; it is the
  // same P1001 by its message.
  return (
    error instanceof Error &&
    error.name === "PrismaClientInitializationError" &&
    error.message.includes("Can't reach database server")
  );
}

export async function withReadRetry<T>(
  operation: string,
  run: () => Promise<T>,
  options: { delayMs?: number; label?: string } = {},
): Promise<T> {
  if (!READ_OPERATIONS.has(operation)) return run();
  try {
    return await run();
  } catch (error) {
    if (!isConnectionError(error)) throw error;
    console.warn(
      `[db] ${options.label ?? operation} hit ${prismaCode(error) ?? "P1001"}; retrying once`,
    );
    await new Promise((resolve) => setTimeout(resolve, options.delayMs ?? RETRY_DELAY_MS));
    return run();
  }
}
