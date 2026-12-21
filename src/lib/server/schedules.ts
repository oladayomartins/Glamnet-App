import { prisma } from "./prisma";
import type { ProviderSchedule } from "@/lib/domain/availability";

/**
 * Statuses that hold a vendor's calendar. A booking blocks time from the
 * moment it is accepted right through to payout; only cancelled, expired and
 * unanswered old requests leave the slot free.
 */
export const CALENDAR_HOLDING_STATUSES = [
  "ACCEPTED",
  "CONFIRMED",
  "ADDRESS_UNLOCKED",
  "PROVIDER_EN_ROUTE",
  "ARRIVED",
  "IN_PROGRESS",
  "COMPLETED",
  "REVIEWED",
  "PAYMENT_RELEASED",
] as const;

/** One vendor's schedule, for the vendor-facing calendar. */
export async function loadProviderSchedule(
  providerId: string,
  from: Date,
  to: Date,
): Promise<ProviderSchedule | null> {
  const provider = await prisma.provider.findUnique({
    where: { id: providerId },
    include: {
      availability: true,
      timeOff: { where: { startAt: { lt: to }, endAt: { gt: from } } },
      bookings: {
        where: {
          status: { in: [...CALENDAR_HOLDING_STATUSES] },
          appointmentStartAt: { lt: to },
          reservedUntilAt: { gt: from },
        },
        select: { appointmentStartAt: true, reservedUntilAt: true },
      },
    },
  });

  if (!provider) return null;

  return {
    providerId: provider.id,
    workingWindows: provider.availability.map((window) => ({
      dayOfWeek: window.dayOfWeek,
      startMinute: window.startMinute,
      endMinute: window.endMinute,
    })),
    reservations: provider.bookings.map((booking) => ({
      startAt: booking.appointmentStartAt,
      endAt: booking.reservedUntilAt,
    })),
    blocks: provider.timeOff.map((block) => ({
      startAt: block.startAt,
      endAt: block.endAt,
    })),
  };
}
