import { randomInt } from "node:crypto";
import type { Booking } from "@prisma/client";
import { prisma } from "./prisma";
import { BookingError } from "./booking-service";
import { paymentGateway, PaymentError } from "./payments";
import { holdSavedCard } from "./payment-flow";
import { mustHoldPayout } from "./held-payouts";
import { CALENDAR_HOLDING_STATUSES } from "./schedules";
import {
  AUTO_RELEASE_HOURS,
  autoReleaseAt,
  canDispute,
  disputeWindowClosesAt,
  formatPin,
  isWellFormedPin,
  MAX_PIN_ATTEMPTS,
  MAX_PIN_REISSUES,
  pinMatches,
  REQUIRED_COMPLETION_PHOTOS,
} from "@/lib/domain/completion";

/**
 * The escrow loop (Open Marketplace Directory §D, Flow 2): card hold at
 * checkout, three completion photos, a 4-digit PIN on the customer's screen,
 * release on a match, and a 24-hour dispute window after. A PIN never entered
 * releases itself 24 hours after the appointment's scheduled end, unless the
 * customer has raised a dispute (GLAMNET policy §4.3).
 *
 * Every step checks who is asking. The PIN in particular is only ever read by
 * the customer's own booking page — no vendor-facing query selects it.
 */

/** Whether this customer already has a real booking with this vendor. */
export async function hasPriorBooking(
  customerId: string,
  providerId: string,
  excludeBookingId?: string,
): Promise<boolean> {
  const prior = await prisma.booking.findFirst({
    where: {
      customerId,
      providerId,
      status: { in: [...CALENDAR_HOLDING_STATUSES] },
      ...(excludeBookingId ? { id: { not: excludeBookingId } } : {}),
    },
    select: { id: true },
  });
  return prior !== null;
}

/**
 * Release the card hold on a cancelled booking. Never throws: the
 * cancellation stands either way, and an uncaptured hold lapses on its own.
 * A card only saved for later has nothing to release; it is simply not used.
 */
export async function voidPaymentForBooking(booking: Booking): Promise<void> {
  if (booking.paymentStatus === "CARD_SAVED" || booking.paymentStatus === "AUTHORISATION_FAILED") {
    await prisma.booking.update({ where: { id: booking.id }, data: { paymentStatus: "VOIDED" } });
    return;
  }
  if (
    !booking.paymentIntentId ||
    (booking.paymentStatus !== "AUTHORISED" &&
      booking.paymentStatus !== "PENDING_AUTHORISATION")
  ) {
    return;
  }
  try {
    await paymentGateway().void(booking.paymentIntentId);
    await prisma.booking.update({
      where: { id: booking.id },
      data: { paymentStatus: "VOIDED" },
    });
  } catch (error) {
    console.error("Could not void the card hold", booking.id, error);
  }
}

async function loadProviderJob(bookingId: string, providerId: string) {
  const booking = await prisma.booking.findUnique({ where: { id: bookingId } });
  if (!booking || booking.providerId !== providerId) {
    throw new BookingError("Booking not found.", "NOT_FOUND", 404);
  }
  return booking;
}

/**
 * [ Request Checkout Release ] — the vendor finishes the job.
 *
 * Requires exactly three photos of the finished work (the visual audit
 * trail), moves the booking to COMPLETED and issues the customer's PIN.
 */
