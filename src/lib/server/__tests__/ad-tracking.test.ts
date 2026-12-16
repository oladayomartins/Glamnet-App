import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  adPlacement: { findUnique: vi.fn(), update: vi.fn() },
  adDailyStat: { upsert: vi.fn() },
  $transaction: vi.fn(),
}));
const limits = vi.hoisted(() => ({ hitRateLimit: vi.fn() }));

vi.mock("@/lib/server/prisma", () => ({ prisma: db }));
vi.mock("@/lib/server/rate-limit", () => limits);

const { countAd } = await import("@/lib/server/ad-tracking");

const now = new Date("2026-12-16T12:00:00Z");
const live = { linkUrl: "https://advertiser.example/offer", isActive: true, startsAt: new Date("2026-12-01T00:00:00Z"), endsAt: null };

describe("countAd", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.adPlacement.findUnique.mockResolvedValue(live);
    db.$transaction.mockResolvedValue([{}, {}]);
    limits.hitRateLimit.mockResolvedValue({ allowed: true, retryAfterSeconds: 60 });
  });

  it("counts a live ad once for a visitor in the window", async () => {
    expect(await countAd("ad1", "clicks", "v1", now)).toEqual({ linkUrl: live.linkUrl, counted: true });
    expect(limits.hitRateLimit).toHaveBeenCalledWith("ad:clicks:ad1:v1", { windowSeconds: 3_600, limit: 1 }, now);
    expect(db.adPlacement.update).toHaveBeenCalledWith(expect.objectContaining({ data: { clicks: { increment: 1 } } }));
  });

  it("doesn't count the same visitor again within the window, but still returns the link", async () => {
    limits.hitRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 60 });
    expect(await countAd("ad1", "impressions", "v1", now)).toEqual({ linkUrl: live.linkUrl, counted: false });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("doesn't count an ad that is switched off, not started or finished", async () => {
    for (const ad of [
      { ...live, isActive: false },
      { ...live, startsAt: new Date("2026-12-17T00:00:00Z") },
      { ...live, endsAt: new Date("2026-12-16T11:59:59Z") },
    ]) {
      db.adPlacement.findUnique.mockResolvedValue(ad);
      expect(await countAd("ad1", "clicks", "v1", now)).toEqual({ linkUrl: live.linkUrl, counted: false });
    }
    expect(limits.hitRateLimit).not.toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("returns null for an unknown id without touching the counters", async () => {
    db.adPlacement.findUnique.mockResolvedValue(null);
    expect(await countAd("made-up", "impressions", "v1", now)).toBeNull();
    expect(limits.hitRateLimit).not.toHaveBeenCalled();
  });
});
