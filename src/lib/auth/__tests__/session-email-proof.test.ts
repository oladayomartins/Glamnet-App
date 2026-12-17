import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

const auth = vi.hoisted(() => ({ getUser: vi.fn(), getClaims: vi.fn() }));
const db = vi.hoisted(() => {
  const db = {
    appUser: { findUnique: vi.fn(), findUniqueOrThrow: vi.fn(), create: vi.fn(), update: vi.fn() },
    customer: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    provider: { create: vi.fn() },
    hub: { findUnique: vi.fn(), findFirst: vi.fn() },
    $transaction: vi.fn(),
  };
  db.$transaction.mockImplementation(async (work: (tx: typeof db) => unknown) => work(db));
  return db;
});

// Every call is a fresh request: no memoising between tests.
vi.mock("react", async (actual) => ({ ...(await actual<typeof import("react")>()), cache: <T>(fn: T) => fn }));
vi.mock("@/lib/server/prisma", () => ({ prisma: db }));
vi.mock("@/lib/server/geo", () => ({ lookupPostcode: vi.fn(), hubForPlace: vi.fn() }));
vi.mock("../supabase-server", () => ({ createSupabaseServerClient: async () => ({ auth }) }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

const { getSessionUser } = await import("../session");

const ADMIN = "boss@glamnet.test";

function signedIn(email: string, { amr = "password", identities = [] as unknown[] } = {}) {
  auth.getUser.mockResolvedValue({ data: { user: { id: "auth-new", email, user_metadata: {}, identities } } });
  auth.getClaims.mockResolvedValue({ data: { claims: { sub: "auth-new", amr: [{ method: amr, timestamp: 1 }] } } });
}

/** An AppUser row as Prisma returns it with customer and provider included. */
function row(overrides: Record<string, unknown> = {}) {
  return {
    id: "app-1",
    authUserId: "auth-new",
    email: ADMIN,
    role: "CUSTOMER",
    emailVerifiedAt: null,
    suspendedAt: null,
    customer: { id: "cust-1", name: "Boss", avatarUrl: "" },
    provider: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("ADMIN_EMAILS", ADMIN);
  db.appUser.findUnique.mockResolvedValue(null);
  db.customer.findUnique.mockResolvedValue(null);
  db.appUser.create.mockImplementation(async ({ data }) => row({ ...data, customer: null }));
  db.appUser.findUniqueOrThrow.mockImplementation(async () => row());
  db.appUser.update.mockImplementation(async ({ data }) => row(data));
});

describe("admin rights from ADMIN_EMAILS", () => {
  it("are withheld from a new login that only typed the address and a password", async () => {
    signedIn(ADMIN, { amr: "password" });
    const user = await getSessionUser();
    expect(db.appUser.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ role: "CUSTOMER", emailVerifiedAt: null }),
    });
    expect(user).toMatchObject({ role: "CUSTOMER", adminPending: true });
  });

  it("are granted once the login came through an emailed link", async () => {
    signedIn(ADMIN, { amr: "otp" });
    db.appUser.findUniqueOrThrow.mockImplementation(async () => row({ role: "ADMIN", customer: null }));
    const user = await getSessionUser();
    expect(db.appUser.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ role: "ADMIN", emailVerifiedAt: expect.any(Date) }),
    });
    expect(user).toMatchObject({ role: "ADMIN", adminPending: false });
  });

  it("promote an existing unproven login when Google vouches for the address, and remember it", async () => {
    signedIn(ADMIN, {
      amr: "oauth",
      identities: [{ provider: "google", identity_data: { email: ADMIN, email_verified: true } }],
    });
    db.appUser.findUnique.mockResolvedValue(row());
    const user = await getSessionUser();
    expect(db.appUser.update).toHaveBeenCalledWith(expect.objectContaining({ data: { role: "ADMIN" } }));
    expect(db.appUser.update).toHaveBeenCalledWith({ where: { id: "app-1" }, data: { emailVerifiedAt: expect.any(Date) } });
    expect(user?.role).toBe("ADMIN");
  });

  it("don't need the claims check again for an admin already proven", async () => {
    signedIn(ADMIN, { amr: "password" });
    db.appUser.findUnique.mockResolvedValue(row({ role: "ADMIN", emailVerifiedAt: new Date(), customer: null }));
    expect(await getSessionUser()).toMatchObject({ role: "ADMIN" });
    expect(auth.getClaims).not.toHaveBeenCalled();
    expect(db.appUser.update).not.toHaveBeenCalled();
  });

  it("ignore claims for a different user", async () => {
    signedIn(ADMIN, { amr: "otp" });
    auth.getClaims.mockResolvedValue({ data: { claims: { sub: "someone-else", amr: [{ method: "otp", timestamp: 1 }] } } });
    await getSessionUser();
    expect(db.appUser.create).toHaveBeenCalledWith({ data: expect.objectContaining({ role: "CUSTOMER" }) });
  });
});

