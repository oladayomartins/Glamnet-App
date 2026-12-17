import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  supportEnquiry: { count: vi.fn(), create: vi.fn() },
  booking: { findMany: vi.fn() },
}));
const mail = vi.hoisted(() => ({ sendEmail: vi.fn() }));
const limits = vi.hoisted(() => ({ hitRateLimits: vi.fn() }));

vi.mock("@/lib/server/prisma", () => ({ prisma: db }));
vi.mock("@/lib/server/email", () => mail);
vi.mock("@/lib/server/rate-limit", () => limits);

const { submitEnquiry } = await import("@/lib/server/support");

const valid = {
  role: "CUSTOMER",
  category: "PAYMENT",
  topic: "Where's my refund?",
  bookingRef: "bk_123",
  name: "Ada Obi",
  email: "ada@example.com",
  message: "My refund hasn't arrived after two weeks.",
};

describe("submitEnquiry", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.supportEnquiry.count.mockResolvedValue(0);
    db.supportEnquiry.create.mockImplementation(async ({ data }) => ({ id: "e1", ...data }));
    mail.sendEmail.mockResolvedValue({ ok: true, sent: 1 });
    limits.hitRateLimits.mockResolvedValue({ allowed: true, retryAfterSeconds: 0 });
    db.booking.findMany.mockResolvedValue([]);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("saves it and emails the team (reply-to the sender) and the sender", async () => {
    const result = await submitEnquiry(valid, "u1");
    expect(result).toMatchObject({ ok: true, reference: expect.stringMatching(/^GN-/) });
    expect(db.supportEnquiry.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ role: "CUSTOMER", category: "PAYMENT", bookingRef: "bk_123", appUserId: "u1", urgent: false }),
    });
    const recipients = mail.sendEmail.mock.calls.map(([message]) => message.to);
    expect(recipients).toEqual(["support@glamnetapp.com", "ada@example.com"]);
    expect(mail.sendEmail.mock.calls[0][0].replyTo).toBe("ada@example.com");
  });

  it("matches the typed reference to the sender's booking and links it for the team", async () => {
    db.booking.findMany.mockResolvedValue([
      { id: "cmxq7wvdv00077dspyo19ngnt", customer: { email: "Ada@Example.com", appUserId: null }, provider: null },
    ]);
    await submitEnquiry({ ...valid, bookingRef: "bk-yo19ngnt" }, null);
    expect(db.booking.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: { endsWith: "yo19ngnt" } } }));
    expect(db.supportEnquiry.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ bookingRef: "bk-yo19ngnt", bookingId: "cmxq7wvdv00077dspyo19ngnt" }),
    });
    const facts = JSON.stringify(mail.sendEmail.mock.calls[0][0]);
    expect(facts).toContain("BK-YO19NGNT");
    expect(facts).toContain("/admin/bookings/cmxq7wvdv00077dspyo19ngnt");
  });

  it("keeps a reference that matches nothing as text, with no booking", async () => {
    await submitEnquiry({ ...valid, bookingRef: "Friday's nails" }, null);
    expect(db.booking.findMany).not.toHaveBeenCalled();
    expect(db.supportEnquiry.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ bookingRef: "Friday's nails", bookingId: null }),
    });
    expect(JSON.stringify(mail.sendEmail.mock.calls[0][0])).toContain("no booking matches this");
  });

  it("leaves the team email to Web3Forms when it's set up", async () => {
    vi.stubEnv("NEXT_PUBLIC_WEB3FORMS_ACCESS_KEY", "public-key");
    await submitEnquiry(valid, null);
    expect(mail.sendEmail.mock.calls.map(([message]) => message.to)).toEqual(["ada@example.com"]);
  });

  it("refuses a topic that doesn't belong to the category or role", async () => {
    expect(await submitEnquiry({ ...valid, topic: "Held earnings" }, null)).toMatchObject({ ok: false, status: 422 });
    expect(await submitEnquiry({ ...valid, category: "PAYOUTS", topic: "Held earnings" }, null)).toMatchObject({ ok: false, status: 422 });
    expect(db.supportEnquiry.create).not.toHaveBeenCalled();
  });

  it("flags safety reports as urgent", async () => {
    await submitEnquiry({ ...valid, category: "SAFETY", topic: "I felt unsafe" }, null);
    expect(db.supportEnquiry.create).toHaveBeenCalledWith({ data: expect.objectContaining({ urgent: true }) });
  });

  it("rejects bots that fill the hidden field", async () => {
    await expect(submitEnquiry({ ...valid, website: "spam.example" }, null)).rejects.toThrow();
    expect(db.supportEnquiry.create).not.toHaveBeenCalled();
  });

  it("limits how many one address can send in an hour", async () => {
    db.supportEnquiry.count.mockResolvedValue(5);
    expect(await submitEnquiry(valid, null)).toMatchObject({ ok: false, status: 429 });
  });

  it("limits the sender's IP and everyone together, whatever address is typed", async () => {
    await submitEnquiry(valid, null, "visitor-hash");
    const keys = limits.hitRateLimits.mock.calls[0][0].map((check: { key: string }) => check.key);
    expect(keys).toEqual(["support:ip:visitor-hash", "support:ip-day:visitor-hash", "support:all"]);

    limits.hitRateLimits.mockResolvedValue({ allowed: false, retryAfterSeconds: 1_200 });
    expect(await submitEnquiry({ ...valid, email: "someone-else@example.com" }, null, "visitor-hash")).toMatchObject({
      ok: false,
      status: 429,
      retryAfterSeconds: 1_200,
    });
    expect(db.supportEnquiry.create).toHaveBeenCalledTimes(1);
    expect(mail.sendEmail).toHaveBeenCalledTimes(2);
  });
});
