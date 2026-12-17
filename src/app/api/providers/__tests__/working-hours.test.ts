import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionUser } from "@/lib/auth/session";

const db = vi.hoisted(() => ({
  $transaction: vi.fn(),
  providerAvailability: { deleteMany: vi.fn(), createMany: vi.fn(), findMany: vi.fn() },
}));

vi.mock("@/lib/server/prisma", () => ({ prisma: db }));
vi.mock("@/lib/server/provider-portal", () => ({ autoListIfReady: vi.fn() }));
vi.mock("@/lib/auth/api-guard", () => ({
  requireApiRole: async () => ({
    user: {
      appUserId: "app-1",
      authUserId: "auth-1",
      email: "vendor@example.com",
      adminPending: false,
      name: "Vendor",
      avatarUrl: "",
      role: "PROVIDER",
      customerId: null,
      providerId: "p1",
      providerLive: true,
      providerVerified: true,
    } satisfies SessionUser,
  }),
}));

const { PUT } = await import("../[id]/working-hours/route");

const put = (windows: unknown[]) =>
  PUT(new Request("http://test/api/providers/p1/working-hours", { method: "PUT", body: JSON.stringify({ windows }) }), {
    params: Promise.resolve({ id: "p1" }),
  });

describe("PUT /api/providers/:id/working-hours", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.$transaction.mockResolvedValue([]);
    db.providerAvailability.findMany.mockResolvedValue([]);
  });

  it("refuses to save an empty week", async () => {
    const response = await put([]);
    expect(response.status).toBe(422);
    expect((await response.json()).error).toMatchObject({ code: "INVALID_HOURS", message: expect.stringMatching(/block the dates/) });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("refuses overlapping shifts on a day", async () => {
    const response = await put([
      { dayOfWeek: 1, startMinute: 540, endMinute: 780 },
      { dayOfWeek: 1, startMinute: 720, endMinute: 1_080 },
    ]);
    expect(response.status).toBe(422);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("saves a split day as two shifts", async () => {
    const response = await put([
      { dayOfWeek: 1, startMinute: 480, endMinute: 720 },
      { dayOfWeek: 1, startMinute: 1_020, endMinute: 1_260 },
    ]);
    expect(response.status).toBe(200);
    expect(db.providerAvailability.createMany).toHaveBeenCalledWith({
      data: [
        { dayOfWeek: 1, startMinute: 480, endMinute: 720, providerId: "p1" },
        { dayOfWeek: 1, startMinute: 1_020, endMinute: 1_260, providerId: "p1" },
      ],
    });
  });
});
