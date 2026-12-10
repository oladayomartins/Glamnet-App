import { describe, expect, it } from "vitest";
import { inSequence } from "../in-sequence";

describe("inSequence", () => {
  it("returns results in order, as Promise.all would", async () => {
    const [a, b, c] = await inSequence([
      async () => 1,
      () => "two",
      async () => [3],
    ]);
    expect(a).toBe(1);
    expect(b).toBe("two");
    expect(c).toEqual([3]);
  });

  it("never runs two tasks at once", async () => {
    let running = 0;
    let peak = 0;
    const task = async () => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running -= 1;
    };
    await inSequence([task, task, task, task]);
    expect(peak).toBe(1);
  });

  it("stops at the first failure", async () => {
    let ranAfter = false;
    await expect(
      inSequence([
        async () => {
          throw new Error("boom");
        },
        async () => {
          ranAfter = true;
        },
      ]),
    ).rejects.toThrow("boom");
    expect(ranAfter).toBe(false);
  });
});