export async function requestCheckoutRelease(
  bookingId: string,
  providerId: string,
  photos: { url: string; fileId: string }[],
  now = new Date(),
) {
  if (photos.length !== REQUIRED_COMPLETION_PHOTOS) {
    throw new BookingError(
      `Upload ${REQUIRED_COMPLETION_PHOTOS} photos of the finished work first.`,
      "INVALID_TRANSITION",
      422,
    );
  }

  const booking = await loadProviderJob(bookingId, providerId);
  if (booking.status !== "IN_PROGRESS") {
    throw new BookingError(
      "Only an appointment in progress can be finished.",
      "INVALID_TRANSITION",
      409,
    );
  }

  const pin = formatPin(randomInt(0, 10_000));

  return prisma.$transaction(async (tx) => {
    // Guarded on status so a double tap cannot issue two PINs.
    const claimed = await tx.booking.updateMany({
      where: { id: bookingId, status: "IN_PROGRESS" },
      data: {
        status: "COMPLETED",
        completionPin: pin,
        completionPinIssuedAt: now,
        completionPinAttempts: 0,
      },
    });
    if (claimed.count === 0) {
      throw new BookingError("This job has already been finished.", "INVALID_TRANSITION", 409);
    }

    await tx.bookingCompletionPhoto.createMany({
      data: photos.map((photo, position) => ({
        bookingId,
        url: photo.url,
        fileId: photo.fileId,
        position,
      })),
    });
    await tx.bookingStatusEvent.create({
      data: {
        bookingId,
        fromStatus: "IN_PROGRESS",
        toStatus: "COMPLETED",
        actor: "PROVIDER",
        note: `Checkout release requested with ${photos.length} photos; PIN issued.`,
      },
    });
    await tx.provider.update({
      where: { id: providerId },
      data: { completedBookings: { increment: 1 } },
    });
    await tx.notification.create({
      data: {
        bookingId,
        audience: "CUSTOMER",
        channel: "PUSH",
        bookingType: booking.bookingType,
        title: "Your checkout PIN is ready",
        // The PIN is deliberately not in the notification body: a lock-screen
        // preview is readable by whoever is holding the phone.
        body: "Open your booking to see the 4-digit PIN, and read it to your vendor if you are happy.",
      },
    });

    return tx.booking.findUniqueOrThrow({ where: { id: bookingId } });
  });
}

/** Burn the old PIN and issue a new one, e.g. after too many wrong tries. */
export async function reissuePin(bookingId: string, providerId: string, now = new Date()) {
  const booking = await loadProviderJob(bookingId, providerId);
  if (booking.status !== "COMPLETED") {
    throw new BookingError("There is no PIN to reissue.", "INVALID_TRANSITION", 409);
  }
  // Conditional on the count, so parallel requests cannot all slip under it.
  const reissued = await prisma.booking.updateMany({
    where: {
      id: bookingId,
      status: "COMPLETED",
      completionPinReissues: { lt: MAX_PIN_REISSUES },
    },
    data: {
      completionPin: formatPin(randomInt(0, 10_000)),
      completionPinIssuedAt: now,
      completionPinAttempts: 0,
      completionPinReissues: { increment: 1 },
    },
  });
  if (reissued.count === 0) {
    throw new BookingError(
      "This job has used all its new PINs. Ask the client to contact GLAMNET support so we can release the payment.",
      "INVALID_TRANSITION",
      429,
    );
  }
}

/**
 * The vendor types in the customer's PIN. A match captures the hold, pays the
 * vendor's connected account, and opens the 24-hour dispute window.
 */
