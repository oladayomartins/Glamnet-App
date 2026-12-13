import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isConnectionError, withReadRetry } from "../db-retry";

const prismaError = (code: string) => Object.assign(new Error(code), { code });

describe("withReadRetry", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns a read that works first time, once", async () => {
    const run = vi.fn().mockResolvedValue(["row"]);
    await expect(withReadRetry("findMany", run, { delayMs: 0 })).resolves.toEqual(["row"]);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it.each(["P1001", "P2024"])("retries a read once after %s", async (code) => {
    const run = vi.fn().mockRejectedValueOnce(prismaError(code)).mockResolvedValueOnce(["row"]);
    await expect(withReadRetry("findMany", run, { delayMs: 0 })).resolves.toEqual(["row"]);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("gives up after one retry", async () => {
    const run = vi.fn().mockRejectedValue(prismaError("P1001"));
    await expect(withReadRetry("count", run, { delayMs: 0 })).rejects.toThrow("P1001");
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("never retries a write", async () => {
    const run = vi.fn().mockRejectedValue(prismaError("P1001"));
    await expect(withReadRetry("update", run, { delayMs: 0 })).rejects.toThrow("P1001");
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("does not retry other errors", async () => {
    const run = vi.fn().mockRejectedValue(prismaError("P2002"));
    await expect(withReadRetry("findFirst", run, { delayMs: 0 })).rejects.toThrow("P2002");
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("recognises only connection errors", () => {
    expect(isConnectionError(prismaError("P1001"))).toBe(true);
    expect(isConnectionError(prismaError("P2025"))).toBe(false);
    expect(isConnectionError(new Error("boom"))).toBe(false);
    expect(isConnectionError(null)).toBe(false);
    // The first connection failing comes as an initialisation error.
    expect(isConnectionError(Object.assign(new Error("init"), { errorCode: "P1001" }))).toBe(true);
    // ...often with no code at all, only the message.
    const init = Object.assign(new Error("Can't reach database server at `db:6543`"), { name: "PrismaClientInitializationError" });
    expect(isConnectionError(init)).toBe(true);
    const badUrl = Object.assign(new Error("Environment variable not found: DATABASE_URL."), { name: "PrismaClientInitializationError" });
    expect(isConnectionError(badUrl)).toBe(false);
  });
});
