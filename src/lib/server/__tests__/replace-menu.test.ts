import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  $transaction: vi.fn(),
  service: { findMany: vi.fn() },
  providerService: { deleteMany: vi.fn(), createMany: vi.fn() },
  provider: { findUnique: vi.fn() },
}));

vi.mock("@/lib/server/prisma", () => ({ prisma: db }));

const { replaceMenu } = await import("@/lib/server/provider-portal");
const { hasBookableService } = await import("@/lib/domain/vendor-setup");

const catalogue = [
  { id: "braids", kind: "SERVICE" },
  { id: "beads", kind: "ADDON" },
  { id: "wash", kind: "ADDON" },
];

describe("replaceMenu", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.$transaction.mockResolvedValue([]);
    db.service.findMany.mockImplementation(async ({ where }) => catalogue.filter((s) => where.id.in.includes(s.id)));
    // Already listed, so autoListIfReady has nothing to do.
    db.provider.findUnique.mockResolvedValue({ onboardedAt: new Date(), approvalStatus: "APPROVED" });
  });

  it("refuses a menu of add-ons alone", async () => {
    await expect(replaceMenu("p1", [{ serviceId: "beads" }, { serviceId: "wash" }])).rejects.toMatchObject({
      status: 422,
      message: expect.stringMatching(/add-ons are only booked alongside/),
    });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("refuses an empty menu", async () => {
    await expect(replaceMenu("p1", [])).rejects.toMatchObject({ status: 422 });
  });

  it("saves a service with its add-ons, and never pins an add-on", async () => {
    await replaceMenu("p1", [
      { serviceId: "braids", isFeatured: true },
      { serviceId: "beads", isFeatured: true },
    ]);
    expect(db.providerService.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({ serviceId: "braids", isFeatured: true }),
        expect.objectContaining({ serviceId: "beads", isFeatured: false }),
      ],
    });
  });
});

describe("hasBookableService", () => {
  it("needs something that isn't an add-on", () => {
    expect(hasBookableService(["ADDON", "ADDON"])).toBe(false);
    expect(hasBookableService([])).toBe(false);
    expect(hasBookableService(["ADDON", "SERVICE"])).toBe(true);
  });
});