export async function releaseWithPin(
  bookingId: string,
  providerId: string,
  pin: string,
  now = new Date(),
) {
  if (!isWellFormedPin(pin)) {
    throw new BookingError("Enter the 4-digit PIN.", "INVALID_TRANSITION", 422);
  }

  const booking = await loadProviderJob(bookingId, providerId);
  if (booking.status !== "COMPLETED" || !booking.completionPin) {
    throw new BookingError("This job is not waiting for a PIN.", "INVALID_TRANSITION", 409);
  }
  // Reserve the attempt before comparing, in one conditional write: reading
  // the count and writing it back later let parallel guesses all see the same
  // count and get far more than five tries between them.
  const reserved = await prisma.booking.updateMany({
    where: {
      id: bookingId,
      status: "COMPLETED",
      completionPinAttempts: { lt: MAX_PIN_ATTEMPTS },
    },
    data: { completionPinAttempts: { increment: 1 } },
  });
  if (reserved.count === 0) {
    throw new BookingError(
      "Too many wrong attempts. Issue a new PIN to the customer.",
      "INVALID_TRANSITION",
      429,
    );
  }

  if (!pinMatches(booking.completionPin, pin)) {
    const { completionPinAttempts: attempts } = await prisma.booking.findUniqueOrThrow({
      where: { id: bookingId },
      select: { completionPinAttempts: true },
    });
    const left = Math.max(0, MAX_PIN_ATTEMPTS - attempts);
    throw new BookingError(
      left > 0
        ? `That PIN is not right. ${left} ${left === 1 ? "try" : "tries"} left.`
        : "That PIN is not right, and that was the last try. Issue a new PIN.",
      "INVALID_TRANSITION",
      422,
    );
  }

  // The right PIN is not a guess: hand its reserved attempt back, so a retry
  // after a card problem below never locks the client out.
  await prisma.booking.update({
    where: { id: bookingId },
    data: { completionPinAttempts: { decrement: 1 } },
  });

  if (booking.paymentStatus === "AUTHORISATION_FAILED" || booking.paymentStatus === "PENDING_AUTHORISATION") {
    throw new BookingError(
      "The client's card isn't secured yet. We've asked them to update it; the PIN will work once they have.",
      "INVALID_TRANSITION",
      402,
    );
  }

  // A saved card the daily job hasn't held yet is held now, so the vendor
  // isn't kept waiting for it.
  if (booking.paymentStatus === "CARD_SAVED") {
    const held = await holdSavedCard(bookingId, now);
    if (!held) {
      throw new BookingError(
        "The client's card couldn't be charged. We've asked them to update it; the PIN will work once they have.",
        "INVALID_TRANSITION",
        402,
      );
    }
    Object.assign(booking, await prisma.booking.findUniqueOrThrow({ where: { id: bookingId } }));
  }

  // Money first, then the record: a booking must never say "released" for a
  // transfer that did not happen.
  let transferId = "";
  let payoutHeld = false;
  if (booking.paymentStatus === "AUTHORISED" && booking.paymentIntentId) {
    const provider = await prisma.provider.findUniqueOrThrow({ where: { id: providerId } });
    const gateway = paymentGateway();
    // An unverified vendor (or one without a working bank) still closes the
    // job and the client is still charged: only their share is kept back,
    // and paid the moment they're verified. See lib/server/held-payouts.ts.
    payoutHeld = mustHoldPayout(provider, gateway.mode);
    try {
      ({ transferId } = await gateway.captureAndTransfer({
        bookingId,
        paymentIntentId: booking.paymentIntentId,
        destinationAccountId: provider.stripeAccountId || `sim_acct_${providerId}`,
        payoutMinor: payoutHeld ? 0 : booking.providerPayoutMinor,
      }));
    } catch (error) {
      if (error instanceof PaymentError) {
        throw new BookingError(`Payment could not be released: ${error.message}`, "INVALID_TRANSITION", 502);
      }
      throw error;
    }
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.booking.update({
      where: { id: bookingId },
      data: {
        status: "PAYMENT_RELEASED",
        paymentStatus: booking.paymentStatus === "AUTHORISED" ? "ESCROW_RELEASED" : booking.paymentStatus,
        transferId,
        payoutHeld,
        escrowReleasedAt: now,
        disputeWindowClosesAt: disputeWindowClosesAt(now),
        // Single use: the code is spent the moment it matches.
        completionPin: "",
      },
    });
    await tx.bookingStatusEvent.create({
      data: {
        bookingId,
        fromStatus: "COMPLETED",
        toStatus: "PAYMENT_RELEASED",
        actor: "PROVIDER",
        note:
          booking.paymentStatus === "AUTHORISED"
            ? payoutHeld
              ? "PIN verified; client charged. Vendor's payout held until they're verified."
              : "PIN verified; escrow released to the vendor."
            : "PIN verified; no card hold was on file for this booking.",
      },
    });
    await tx.notification.create({
      data: {
        bookingId,
        audience: "CUSTOMER",
        channel: "PUSH",
        bookingType: booking.bookingType,
        title: "Appointment complete",
        body: "Payment has been released. You have 24 hours to raise a problem, and you can leave a review any time.",
      },
    });
    return updated;
  });
}