describe("taking over an existing profile by email", () => {
  const seeded = { id: "cust-seeded", email: "ada@example.com", appUserId: null };

  it("doesn't adopt a seeded customer for a login that hasn't shown it owns the address", async () => {
    signedIn("ada@example.com", { amr: "password" });
    db.customer.findUnique.mockResolvedValue(seeded);
    await getSessionUser();
    expect(db.customer.update).not.toHaveBeenCalled();
    expect(db.customer.updateMany).not.toHaveBeenCalled();
    expect(db.customer.create).not.toHaveBeenCalled();
  });

  it("adopts it when the login came through an emailed link", async () => {
    signedIn("ada@example.com", { amr: "magiclink" });
    db.customer.findUnique.mockResolvedValue(seeded);
    await getSessionUser();
    expect(db.customer.update).toHaveBeenCalledWith({ where: { id: "cust-seeded" }, data: { appUserId: "app-1" } });
  });

  it("adopts it later, on the first sign-in that does show it", async () => {
    signedIn("ada@example.com", { amr: "otp" });
    db.appUser.findUnique.mockResolvedValue(row({ email: "ada@example.com", customer: null }));
    db.customer.findUnique.mockResolvedValue(seeded);
    db.customer.updateMany.mockResolvedValue({ count: 1 });
    await getSessionUser();
    expect(db.customer.updateMany).toHaveBeenCalledWith({
      where: { id: "cust-seeded", appUserId: null },
      data: { appUserId: "app-1" },
    });
  });

  it("treats a new login as signed out rather than hand it an older login's profile unproven", async () => {
    signedIn("vendor@example.com", { amr: "password" });
    const clash = new Prisma.PrismaClientKnownRequestError("taken", { code: "P2002", clientVersion: "test" });
    db.appUser.create.mockRejectedValue(clash);
    db.appUser.findUnique.mockImplementation(async ({ where }) =>
      where.email ? row({ id: "app-old", authUserId: "auth-old", email: "vendor@example.com" }) : null,
    );
    expect(await getSessionUser()).toBeNull();
    expect(db.appUser.update).not.toHaveBeenCalled();
  });

  it("hands it over when the new login came through an emailed link", async () => {
    signedIn("vendor@example.com", { amr: "otp" });
    const clash = new Prisma.PrismaClientKnownRequestError("taken", { code: "P2002", clientVersion: "test" });
    db.appUser.create.mockRejectedValue(clash);
    db.appUser.findUnique.mockImplementation(async ({ where }) =>
      where.email ? row({ id: "app-old", authUserId: "auth-old", email: "vendor@example.com" }) : null,
    );
    await getSessionUser();
    expect(db.appUser.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "app-old" }, data: { authUserId: "auth-new", emailVerifiedAt: expect.any(Date) } }),
    );
  });
});

describe("an admin taken off the list", () => {
  it("is demoted and given a customer profile, not left without one", async () => {
    vi.stubEnv("ADMIN_EMAILS", "");
    signedIn(ADMIN, { amr: "password" });
    db.appUser.findUnique.mockResolvedValue(row({ role: "ADMIN", emailVerifiedAt: new Date(), customer: null }));
    db.appUser.update.mockImplementation(async ({ data }) => row({ ...data, customer: null }));
    await getSessionUser();
    expect(db.appUser.update).toHaveBeenCalledWith(expect.objectContaining({ data: { role: "CUSTOMER" } }));
    expect(db.customer.create).toHaveBeenCalledWith({ data: { name: "boss", email: ADMIN, appUserId: "app-1" } });
  });
});
