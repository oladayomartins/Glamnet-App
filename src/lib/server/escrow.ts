import { randomInt } from "node:crypto";
import type { Booking } from "@prisma/client";
import { prisma } from "./prisma";
import { BookingError } from "./booking-service";
import { HoldGoneError, isUnknownAccountError, paymentGateway, PaymentError } from "./payments";
import { voucherAppliedToBooking } from "./gift-vouchers";
import { holdGoneAtRelease, holdSavedCard } from "./payment-flow";
import { forgetForeignAccount, mustHoldPayout } from "./held-payouts";
import { CALENDAR_HOLDING_STATUSES } from "./schedules";
import { PAID_BOOKING } from "@/lib/domain/booking-payment";
import {
  AUTO_RELEASE_HOURS,
  autoReleaseAt,
  canDispute,
  canDisputeService,
  formatPin,
  isWellFormedPin,
  MAX_PIN_ATTEMPTS,
  MAX_PIN_REISSUES,
  pinMatches,
  MAX_DISPUTE_PHOTOS,
  MIN_DISPUTE_PHOTOS,
  REQUIRED_COMPLETION_PHOTOS,
  SERVICE_DISPUTE_HOURS,
} from "@/lib/domain/completion";
import { isTrustedImageUrl } from "@/lib/imagekit";
import { notifyIfRepeatWithholder } from "./pin-withholding";

/**
 * The escrow loop (Open Marketplace Directory §D, Flow 2): card hold at
 * checkout, three completion photos, a 4-digit PIN on the customer's screen,
 * and release on a match, which is final. A customer who is not happy keeps
 * the PIN and files a dispute with photos within 2 hours of the appointment's
 * end. A PIN never entered releases itself 24 hours after the scheduled end,
 * unless such a dispute is open (GLAMNET policy §4.3).
 *
 * Every step checks who is asking. The PIN in particular is only ever read by
 * the customer's own booking page — no vendor-facing query selects it.
 */

/**
 * Whether this customer already has a real, paid-for booking with this vendor.
 * An abandoned checkout doesn't make them a returning client.
 */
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
      ...PAID_BOOKING,
      ...(excludeBookingId ? { id: { not: excludeBookingId } } : {}),
    },
    select: { id: true },
  });
  return prior !== null;
}

/**
 * Payment states a completed job can be released from: a live hold (or a
 * gift voucher covering it all, which is recorded the same way), or a saved
 * card that is held at the moment of release.
 */