/**
 * File a service dispute. Allowed while the customer is still holding the PIN
 * (COMPLETED), and for 24 hours after release — never after. The same goes
 * for a cancellation fee, from the moment it was taken.
 */
export async function fileDispute(
  bookingId: string,
  customerId: string,
  reason: string,
  now = new Date(),
) {
  const booking = await prisma.booking.findUnique({ where: { id: bookingId } });
  if (!booking || booking.customerId !== customerId) {
    throw new BookingError("Booking not found.", "NOT_FOUND", 404);
  }

  // A late-cancellation or missed-appointment fee is disputable too, on
  // the same 24-hour clock ("I was there, the vendor wasn't").
  const allowed =
    (booking.status === "COMPLETED" && booking.settlementStatus === "OPEN") ||
    ((booking.status === "PAYMENT_RELEASED" || booking.status === "REVIEWED") &&
      canDispute(booking, now)) ||
    ((booking.status === "CANCELLED" || booking.status === "NO_SHOW") &&
      booking.cancellationFeeMinor > 0 &&
      canDispute(booking, now));
  if (!allowed) {
    throw new BookingError(
      "The dispute window for this booking has closed.",
      "INVALID_TRANSITION",
      409,
    );
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.booking.update({
      where: { id: bookingId },
      data: {
        status: "DISPUTED",
        settlementStatus: "DISPUTED",
        disputeReason: reason.trim(),
        disputedAt: now,
        completionPin: "",
      },
    });
    await tx.bookingStatusEvent.create({
      data: {
        bookingId,
        fromStatus: booking.status,
        toStatus: "DISPUTED",
        actor: "CUSTOMER",
        note: reason.trim().slice(0, 1_000),
      },
    });
    await tx.notification.create({
      data: {
        bookingId,
        audience: "ADMIN",
        channel: "IN_APP",
        bookingType: booking.bookingType,
        title: booking.cancellationFeeMinor > 0 ? "Cancellation fee disputed" : "Service dispute filed",
        body: reason.trim().slice(0, 300),
      },
    });
    return updated;
  });
}

/**
 * Close every booking whose dispute window has passed. Idempotent; run from
 * the daily cron and lazily before settlement figures are shown.
 */
export async function closeExpiredDisputeWindows(now = new Date()) {
  const result = await prisma.booking.updateMany({
    where: {
      settlementStatus: "OPEN",
      disputeWindowClosesAt: { lte: now },
    },
    data: { settlementStatus: "CLOSED_UNCONTESTABLE" },
  });
  return result.count;
}

/**
 * Release every completed job whose PIN was never entered, 24 hours after its
 * scheduled end (GLAMNET policy §4.3). A booking the customer has disputed is
 * no longer COMPLETED, so it is never picked up. The 24 hours was the
 * customer's window to dispute, so the booking closes uncontestable at once.
 *
 * Idempotent and safe to run often: each booking is claimed with a guarded
 * write after its money moves, and a payment that fails is left for the next
 * run. Run from the daily cron, and — so a release is never a day late
 * waiting for it — for one booking or one vendor whenever their pages are
 * opened (`scope`).
 */
export async function autoReleaseUnclaimedPayouts(
  now = new Date(),
  scope: { bookingId?: string; providerId?: string } = {},
) {
  const candidates = await prisma.booking.findMany({
    where: {
      ...(scope.bookingId ? { id: scope.bookingId } : {}),
      ...(scope.providerId ? { providerId: scope.providerId } : {}),
      status: "COMPLETED",
      settlementStatus: "OPEN",
      appointmentStartAt: { lte: new Date(now.getTime() - AUTO_RELEASE_HOURS * 60 * 60_000) },
    },
    orderBy: { appointmentStartAt: "asc" },
    take: 200,
  });
  let released = 0;
  let failed = 0;
  for (const candidate of candidates) {
    if (now.getTime() < autoReleaseAt(candidate).getTime()) continue;
    try {
      if (await autoRelease(candidate, now)) released += 1;
      else failed += 1;
    } catch (error) {
      failed += 1;
      console.error(`Automatic release failed for booking ${candidate.id}`, error);
    }
  }
  return { released, failed };
}

