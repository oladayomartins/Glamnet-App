import type { Prisma } from "@prisma/client";
import { NEVER_PAID, PAID_BOOKING } from "@/lib/domain/booking-payment";

/** The admin bookings list's filters, shared by the page and its CSV export. */
export const BOOKING_FILTERS = [
  "ALL",
  "NORMAL",
  "EMERGENCY",
  "CONFIRMED",
  "COMPLETED",
  "CANCELLED",
  "NO_SHOW",
  "DISPUTED",
  // Checkouts nobody paid for. Not bookings, so under no other filter; kept
  // findable for a customer who asks what happened to theirs.
  "UNPAID",
] as const;
export type BookingFilter = (typeof BOOKING_FILTERS)[number];

export function parseBookingFilter(value: string | null | undefined): BookingFilter {
  return (BOOKING_FILTERS as readonly string[]).includes(value ?? "") ? (value as BookingFilter) : "ALL";
}

export function bookingFilterWhere(filter: BookingFilter): Prisma.BookingWhereInput {
  if (filter === "UNPAID") return NEVER_PAID;
  return { AND: [PAID_BOOKING, paidFilterWhere(filter)] };
}

function paidFilterWhere(filter: Exclude<BookingFilter, "UNPAID">): Prisma.BookingWhereInput {
  if (filter === "NORMAL" || filter === "EMERGENCY") return { bookingType: filter };
  if (filter === "ALL") return {};
  // A payment dispute lives on settlementStatus; a lifecycle one on status.
  if (filter === "DISPUTED") return { OR: [{ status: "DISPUTED" }, { settlementStatus: "DISPUTED" }] };
  return { status: filter };
}

/** A booking id, or part of a customer's or vendor's name or email. */
export function bookingSearchWhere(q: string): Prisma.BookingWhereInput {
  if (!q) return {};
  const text = { contains: q, mode: "insensitive" as const };
  return {
    OR: [
      { id: { startsWith: q } },
      { customer: { OR: [{ name: text }, { email: text }] } },
      { provider: { OR: [{ name: text }, { email: text }] } },
    ],
  };
}

export function bookingListWhere(filter: BookingFilter, q: string): Prisma.BookingWhereInput {
  return { AND: [bookingFilterWhere(filter), bookingSearchWhere(q)] };
}