const RELEASABLE_PAYMENT_STATUSES = new Set(["AUTHORISED", "CARD_SAVED"]);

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
        title: "Job completed: your PIN is ready",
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
  // Nothing to release: no card was ever taken, or its hold has been let go
  // or refunded. Closing the job anyway would mark the vendor paid with no
  // money behind it.
  if (!RELEASABLE_PAYMENT_STATUSES.has(booking.paymentStatus)) {
    throw new BookingError(
      "There's no payment on this booking to release. Please contact GLAMNET support.",
      "INVALID_TRANSITION",
      409,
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

  // Claim the job before any money moves. One conditional write takes it
  // from COMPLETED, spending the PIN, so only one caller ever reaches the
  // gateway: a second tap of the PIN, the automatic release, or a dispute
  // filed at the same moment either wins this write or is turned away here.
  // Moving the money first and writing afterwards let a dispute filed during
  // the capture be overwritten with "released" — the client's complaint
  // erased with the money already on its way to the vendor.
  //
  // The money fields are still only written once the money has moved, so the
  // record never says a hold was captured or a transfer made that wasn't.
  // Giving the PIN is final: the booking closes as it releases, and the
  // client cannot dispute the service afterwards.
  const pinAtClaim = booking.completionPin;
  const claimed = await prisma.booking.updateMany({
    where: { id: bookingId, status: "COMPLETED", settlementStatus: "OPEN", completionPin: pinAtClaim },
    data: {
      status: "PAYMENT_RELEASED",
      escrowReleasedAt: now,
      settlementStatus: "CLOSED_UNCONTESTABLE",
      disputeWindowClosesAt: now,
      // Single use: the code is spent the moment it matches.
      completionPin: "",
    },
  });
  if (claimed.count === 0) {
    throw new BookingError(
      "This job changed a moment ago — it may already be released, or the client has raised a problem. Refresh to see where it stands.",
      "CONTENDED",
      409,
    );
  }

  let money: ReleasedMoney;
  try {
    money = await moveReleasedMoney(booking, providerId);
  } catch (error) {
    // Nothing moved: hand the job back as it was, PIN and all, so the
    // vendor can try again. Guarded, so a dispute filed meanwhile stands.
    await prisma.booking.updateMany({
      where: { id: bookingId, status: "PAYMENT_RELEASED", transferId: "", paymentStatus: booking.paymentStatus },
      data: {
        status: "COMPLETED",
        settlementStatus: "OPEN",
        escrowReleasedAt: null,
        disputeWindowClosesAt: null,
        completionPin: pinAtClaim,
      },
    });
    if (error instanceof HoldGoneError) {
      await holdGoneAtRelease(bookingId);
      throw new BookingError(
        "The client's card hold expired before payment. We've asked them to add a card; the PIN will work once they have.",
        "INVALID_TRANSITION",
        402,
      );
    }
    if (error instanceof PaymentError) {
      throw new BookingError(`Payment could not be released: ${error.message}`, "INVALID_TRANSITION", 502);
    }
    throw error;
  }

  return prisma.$transaction(async (tx) => {
    // Status is not touched here: the claim set it, and a dispute raised
    // since then must keep the booking DISPUTED.
    const updated = await tx.booking.update({
      where: { id: bookingId },
      data: { paymentStatus: money.paymentStatus, transferId: money.transferId, payoutHeld: money.payoutHeld },
    });
    await tx.bookingStatusEvent.create({
      data: {
        bookingId,
        fromStatus: "COMPLETED",
        toStatus: "PAYMENT_RELEASED",
        actor: "PROVIDER",
        note:
          booking.paymentStatus === "AUTHORISED"
            ? money.payoutHeld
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
        body: "Payment has been released to your vendor. Thank you — you can leave a review any time.",
      },
    });
    return updated;
  });
}

interface ReleasedMoney {
  paymentStatus: string;
  transferId: string;
  payoutHeld: boolean;
}

/**
 * Capture a claimed booking's hold and pay the vendor's share. Both gateway
 * calls carry a fixed per-booking idempotency key, so repeating this (see
 * {@link finishInterruptedReleases}) cannot charge or pay twice.
 */
async function moveReleasedMoney(
  booking: Pick<Booking, "id" | "paymentStatus" | "paymentIntentId" | "providerPayoutMinor">,
  providerId: string,
): Promise<ReleasedMoney> {
  if (booking.paymentStatus !== "AUTHORISED") {
    return { paymentStatus: booking.paymentStatus, transferId: "", payoutHeld: false };
  }
  // A gift voucher changes where the vendor's money comes from, not how much
  // it is. The customer paid GLAMNET when they bought the voucher, so that
  // part sits in the platform balance with no charge behind it — and a
  // transfer tied to a charge (source_transaction) may not exceed it, which
  // a voucher has made smaller than the payout, or removed entirely.
  //
  // So with any voucher on the booking the card is captured on its own and
  // the whole payout goes out of the balance, rather than splitting one
  // payout across two funding sources.
  const voucherMinor = await voucherAppliedToBooking(booking.id);
  if (!booking.paymentIntentId && voucherMinor <= 0) {
    return { paymentStatus: booking.paymentStatus, transferId: "", payoutHeld: false };
  }
  const provider = await prisma.provider.findUniqueOrThrow({ where: { id: providerId } });
  const gateway = paymentGateway();
  // A vendor without a working bank (or taken offline) still closes the
  // job and the client is still charged: only their share is kept back,
  // and paid the moment their bank can receive it. See lib/server/held-payouts.ts.
  const payoutHeld = mustHoldPayout(provider, gateway.mode);
  const destinationAccountId = provider.stripeAccountId || `sim_acct_${providerId}`;
  const release = async (payoutMinor: number) => {
    if (voucherMinor <= 0) {
      return gateway.captureAndTransfer({
        bookingId: booking.id,
        paymentIntentId: booking.paymentIntentId,
        destinationAccountId,
        payoutMinor,
      });
    }
    // Capture whatever the card was held for, paying nobody from it...
    if (booking.paymentIntentId) {
      await gateway.captureAndTransfer({
        bookingId: booking.id,
        paymentIntentId: booking.paymentIntentId,
        destinationAccountId,
        payoutMinor: 0,
      });
    }
    // ...then pay the vendor in full from the balance.
    return gateway.transferFromBalance({
      bookingId: booking.id,
      destinationAccountId,
      amountMinor: payoutMinor,
    });
  };
  try {
    const { transferId } = await release(payoutHeld ? 0 : booking.providerPayoutMinor);
    return { paymentStatus: "ESCROW_RELEASED", transferId, payoutHeld };
  } catch (error) {
    // The vendor's saved Stripe account isn't one of ours (made with test
    // keys, or since deleted), so the transfer can never land. Rather than
    // leave the job stuck, retried and refused every hour, keep their share
    // back as a held payout and ask them to link their bank again; it goes
    // out the moment they do. The capture replays under its idempotency key,
    // so the client is never charged twice.
    if (payoutHeld || !isUnknownAccountError(error)) throw error;
    await forgetForeignAccount(providerId, provider.stripeAccountId);
    const { transferId } = await release(0);
    return { paymentStatus: "ESCROW_RELEASED", transferId, payoutHeld: true };
  }
}

/** How long a claimed release may sit unfinished before it counts as interrupted. */
const INTERRUPTED_RELEASE_MINUTES = 10;

/**
 * Finish releases whose claim committed but whose capture never recorded —
 * the server stopped between the two, or the database write after a capture
 * failed. Without this the vendor would never be paid and the hold would
 * lapse. Safe to repeat: see {@link moveReleasedMoney}.
 */
export async function finishInterruptedReleases(
  now = new Date(),
  scope: { bookingId?: string; providerId?: string } = {},
) {
  const stuck = await prisma.booking.findMany({
    where: {
      ...(scope.bookingId ? { id: scope.bookingId } : {}),
      ...(scope.providerId ? { providerId: scope.providerId } : {}),
      status: { in: ["PAYMENT_RELEASED", "REVIEWED"] },
      paymentStatus: "AUTHORISED",
      paymentIntentId: { not: "" },
      transferId: "",
      providerId: { not: null },
      escrowReleasedAt: { not: null, lt: new Date(now.getTime() - INTERRUPTED_RELEASE_MINUTES * 60_000) },
    },
    take: 50,
  });
  let finished = 0;
  for (const booking of stuck) {
    try {
      const money = await moveReleasedMoney(booking, booking.providerId!);
      await prisma.booking.updateMany({
        where: { id: booking.id, paymentStatus: "AUTHORISED", transferId: "" },
        data: { paymentStatus: money.paymentStatus, transferId: money.transferId, payoutHeld: money.payoutHeld },
      });
      finished += 1;
    } catch (error) {
      if (error instanceof HoldGoneError) {
        // Nothing was taken: put the job back to waiting for payment. The PIN
        // was spent by the claim, so the vendor issues a new one, or the
        // automatic release pays them once the customer's new card is in.
        await prisma.booking.updateMany({
          where: { id: booking.id, status: { in: ["PAYMENT_RELEASED", "REVIEWED"] }, paymentStatus: "AUTHORISED", transferId: "" },
          data: { status: "COMPLETED", settlementStatus: "OPEN", escrowReleasedAt: null, disputeWindowClosesAt: null },
        });
        await holdGoneAtRelease(booking.id);
        continue;
      }
      console.error(`Could not finish the interrupted release of booking ${booking.id}`, error);
    }
  }
  return finished;
}

/**
 * File a dispute.
 *
 * About the service: only while the customer is still holding the PIN (the
 * job is COMPLETED) and within {@link SERVICE_DISPUTE_HOURS} hours of the
 * appointment's end, and only with at least one photo of what went wrong.
 * Giving the PIN is final, so there is no service dispute after it.
 *
 * About a cancellation or missed-appointment fee: for 24 hours after it was
 * taken ("I was there, the vendor wasn't"). Photos are welcome, not required.
 *
 * Bookings released before the PIN became final keep the 24-hour window they
 * were released with; a dispute about them needs photos too.
 */
export async function fileDispute(
  bookingId: string,
  customerId: string,
  reason: string,
  photos: { url: string; fileId: string }[] = [],
  now = new Date(),
) {
  const booking = await prisma.booking.findUnique({ where: { id: bookingId } });
  if (!booking || booking.customerId !== customerId) {
    throw new BookingError("Booking not found.", "NOT_FOUND", 404);
  }

  const aboutFee =
    (booking.status === "CANCELLED" || booking.status === "NO_SHOW") && booking.cancellationFeeMinor > 0;
  const allowed = aboutFee
    ? canDispute(booking, now)
    : canDisputeService(booking, now) ||
      ((booking.status === "PAYMENT_RELEASED" || booking.status === "REVIEWED") && canDispute(booking, now));
  if (!allowed) {
    throw new BookingError(
      booking.status === "PAYMENT_RELEASED" || booking.status === "REVIEWED"
        ? "You gave your PIN, which confirmed the service was done, so this booking can't be disputed."
        : booking.status === "COMPLETED"
          ? `Problems have to be reported within ${SERVICE_DISPUTE_HOURS} hours of the appointment's end, and that time has passed.`
          : "The dispute window for this booking has closed.",
      "INVALID_TRANSITION",
      409,
    );
  }

  if (photos.length > MAX_DISPUTE_PHOTOS) {
    throw new BookingError(`Attach up to ${MAX_DISPUTE_PHOTOS} photos.`, "INVALID_TRANSITION", 422);
  }
  if (!aboutFee && photos.length < MIN_DISPUTE_PHOTOS) {
    throw new BookingError(
      "Add at least one clear, unedited photo showing what went wrong.",
      "INVALID_TRANSITION",
      422,
    );
  }
  // Only our own media library: a customer's link is shown to the vendor's
  // reviewers, so an arbitrary URL could be a tracker.
  if (photos.some((photo) => !isTrustedImageUrl(photo.url))) {
    throw new BookingError("Upload the photos here rather than linking to them.", "INVALID_TRANSITION", 422);
  }

  return prisma.$transaction(async (tx) => {
    // Guarded on what was just read: a PIN entered a moment ago closes the
    // booking, and a dispute must not reopen it.
    const claimed = await tx.booking.updateMany({
      where: { id: bookingId, status: booking.status, settlementStatus: booking.settlementStatus },
      data: {
        status: "DISPUTED",
        settlementStatus: "DISPUTED",
        disputeReason: reason.trim(),
        disputedAt: now,
        completionPin: "",
      },
    });
    if (claimed.count === 0) {
      throw new BookingError(
        "This booking changed a moment ago — your PIN may just have been entered. Refresh to see where it stands.",
        "CONTENDED",
        409,
      );
    }
    if (photos.length > 0) {
      await tx.bookingDisputePhoto.createMany({
        data: photos.map((photo, position) => ({
          bookingId,
          url: photo.url,
          fileId: photo.fileId,
          position,
        })),
      });
    }
    await tx.bookingStatusEvent.create({
      data: {
        bookingId,
        fromStatus: booking.status,
        toStatus: "DISPUTED",
        actor: "CUSTOMER",
        note: `${reason.trim().slice(0, 1_000)}${photos.length > 0 ? ` (${photos.length} photo${photos.length === 1 ? "" : "s"} attached)` : ""}`,
      },
    });
    await tx.notification.createMany({
      data: [
        {
          bookingId,
          audience: "ADMIN",
          channel: "IN_APP",
          bookingType: booking.bookingType,
          title: aboutFee ? "Cancellation fee disputed" : "Service dispute filed",
          body: reason.trim().slice(0, 300),
        },
        // Both sides hear that the money is now frozen while GLAMNET looks
        // at it: the customer that their report arrived, the vendor why their
        // payout hasn't come and that nobody will be paid until it's ruled on.
        {
          bookingId,
          audience: "CUSTOMER",
          channel: "PUSH",
          bookingType: booking.bookingType,
          title: "We've received your report",
          body: aboutFee
            ? "The fee is on hold while the GLAMNET team looks into it. We'll let you know the outcome."
            : "Your payment stays held, and isn't released to the vendor, while the GLAMNET team looks into it.",
        },
        ...(booking.providerId
          ? [
              {
                bookingId,
                audience: "PROVIDER",
                providerId: booking.providerId,
                channel: "PUSH",
                bookingType: booking.bookingType,
                title: aboutFee ? "A client disputed the cancellation fee" : "A client reported a problem with a job",
                body: "The payment is on hold while the GLAMNET team reviews it. We may contact you for your side.",
              },
            ]
          : []),
      ],
    });
    return tx.booking.findUniqueOrThrow({ where: { id: bookingId } });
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
  // Any release a crash left half-done is finished first.
  await finishInterruptedReleases(now, scope);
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
  if (!RELEASABLE_PAYMENT_STATUSES.has(booking.paymentStatus)) return false;
  if (!booking.providerId) return false;

  // Claimed before any money moves, as with the PIN (see releaseWithPin): a
  // PIN entered or a dispute raised at the same moment either wins this
  // write or is turned away, so the gateway is only ever asked once and a
  // dispute can never be overwritten with "released". The money fields are
  // written only once the money has moved.
  const pinAtClaim = booking.completionPin;
  const claimed = await prisma.booking.updateMany({
    where: { id: booking.id, status: "COMPLETED", settlementStatus: "OPEN" },
    data: {
      status: "PAYMENT_RELEASED",
      escrowReleasedAt: now,
      // The customer's time to dispute ran out before the release.
      disputeWindowClosesAt: now,
      settlementStatus: "CLOSED_UNCONTESTABLE",
      completionPin: "",
    },
  });
  if (claimed.count === 0) return false;

  let money: ReleasedMoney;
  try {
    money = await moveReleasedMoney(booking, booking.providerId);
  } catch (error) {
    await prisma.booking.updateMany({
      where: { id: booking.id, status: "PAYMENT_RELEASED", transferId: "", paymentStatus: booking.paymentStatus },
      data: {
        status: "COMPLETED",
        escrowReleasedAt: null,
        disputeWindowClosesAt: null,
        settlementStatus: "OPEN",
        completionPin: pinAtClaim,
      },
    });
    if (error instanceof HoldGoneError) {
      // Not a failure to retry hourly: it waits on the customer's new card.
      await holdGoneAtRelease(booking.id);
      return false;
    }
    throw error;
  }
  const { payoutHeld } = money;

  return prisma.$transaction(async (tx) => {
    await tx.booking.update({
      where: { id: booking.id },
      data: { paymentStatus: money.paymentStatus, transferId: money.transferId, payoutHeld },
    });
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
          body: "You didn't give your PIN or report a problem, so payment has been released to your vendor. You can still leave a review.",
        },
        {
          bookingId: booking.id,
          audience: "PROVIDER",
          channel: "PUSH",
          bookingType: booking.bookingType,
          title: "Payment released",
          body: payoutHeld
            ? "Your client didn't enter their PIN, so payment was released automatically. Your share is held until your bank is linked."
            : "Your client didn't enter their PIN, so payment was released to you automatically.",
        },
      ],
    });
    await notifyIfRepeatWithholder(tx, booking, now);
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