async function autoRelease(candidate: Booking, now: Date): Promise<boolean> {
  let booking = candidate;
  if (booking.paymentStatus === "CARD_SAVED") {
    if (!(await holdSavedCard(booking.id, now))) return false;
    booking = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
  }
  if (["NOT_STARTED", "PENDING_AUTHORISATION", "AUTHORISATION_FAILED"].includes(booking.paymentStatus)) {
    return false;
  }
  if (!booking.providerId) return false;

  // Money first, as with the PIN: a booking must never say "released" for a
  // transfer that did not happen. A PIN entered at the same moment captures
  // the same intent, which the gateway refuses the second time.
  let transferId = "";
  let payoutHeld = false;
  if (booking.paymentStatus === "AUTHORISED" && booking.paymentIntentId) {
    const provider = await prisma.provider.findUniqueOrThrow({ where: { id: booking.providerId } });
    const gateway = paymentGateway();
    payoutHeld = mustHoldPayout(provider, gateway.mode);
    ({ transferId } = await gateway.captureAndTransfer({
      bookingId: booking.id,
      paymentIntentId: booking.paymentIntentId,
      destinationAccountId: provider.stripeAccountId || `sim_acct_${booking.providerId}`,
      payoutMinor: payoutHeld ? 0 : booking.providerPayoutMinor,
    }));
  }

  return prisma.$transaction(async (tx) => {
    const claimed = await tx.booking.updateMany({
      where: { id: booking.id, status: "COMPLETED", settlementStatus: "OPEN" },
      data: {
        status: "PAYMENT_RELEASED",
        paymentStatus: booking.paymentStatus === "AUTHORISED" ? "ESCROW_RELEASED" : booking.paymentStatus,
        transferId,
        payoutHeld,
        escrowReleasedAt: now,
        // The customer's 24 hours to dispute ran before the release.
        disputeWindowClosesAt: now,
        settlementStatus: "CLOSED_UNCONTESTABLE",
        completionPin: "",
      },
    });
    if (claimed.count === 0) return false;
    await tx.bookingStatusEvent.create({
      data: {
        bookingId: booking.id,
        fromStatus: "COMPLETED",
        toStatus: "PAYMENT_RELEASED",
        actor: "SYSTEM",
        note: `PIN not entered and no dispute raised within ${AUTO_RELEASE_HOURS} hours of the scheduled end; payment released automatically${
          payoutHeld ? ". Vendor's payout held until they're verified." : "."
        }`,
      },
    });
    await tx.notification.createMany({
      data: [
        {
          bookingId: booking.id,
          audience: "CUSTOMER",
          channel: "PUSH",
          bookingType: booking.bookingType,
          title: "Payment released",
          body: `No problem was raised within ${AUTO_RELEASE_HOURS} hours of your appointment, so payment has been released to your vendor. You can still leave a review.`,
        },
        {
          bookingId: booking.id,
          audience: "PROVIDER",
          channel: "PUSH",
          bookingType: booking.bookingType,
          title: "Payment released",
          body: payoutHeld
            ? "Your client didn't enter their PIN, so payment was released automatically. Your share is held until you're verified."
            : "Your client didn't enter their PIN, so payment was released to you automatically.",
        },
      ],
    });
    return true;
  });
}

/** The page-view form: release what's due for one booking or vendor, never failing the page. */
export async function releaseDuePayoutsQuietly(scope: { bookingId?: string; providerId?: string }) {
  try {
    return (await autoReleaseUnclaimedPayouts(new Date(), scope)).released;
  } catch (error) {
    console.error("Automatic release on page view failed", error);
    return 0;
  }
}
