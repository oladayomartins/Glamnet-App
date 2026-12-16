import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import {
  PIN_WITHHOLDING_FLAG_AT,
  PIN_WITHHOLDING_WINDOW_DAYS,
  pinWithholdingIncidents,
  pinWithholdingLevel,
  pinWithholdingSince,
  type PinWithholdingCounts,
  type PinWithholdingLevel,
} from "@/lib/domain/pin-withholding";

/**
 * Counting withheld PINs per client. See lib/domain/pin-withholding.ts for
 * what counts and why.
 */

/** The client, or the transaction client `prisma.$transaction` hands its callback. */
type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
type Db = Tx | typeof prisma;

/**
 * Payments that released themselves because the PIN was never given. The
 * automatic release is the only step that logs a SYSTEM move from COMPLETED
 * to PAYMENT_RELEASED, and it logs it only once the money has moved, so the
 * history log is the record: no column to keep in step.
 */
function autoReleasedWhere(since: Date): Prisma.BookingStatusEventWhereInput {
  return { actor: "SYSTEM", fromStatus: "COMPLETED", toStatus: "PAYMENT_RELEASED", createdAt: { gte: since } };
}

/** Service disputes (not fee disputes) ruled with nothing refunded. */
function rejectedDisputeWhere(since: Date): Prisma.BookingWhereInput {
  return {
    settlementStatus: "RESOLVED",
    refundedMinor: 0,
    cancellationFeeMinor: 0,
    // A booking with no card payment can't be refunded, so its ruling says nothing.
    paymentIntentId: { not: "" },
    disputeResolvedAt: { gte: since },
  };
}

export interface PinWithholdingRecord extends PinWithholdingCounts {
  incidents: number;
  level: PinWithholdingLevel;
}

function record(counts: PinWithholdingCounts): PinWithholdingRecord {
  return { ...counts, incidents: pinWithholdingIncidents(counts), level: pinWithholdingLevel(counts) };
}

/** One client's record, with the bookings behind it for the admin page. */
export async function pinWithholdingRecord(customerId: string, now = new Date(), db: Db = prisma) {
  const since = pinWithholdingSince(now);
  const [autoReleased, rejectedDisputes] = await Promise.all([
    db.bookingStatusEvent.findMany({
      where: { ...autoReleasedWhere(since), booking: { customerId } },
      orderBy: { createdAt: "desc" },
      select: { bookingId: true, createdAt: true, booking: { select: { provider: { select: { name: true } } } } },
    }),
    db.booking.findMany({
      where: { customerId, ...rejectedDisputeWhere(since) },
      orderBy: { disputeResolvedAt: "desc" },
      select: { id: true, disputeResolvedAt: true, provider: { select: { name: true } } },
    }),
  ]);
  const incidents = [
    ...autoReleased.map((event) => ({
      bookingId: event.bookingId,
      at: event.createdAt,
      kind: "AUTO_RELEASED" as const,
      vendor: event.booking.provider?.name ?? "",
    })),
    ...rejectedDisputes.map((booking) => ({
      bookingId: booking.id,
      at: booking.disputeResolvedAt!,
      kind: "DISPUTE_REJECTED" as const,
      vendor: booking.provider?.name ?? "",
    })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());
  return {
    ...record({ autoReleased: autoReleased.length, rejectedDisputes: rejectedDisputes.length }),
    list: incidents,
  };
}

/** Records for many clients at once, for lists. Clients with none are left out. */
export async function pinWithholdingRecords(customerIds: string[] | null, now = new Date()) {
  const since = pinWithholdingSince(now);
  const scope: Prisma.BookingWhereInput = customerIds ? { customerId: { in: customerIds } } : {};
  if (customerIds && customerIds.length === 0) return new Map<string, PinWithholdingRecord>();
  const [autoReleased, rejected] = await Promise.all([
    prisma.bookingStatusEvent.findMany({
      where: { ...autoReleasedWhere(since), ...(customerIds ? { booking: scope } : {}) },
      select: { booking: { select: { customerId: true } } },
    }),
    prisma.booking.groupBy({ by: ["customerId"], where: { ...scope, ...rejectedDisputeWhere(since) }, _count: true }),
  ]);
  const counts = new Map<string, PinWithholdingCounts>();
  const entry = (id: string) => {
    if (!counts.has(id)) counts.set(id, { autoReleased: 0, rejectedDisputes: 0 });
    return counts.get(id)!;
  };
  for (const event of autoReleased) entry(event.booking.customerId).autoReleased += 1;
  for (const row of rejected) entry(row.customerId).rejectedDisputes = row._count;
  return new Map([...counts].map(([id, value]) => [id, record(value)]));
}

/** Every client currently flagged as a repeat withholder. */
export async function repeatPinWithholders(now = new Date()): Promise<string[]> {
  const records = await pinWithholdingRecords(null, now);
  return [...records].filter(([, value]) => value.level === "REPEAT").map(([id]) => id);
}

/**
 * Tell admins the moment a client becomes a repeat withholder. Called inside
 * the transaction that recorded the new incident; notifies only on the
 * incident that reaches the threshold, so a client is not reported again
 * with every later one.
 */
export async function notifyIfRepeatWithholder(
  tx: Tx,
  booking: { id: string; customerId: string; bookingType: string },
  now = new Date(),
) {
  const current = await pinWithholdingRecord(booking.customerId, now, tx);
  if (current.incidents !== PIN_WITHHOLDING_FLAG_AT) return;
  const customer = await tx.customer.findUnique({ where: { id: booking.customerId }, select: { name: true } });
  await tx.notification.create({
    data: {
      bookingId: booking.id,
      audience: "ADMIN",
      channel: "IN_APP",
      bookingType: booking.bookingType,
      title: "Client flagged: repeat PIN withholder",
      body: `${customer?.name ?? "A client"} has withheld their PIN ${current.incidents} times in the last ${PIN_WITHHOLDING_WINDOW_DAYS} days (${current.autoReleased} released automatically, ${current.rejectedDisputes} dispute${current.rejectedDisputes === 1 ? "" : "s"} ruled with no refund). Review their account.`,
    },
  });
}
