import type { Prisma } from "@prisma/client";

/**
 * Whether a booking counts as booked for its vendor. Pure, so the dashboard,
 * the calendar, the phone feed and the stats all agree.
 */

/** Payment states in which a checkout was started but never finished. */
export const CHECKOUT_UNFINISHED = ["NOT_STARTED", "PENDING_AUTHORISATION"];

/** Payment states with no card (or voucher) behind the booking. */
export const PAYMENT_NOT_IN_PLACE = [...CHECKOUT_UNFINISHED, "AUTHORISATION_FAILED"];

/**
 * HELD     Someone is part-way through paying. The time is kept so two people
 *          can't pay for it, but it is not a booking yet.
 * PROBLEM  Was booked, but the card has since failed. Still in the diary,
 *          and its earnings aren't counted until the client sorts it out.
 * OK       Payment is in place (or already dealt with).
 */
export type VendorPaymentState = "HELD" | "PROBLEM" | "OK";

export function vendorPaymentState(booking: { status: string; paymentStatus: string }): VendorPaymentState {
  // A booking stays ACCEPTED only until its card is first in place.
  if (booking.status === "ACCEPTED" && CHECKOUT_UNFINISHED.includes(booking.paymentStatus)) return "HELD";
  return PAYMENT_NOT_IN_PLACE.includes(booking.paymentStatus) ? "PROBLEM" : "OK";
}

/** The same HELD rule as a database filter: leaves unpaid checkouts out. */
export const NOT_HELD_CHECKOUT = {
  NOT: { status: "ACCEPTED", paymentStatus: { in: CHECKOUT_UNFINISHED } },
};

/**
 * Checkouts that never became a booking: still unpaid, ran out of time, or
 * cancelled before any payment was in place. The rows exist only to keep the
 * time and to let Stripe match a payment to it.
 */
export const NEVER_PAID: Prisma.BookingWhereInput = {
  OR: [
    { status: "EXPIRED" },
    { status: { in: ["REQUESTED", "BROADCAST", "ACCEPTED"] }, paymentStatus: { in: PAYMENT_NOT_IN_PLACE } },
    {
      // Paid at some point leaves a trace: a hold, a saved card, or having
      // been confirmed. A booking cancelled after that is a real one.
      status: "CANCELLED",
      paymentStatus: { in: [...PAYMENT_NOT_IN_PLACE, "VOIDED"] },
      holdAuthorisedAt: null,
      paymentMethodId: "",
      events: { none: { toStatus: "CONFIRMED" } },
    },
  ],
};

/**
 * Payment validates a booking: only these belong in records, counts, money
 * totals and exports. Anything listing or counting bookings starts from this.
 */
export const PAID_BOOKING: Prisma.BookingWhereInput = { NOT: NEVER_PAID };
