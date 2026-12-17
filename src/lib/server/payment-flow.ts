import type { Booking } from "@prisma/client";
import { prisma } from "./prisma";
import { paymentGateway, PaymentError } from "./payments";
import { BookingError, servedCustomer, settlementFields } from "./booking-service";
import { loadCandidates } from "./schedules";
import { deliverBookingConfirmedEmail, deliverBookingNotice, deliverBroadcastEmails, formatAppointment } from "./notifications";
import { selectBroadcastTargets } from "@/lib/domain/matching";
import { addMinutes } from "@/lib/domain/availability";
import { BROADCAST_ACCEPTANCE_WINDOW_MINUTES } from "@/lib/domain/constants";
import { decideCommission, type BookingSource } from "@/lib/domain/settlement";
import { ratesForBooking } from "./fee-config";
import {
  chargeMinorOf,
  HOLD_LEAD_DAYS,
  holdIsDue,
  klarnaHoldAvailable,
  needsSavedCard,
  UNSECURED_CANCEL_HOURS,
} from "@/lib/domain/payment-rules";
import { formatMoney } from "@/lib/domain/pricing";
import { voucherAppliedToBooking } from "./gift-vouchers";

/**
 * Taking the customer's card, for every kind of booking.
 *
 * One path for the storefront checkout and the broadcast (/book, /search)
 * checkout alike:
 *
 *   start   → a hold now (PaymentIntent, manual capture), or — for a booking
 *             more than five days off — a saved card (SetupIntent), because
 *             Stripe drops an uncaptured hold after about seven days.
 *   secure  → once Stripe says the hold (or saved card) is in place: a
 *             storefront booking confirms, a broadcast booking goes out to
 *             vendors. Nothing is broadcast before the card is secured.
 *   daily   → saved cards due a hold get one off-session; a card that fails
 *             asks the customer for another; a booking still unpaid a day
 *             before is cancelled; abandoned checkouts and unanswered
 *             broadcasts let go of their holds.
 *
 * "Secured" is always confirmed with Stripe — by the browser calling back,
 * or by a webhook if the browser never does — never taken on a page's word.
 */

/** Payment states in which the card is in place (held now, or saved for later). */
export const SECURED = ["AUTHORISED", "CARD_SAVED"] as const;

/** Statuses in which a booking still needs its money in place. */
const LIVE_STATUSES = ["REQUESTED", "BROADCAST", "ACCEPTED", "CONFIRMED", "ADDRESS_UNLOCKED", "PROVIDER_EN_ROUTE", "ARRIVED", "IN_PROGRESS", "COMPLETED"];

export type PaymentStep =
  | { kind: "secured" }
  | {
      kind: "card";
      mode: "payment" | "setup";
      clientSecret: string;
      /** Which form this is: a card (held or saved) or a Klarna-only hold. */
      method: "card" | "klarna";
      /**
       * The booking is too far off for a card hold but close enough for a
       * Klarna one, so the customer may switch between the two.
       */
      klarnaAvailable: boolean;
    };

/** What the customer chose to pay with, when there is a choice. */
export interface PaymentChoice {
  method?: "card" | "klarna";
}

/**
 * Ask Stripe for what this booking's checkout needs: a hold or a saved card.
 * Returns the client secret for Stripe Elements, or "secured" when nothing is
 * left for the customer to do (the simulated gateway).
 */
export async function startPayment(
  bookingId: string,
  now = new Date(),
  choice: PaymentChoice = {},
): Promise<PaymentStep> {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: { customer: true, provider: { select: { name: true } } },
  });
  if (!booking) throw new BookingError("Booking not found.", "NOT_FOUND", 404);
  if ((SECURED as readonly string[]).includes(booking.paymentStatus)) return { kind: "secured" };

  // What a gift voucher has already covered. It lives in VoucherRedemption
  // rather than on the booking, so it is read once here and carried into
  // every amount below.
  const voucherMinor = await voucherAppliedToBooking(bookingId);
  const chargeMinor = chargeMinorOf({ ...booking, voucherMinor });

  // Covered in full: there is nothing for Stripe to hold, and it could not
  // hold £0 anyway. The customer paid when the voucher was bought, so the
  // booking is already as secured as it will ever be — the vendor's payout
  // comes from the platform balance at release (see escrow.ts).
  if (voucherMinor > 0 && chargeMinor === 0) {
    await securePayment(bookingId, { paymentStatus: "AUTHORISED" }, now);
    return { kind: "secured" };
  }

  const gateway = paymentGateway();
  const attempt = booking.holdAttempts;
  const description = `GLAMNET — ${booking.provider?.name ?? "booking"}`;
  const klarnaAvailable = klarnaHoldAvailable(booking.appointmentStartAt, now);
  if (choice.method === "klarna" && !klarnaAvailable && needsSavedCard(booking.appointmentStartAt, now)) {
    throw new BookingError(
      "Klarna can only be used for appointments in the next 25 days. Please use a card.",
      "INVALID_TRANSITION",
      409,
    );
  }

  // Switching between the card form and Klarna leaves the other one's
  // unconfirmed hold behind; let it go rather than leave it open.
  if (choice.method && booking.paymentIntentId && booking.paymentStatus === "PENDING_AUTHORISATION") {
    await gateway.void(booking.paymentIntentId).catch((error) => {
      console.error("[payments] could not release the unused hold", bookingId, error);
    });
  }

  try {
    // A far-off booking paid with Klarna: hold it now, as Klarna's hold
    // outlasts the wait, instead of saving a card to hold later.
    if (choice.method === "klarna" && klarnaAvailable) {
      const hold = await gateway.authorise({
        bookingId,
        amountMinor: chargeMinor,
        customerEmail: booking.customer.email,
        description,
        attempt,
        klarnaOnly: true,
      });
      await prisma.booking.update({
        where: { id: bookingId },
        data: {
          paymentIntentId: hold.paymentIntentId,
          setupIntentId: "",
          paymentStatus: "PENDING_AUTHORISATION",
          holdMethod: "klarna",
          holdAttempts: attempt + 1,
        },
      });
      if (hold.state === "AUTHORISED") {
        await securePayment(bookingId, { paymentStatus: "AUTHORISED" }, now);
        return { kind: "secured" };
      }
      return { kind: "card", mode: "payment", method: "klarna", clientSecret: hold.clientSecret ?? "", klarnaAvailable };
    }

    if (needsSavedCard(booking.appointmentStartAt, now)) {
      const stripeCustomerId = await gateway.ensureCustomer({
        customerId: booking.customerId,
        email: booking.customer.email,
        name: booking.customer.name,
        existingId: booking.customer.stripeCustomerId,
      });
      if (stripeCustomerId !== booking.customer.stripeCustomerId) {
        await prisma.customer.update({ where: { id: booking.customerId }, data: { stripeCustomerId } });
      }
      const saved = await gateway.saveCard({ bookingId, stripeCustomerId, attempt });
      await prisma.booking.update({
        where: { id: bookingId },
        data: {
          setupIntentId: saved.setupIntentId,
          paymentIntentId: "",
          paymentStatus: "PENDING_AUTHORISATION",
          holdMethod: "card",
          holdAttempts: attempt + 1,
        },
      });
      if (saved.state === "SAVED") {
        await securePayment(bookingId, { paymentStatus: "CARD_SAVED", paymentMethodId: saved.paymentMethodId }, now);
        return { kind: "secured" };
      }
      return { kind: "card", mode: "setup", method: "card", clientSecret: saved.clientSecret ?? "", klarnaAvailable };
    }

    const hold = await gateway.authorise({
      bookingId,
      amountMinor: chargeMinor,
      customerEmail: booking.customer.email,
      description,
      attempt,
    });
    await prisma.booking.update({
      where: { id: bookingId },
      data: {
        paymentIntentId: hold.paymentIntentId,
        setupIntentId: "",
        paymentStatus: "PENDING_AUTHORISATION",
        // Klarna may still be picked in this form, but card is the shorter
        // hold, so reschedules are judged on it.
        holdMethod: "card",
        holdAttempts: attempt + 1,
      },
    });
    if (hold.state === "AUTHORISED") {
      await securePayment(bookingId, { paymentStatus: "AUTHORISED" }, now);
      return { kind: "secured" };
    }
    return { kind: "card", mode: "payment", method: "card", clientSecret: hold.clientSecret ?? "", klarnaAvailable: false };
  } catch (error) {
    if (error instanceof PaymentError) {
      throw new BookingError(`We couldn't start the card payment: ${error.message}`, "INVALID_TRANSITION", 502);
    }
    throw error;
  }
}

/**
 * The customer's browser says Stripe has the card. Check with Stripe, and if
 * it's so, secure the booking. Safe to call twice (and alongside a webhook).
 */
export async function confirmPayment(bookingId: string, customerId: string, now = new Date()) {
  const booking = await prisma.booking.findUnique({ where: { id: bookingId } });
  if (!booking || booking.customerId !== customerId) {
    throw new BookingError("Booking not found.", "NOT_FOUND", 404);
  }
  if ((SECURED as readonly string[]).includes(booking.paymentStatus)) {
    // Secured, but the send to vendors failed after the payment committed
    // (dispatch runs outside that transaction). Without this retry the
    // request sat at REQUESTED with a live hold and was never sent anywhere.
    // dispatchBroadcast claims the booking first, so a repeat is harmless.
    if (booking.status === "REQUESTED") {
      await dispatchBroadcast(bookingId, now);
      return (await prisma.booking.findUnique({ where: { id: bookingId } })) ?? booking;
    }
    return booking;
  }
  if (booking.paymentStatus !== "PENDING_AUTHORISATION" && booking.paymentStatus !== "AUTHORISATION_FAILED") {
    throw new BookingError("This booking has no card payment to confirm.", "INVALID_TRANSITION", 409);
  }

  const gateway = paymentGateway();
  if (booking.paymentIntentId) {
    const state = await gateway.authorisationState(booking.paymentIntentId);
    if (state !== "AUTHORISED") {
      throw new BookingError("Your card has not been authorised yet. Please try again.", "INVALID_TRANSITION", 402);
    }
    return securePayment(bookingId, { paymentStatus: "AUTHORISED" }, now);
  }
  if (booking.setupIntentId) {
    const saved = await gateway.savedCardState(booking.setupIntentId);
    if (saved.state !== "SAVED") {
      throw new BookingError("Your card has not been saved yet. Please try again.", "INVALID_TRANSITION", 402);
    }
    return securePayment(bookingId, { paymentStatus: "CARD_SAVED", paymentMethodId: saved.paymentMethodId }, now);
  }
  throw new BookingError("This booking has no card payment to confirm.", "INVALID_TRANSITION", 409);
}

/**
 * The customer puts in a card again: after a hold failed or lapsed, or to
 * finish a checkout they left. Starts a fresh hold (or saved card).
 */
export async function retryPayment(
  bookingId: string,
  customerId: string,
  now = new Date(),
  choice: PaymentChoice = {},
) {
  const booking = await prisma.booking.findUnique({ where: { id: bookingId } });
  if (!booking || booking.customerId !== customerId) {
    throw new BookingError("Booking not found.", "NOT_FOUND", 404);
  }
  // A finished job takes a card only when its hold was found gone at release
  // (holdGoneAtRelease): the work is done and still has to be paid for.
  const finishedAwaitingCard = booking.status === "COMPLETED" && booking.paymentStatus === "AUTHORISATION_FAILED";
  if (!LIVE_STATUSES.includes(booking.status) || (booking.status === "COMPLETED" && !finishedAwaitingCard)) {
    throw new BookingError("This booking can no longer take a card.", "INVALID_TRANSITION", 409);
  }
  if (booking.paymentStatus !== "AUTHORISATION_FAILED" && booking.paymentStatus !== "PENDING_AUTHORISATION") {
    throw new BookingError("Your card is already in place for this booking.", "INVALID_TRANSITION", 409);
  }
  return startPayment(bookingId, now, choice);
}

/**
 * Record that the card is in place, and move the booking on: a storefront
 * booking confirms; a broadcast booking goes out to vendors; a booking that
 * was waiting for a replacement card simply carries on.
 *
 * Guarded on the payment status, so a webhook and the browser arriving at the
 * same moment secure it once.
 */
export async function securePayment(
  bookingId: string,
  update: { paymentStatus: "AUTHORISED" | "CARD_SAVED"; paymentMethodId?: string; paymentIntentId?: string },
  now = new Date(),
): Promise<Booking> {
  const result = await prisma.$transaction(async (tx) => {
    const claimed = await tx.booking.updateMany({
      where: { id: bookingId, paymentStatus: { in: ["PENDING_AUTHORISATION", "AUTHORISATION_FAILED", "CARD_SAVED"] } },
      data: {
        paymentStatus: update.paymentStatus,
        paymentFailureReason: "",
        ...(update.paymentMethodId ? { paymentMethodId: update.paymentMethodId } : {}),
        ...(update.paymentIntentId ? { paymentIntentId: update.paymentIntentId } : {}),
        ...(update.paymentStatus === "AUTHORISED" ? { holdAuthorisedAt: now } : {}),
      },
    });
    const booking = await tx.booking.findUniqueOrThrow({ where: { id: bookingId } });
    if (claimed.count === 0) return { booking, broadcast: false };

    // A storefront booking holds the vendor's slot at ACCEPTED until its card
    // is in place, and confirms here.
    if (booking.status === "ACCEPTED" && booking.source !== "BROADCAST") {
      await tx.booking.update({ where: { id: bookingId }, data: { status: "CONFIRMED" } });
      await tx.bookingStatusEvent.create({
        data: {
          bookingId,
          fromStatus: "ACCEPTED",
          toStatus: "CONFIRMED",
          actor: "SYSTEM",
          note:
            update.paymentStatus === "CARD_SAVED"
              ? "Card saved; it will be held nearer the date."
              : booking.holdMethod === "klarna"
                ? "Klarna hold in place."
                : "Card hold in place.",
        },
      });
      await tx.notification.createMany({
        data: [
          {
            bookingId,
            audience: "CUSTOMER",
            channel: "PUSH",
            bookingType: booking.bookingType,
            title: "Booking confirmed",
            body:
              update.paymentStatus === "CARD_SAVED"
                ? "Your card is saved. We'll hold the amount a few days before, and nothing is taken until your appointment is finished."
                : booking.holdMethod === "klarna"
                  ? "Klarna has approved your payment. Nothing is taken until your appointment is finished."
                  : "Your card hold is in place. Nothing is taken until your appointment is finished.",
          },
          {
            bookingId,
            audience: "PROVIDER",
            providerId: booking.providerId,
            channel: "PUSH",
            bookingType: booking.bookingType,
            title: "New booking from your storefront",
            body: "A client has booked you and their payment is in place.",
          },
        ],
      });
      return {
        booking: await tx.booking.findUniqueOrThrow({ where: { id: bookingId } }),
        broadcast: false,
        confirmed: true,
      };
    }

    return { booking, broadcast: booking.status === "REQUESTED", confirmed: false };
  });

  if (result.broadcast) await dispatchBroadcast(bookingId, now);
  if (result.confirmed) await emailStorefrontConfirmation(bookingId, update.paymentStatus);
  return result.booking;
}

/**
 * The marketplace booking's receipt, for both sides: the customer is told
 * how their money is held and released, the vendor that they have a new,
 * paid-for booking. Push alone missed anyone without notifications on.
 * Never throws: the booking is confirmed either way.
 */
async function emailStorefrontConfirmation(bookingId: string, paymentStatus: "AUTHORISED" | "CARD_SAVED") {
  try {
    const booking = await prisma.booking.findUniqueOrThrow({
      where: { id: bookingId },
      include: {
        items: { select: { name: true } },
        customer: { select: { name: true, email: true } },
        provider: { select: { name: true, email: true } },
      },
    });
    const vendorName = booking.provider?.name ?? "Your vendor";
    const serviceNames = booking.items.map((item) => item.name);
    const paymentNote =
      paymentStatus === "CARD_SAVED"
        ? "Your card is saved, not charged. We'll place a hold on it a few days before your appointment."
        : booking.holdMethod === "klarna"
          ? "Klarna has approved your payment, and GLAMNET holds it for you."
          : undefined;
    await Promise.all([
      deliverBookingConfirmedEmail({
        bookingId,
        customerName: booking.customer.name.split(/\s+/)[0] || booking.customer.name,
        customerEmail: booking.customer.email,
        providerName: vendorName,
        isEmergency: booking.bookingType === "EMERGENCY",
        serviceNames,
        appointmentStartAt: booking.appointmentStartAt,
        sector: booking.sector,
        totalInvoicePriceMinor: booking.totalInvoicePriceMinor,
        paymentNote,
      }),
      booking.provider
        ? deliverBookingNotice({
            to: booking.provider.email,
            name: booking.provider.name.split(/\s+/)[0] || booking.provider.name,
            bookingId,
            path: `/bookings/${bookingId}`,
            subject: `New GLAMNET booking — ${formatAppointment(booking.appointmentStartAt)}`,
            heading: "You have a new booking",
            lead: "A client has booked you and their payment is secured with GLAMNET. When the job is done, mark it complete with your photos and ask the client for their 4-digit PIN to release your payout.",
            facts: [
              ["Service", serviceNames.join(", ")],
              ["When", formatAppointment(booking.appointmentStartAt)],
              ["You'll earn", formatMoney(booking.providerEarningsMinor)],
            ],
            cta: "View booking",
          })
        : Promise.resolve(),
    ]);
  } catch (error) {
    console.error("[payments] confirmation emails failed", bookingId, error);
  }
}

/**
 * Send a paid-for request to the top eligible vendors. The vendor list is
 * worked out again now: calendars move between checkout and payment. If
 * nobody can come any more, the hold is let go and the customer told.
 */
export async function dispatchBroadcast(bookingId: string, now = new Date()) {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: { items: true, hub: true },
  });
  if (!booking || booking.status !== "REQUESTED") return;

  const candidates = await loadCandidates(booking.hub, booking.appointmentStartAt, booking.reservedUntilAt);
  const eligible = selectBroadcastTargets(candidates, {
    sector: booking.hub.sector,
    requiredServiceIds: booking.items.filter((item) => item.kind === "SERVICE").map((item) => item.serviceId),
    appointmentStartAt: booking.appointmentStartAt,
    serviceDurationMinutes: booking.serviceDurationMinutes,
  }).map((match) => match.providerId);

  if (eligible.length === 0) {
    await endUnpaidBooking(booking, "EXPIRED", "Nobody was free by the time the card was in place.", {
      title: "Nobody's free for that time now",
      body: "The slot went while you were paying. Your card hold has been released — please pick another time.",
    });
    return;
  }

  // Dual commission: each invited vendor is quoted what *they* would earn,
  // under the rates the booking was made with.
  const served = await servedCustomer(booking.customerId, eligible);
  const rates = await ratesForBooking(booking.feeConfigId);
  const price = {
    totalMinor: booking.totalInvoicePriceMinor,
    subtotalMinor: booking.subtotalMinor,
    emergencySurchargeMinor: booking.emergencySurchargeMinor,
    otherSurchargesMinor: booking.otherSurchargesMinor,
    trustFeeMinor: booking.trustFeeMinor,
  };
  const expiresAt = addMinutes(now, BROADCAST_ACCEPTANCE_WINDOW_MINUTES);
  const isEmergency = booking.bookingType === "EMERGENCY";
  const thresholdHours = Math.round(booking.thresholdMinutesUsed / 60);

  const sent = await prisma.$transaction(async (tx) => {
    const claimed = await tx.booking.updateMany({
      where: { id: bookingId, status: "REQUESTED" },
      data: { status: "BROADCAST" },
    });
    if (claimed.count === 0) return false;
    await tx.bookingBroadcast.createMany({
      data: eligible.map((providerId) => {
        const quoted = settlementFields(
          price,
          decideCommission({ source: "BROADCAST" as BookingSource, hasPriorBooking: served.has(providerId) }, rates),
        );
        return {
          bookingId,
          providerId,
          expiresAt,
          earningsMinor: quoted.providerEarningsMinor,
          emergencyEarningsMinor: quoted.providerEmergencyEarningsMinor,
        };
      }),
    });
    await tx.bookingStatusEvent.create({
      data: {
        bookingId,
        fromStatus: "REQUESTED",
        toStatus: "BROADCAST",
        actor: "SYSTEM",
        note: `Card in place; broadcast to ${eligible.length} provider(s).`,
      },
    });
    // Spec §11: the EMERGENCY tag must appear consistently in every channel.
    await tx.notification.createMany({
      data: eligible.map((providerId) => ({
        bookingId,
        providerId,
        audience: "PROVIDER",
        channel: "PUSH",
        bookingType: booking.bookingType,
        title: isEmergency ? "EMERGENCY BOOKING REQUEST" : "New booking request",
        body: isEmergency
          ? `A customer needs a beauty service within the next ${thresholdHours} hours.`
          : `New request in sector ${booking.sector}.`,
      })),
    });
    return true;
  });

  if (sent) {
    await deliverBroadcastEmails({
      bookingId,
      providerIds: eligible,
      isEmergency,
      serviceNames: booking.items.map((item) => item.name),
      appointmentStartAt: booking.appointmentStartAt,
      sector: booking.sector,
      providerEarningsMinor: booking.providerEarningsMinor,
    });
  }
}

/**
 * Close a booking that can't go ahead for want of payment (or of a vendor),
 * letting go of any hold. Guarded, so it runs once.
 */
async function endUnpaidBooking(
  booking: Booking,
  to: "EXPIRED" | "CANCELLED",
  note: string,
  tell: { title: string; body: string },
) {
  const ended = await prisma.$transaction(async (tx) => {
    const claimed = await tx.booking.updateMany({
      where: { id: booking.id, status: booking.status },
      data: { status: to, ...(to === "CANCELLED" ? { cancelledReason: note } : {}) },
    });
    if (claimed.count === 0) return false;
    await tx.bookingStatusEvent.create({
      data: { bookingId: booking.id, fromStatus: booking.status, toStatus: to, actor: "SYSTEM", note },
    });
    await tx.bookingBroadcast.updateMany({
      where: { bookingId: booking.id, status: "PENDING" },
      data: { status: "EXPIRED" },
    });
    await tx.notification.create({
      data: {
        bookingId: booking.id,
        audience: "CUSTOMER",
        channel: "PUSH",
        bookingType: booking.bookingType,
        title: tell.title,
        body: tell.body,
      },
    });
    if (booking.providerId) {
      await tx.notification.create({
        data: {
          bookingId: booking.id,
          audience: "PROVIDER",
          providerId: booking.providerId,
          channel: "PUSH",
          bookingType: booking.bookingType,
          title: "Booking cancelled",
          body: "The client's card couldn't be secured, so this booking has been cancelled and your time freed.",
        },
      });
    }
    return true;
  });
  if (ended) await releaseHold(booking);
  return ended;
}

/** Let go of an uncaptured hold. Never throws: an unreleased hold lapses anyway. */
async function releaseHold(booking: Booking) {
  if (["ESCROW_RELEASED", "REFUNDED", "PARTIALLY_REFUNDED", "VOIDED"].includes(booking.paymentStatus)) return;
  if (booking.paymentIntentId && ["AUTHORISED", "PENDING_AUTHORISATION"].includes(booking.paymentStatus)) {
    try {
      await paymentGateway().void(booking.paymentIntentId);
    } catch (error) {
      console.error("[payments] could not release hold", booking.id, error);
    }
  }
  if (booking.paymentStatus !== "NOT_STARTED") {
    await prisma.booking.update({ where: { id: booking.id }, data: { paymentStatus: "VOIDED" } });
  }
}

/**
 * Hold a saved card now, without the customer present. Used by the daily job
 * for bookings coming up, and at release if that job hasn't reached it yet.
 * Returns whether the hold is in place.
 */
export async function holdSavedCard(bookingId: string, now = new Date()): Promise<boolean> {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: { customer: true, provider: { select: { name: true } } },
  });
  if (!booking) return false;
  if (booking.paymentStatus === "AUTHORISED") return true;
  if (booking.paymentStatus !== "CARD_SAVED" || !booking.paymentMethodId) return false;

  const voucherMinor = await voucherAppliedToBooking(bookingId);
  const chargeMinor = chargeMinorOf({ ...booking, voucherMinor });
  // A voucher claimed after the card was saved can cover the whole thing;
  // there is then no hold to take and nothing for Stripe to authorise.
  if (voucherMinor > 0 && chargeMinor === 0) {
    await securePayment(bookingId, { paymentStatus: "AUTHORISED" }, now);
    return true;
  }

  const attempt = booking.holdAttempts;
  const hold = await paymentGateway().authoriseSaved({
    bookingId,
    amountMinor: chargeMinor,
    stripeCustomerId: booking.customer.stripeCustomerId,
    paymentMethodId: booking.paymentMethodId,
    description: `GLAMNET — ${booking.provider?.name ?? "booking"}`,
    attempt,
  });

  if (hold.state === "AUTHORISED") {
    await prisma.booking.update({
      where: { id: bookingId },
      data: {
        paymentIntentId: hold.paymentIntentId,
        paymentStatus: "AUTHORISED",
        holdAuthorisedAt: now,
        holdAttempts: attempt + 1,
        paymentFailureReason: "",
      },
    });
    await prisma.bookingStatusEvent.create({
      data: { bookingId, fromStatus: booking.status, toStatus: booking.status, actor: "SYSTEM", note: "Saved card held for the appointment." },
    });
    // The hold shows on the customer's bank app as a pending payment days
    // after they booked; say what it is before they wonder.
    await prisma.notification.create({
      data: {
        bookingId,
        audience: "CUSTOMER",
        channel: "PUSH",
        bookingType: booking.bookingType,
        title: "Your appointment's payment is now held",
        body: `We've placed a hold of ${formatMoney(chargeMinor)} on your saved card. It's only taken once your appointment is done and you're happy.`,
      },
    });
    return true;
  }

  await markHoldFailed(
    { ...booking, paymentIntentId: hold.paymentIntentId || booking.paymentIntentId, holdAttempts: attempt + 1 },
    hold.state === "PENDING_AUTHORISATION"
      ? "Your bank wants you to approve this payment."
      : hold.failureReason || "Your card was declined.",
  );
  return false;
}

/**
 * The card can't be held (declined, needs the customer, or the hold lapsed).
 * Ask the customer for another card; the booking stays in place for now.
 */
export async function markHoldFailed(
  booking: Booking & { customer?: { name: string; email: string } | null },
  reason: string,
) {
  const claimed = await prisma.booking.updateMany({
    where: { id: booking.id, paymentStatus: { in: ["CARD_SAVED", "AUTHORISED", "PENDING_AUTHORISATION"] } },
    data: {
      paymentStatus: "AUTHORISATION_FAILED",
      paymentFailureReason: reason.slice(0, 300),
      paymentIntentId: booking.paymentIntentId,
      holdAttempts: booking.holdAttempts,
    },
  });
  if (claimed.count === 0) return;

  await prisma.notification.create({
    data: {
      bookingId: booking.id,
      audience: "CUSTOMER",
      channel: "PUSH",
      bookingType: booking.bookingType,
      title: "Your card needs attention",
      body: "We couldn't hold the payment for your appointment. Open your booking to add a card, or it will be cancelled the day before.",
    },
  });
  const customer = booking.customer ?? (await prisma.customer.findUnique({ where: { id: booking.customerId } }));
  if (customer) {
    await deliverBookingNotice({
      to: customer.email,
      name: customer.name.split(/\s+/)[0] || customer.name,
      bookingId: booking.id,
      subject: "Action needed: your GLAMNET booking",
      heading: "Your card needs attention",
      lead: `We couldn't hold the payment for your appointment (${reason.replace(/[.\s]+$/, "")}). Add a card so your booking goes ahead — if we can't secure it, it will be cancelled the day before.`,
      facts: [
        ["Appointment", formatAppointment(booking.appointmentStartAt)],
        ["Amount", formatMoney(chargeMinorOf(booking))],
      ],
      cta: "Update my card",
    });
  }
}

/**
 * A finished job's card hold turned out to be gone when its payment was
 * released (Stripe drops a hold after about seven days). The job is done, so
 * nothing is cancelled: the customer is asked to add a card, which places a
 * fresh hold, and the PIN or the automatic release then works as normal. The
 * team is told too, since a customer who never does leaves a vendor unpaid.
 *
 * Guarded on the payment still reading AUTHORISED, so a second caller (the
 * hourly release finding the same thing) changes and notifies nothing.
 */
export async function holdGoneAtRelease(bookingId: string): Promise<void> {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: { customer: true, provider: { select: { name: true } } },
  });
  if (!booking) return;
  const claimed = await prisma.booking.updateMany({
    where: { id: bookingId, paymentStatus: "AUTHORISED" },
    data: {
      paymentStatus: "AUTHORISATION_FAILED",
      paymentFailureReason: "The hold on your card expired before the payment was released.",
    },
  });
  if (claimed.count === 0) return;

  await prisma.$transaction([
    prisma.bookingStatusEvent.create({
      data: {
        bookingId,
        fromStatus: booking.status,
        toStatus: booking.status,
        actor: "SYSTEM",
        note: "Card hold had expired when payment was released; customer asked to add a card.",
      },
    }),
    prisma.notification.createMany({
      data: [
        {
          bookingId,
          audience: "CUSTOMER",
          channel: "PUSH",
          bookingType: booking.bookingType,
          title: "Please add a card to pay for your appointment",
          body: "The hold on your card expired before your payment went through. Open your booking to add a card.",
        },
        {
          bookingId,
          audience: "PROVIDER",
          channel: "PUSH",
          bookingType: booking.bookingType,
          title: "Waiting on your client's card",
          body: "Your client's card hold expired before payment was released. We've asked them to add a card; you'll be paid once they do.",
        },
        {
          bookingId,
          audience: "ADMIN",
          channel: "IN_APP",
          bookingType: booking.bookingType,
          title: "Card hold expired on a finished job",
          body: `${formatMoney(chargeMinorOf(booking))} for ${booking.provider?.name ?? "a vendor"} couldn't be taken: the hold had expired. The customer has been asked to add a card. Follow up if they don't.`,
        },
      ],
    }),
  ]);

  await deliverBookingNotice({
    to: booking.customer.email,
    name: booking.customer.name.split(/\s+/)[0] || booking.customer.name,
    bookingId,
    subject: "Action needed: pay for your GLAMNET appointment",
    heading: "Please add a card",
    lead: "The hold on your card expired before the payment for your appointment went through, so nothing has been charged yet. Add a card so your vendor can be paid.",
    facts: [
      ["Appointment", formatAppointment(booking.appointmentStartAt)],
      ["Amount", formatMoney(chargeMinorOf(booking))],
    ],
    cta: "Add a card",
  }).catch((error) => console.error(`holdGoneAtRelease: email for booking ${bookingId}`, error));
}

/**
 * Stripe says a hold was cancelled. If it was ours to cancel we already know;
 * if it lapsed (Stripe's seven days) on a booking still going ahead, ask the
 * customer for their card again.
 */
export async function onHoldCancelled(paymentIntentId: string) {
  const booking = await prisma.booking.findFirst({ where: { paymentIntentId } });
  if (!booking || booking.paymentStatus !== "AUTHORISED") return;
  if (!LIVE_STATUSES.includes(booking.status) || booking.status === "COMPLETED") return;
  await markHoldFailed(booking, "The hold on your card expired before the appointment.");
}

/**
 * The daily payment sweep. Each step is independent and idempotent, so a
 * missed or repeated run does no harm.
 */
export async function runPaymentSweep(now = new Date()) {
  const results = { held: 0, failed: 0, cancelled: 0, abandoned: 0, unanswered: 0 };

  // 1. Saved cards due their hold.
  // Filtered and ordered in the query: taking 200 of every saved card and
  // filtering afterwards could leave the ones actually due off every run
  // once there were enough far-off bookings.
  const due = await prisma.booking.findMany({
    where: {
      paymentStatus: "CARD_SAVED",
      status: { in: LIVE_STATUSES },
      appointmentStartAt: { lte: addMinutes(now, HOLD_LEAD_DAYS * 24 * 60) },
    },
    select: { id: true, appointmentStartAt: true },
    orderBy: { appointmentStartAt: "asc" },
    take: 200,
  });
  for (const booking of due.filter((row) => holdIsDue(row.appointmentStartAt, now))) {
    try {
      if (await holdSavedCard(booking.id, now)) results.held += 1;
      else results.failed += 1;
    } catch (error) {
      results.failed += 1;
      console.error("[payments] saved-card hold failed", booking.id, error);
    }
  }

  // 2. Still no card in place a day before: cancel, freeing the vendor.
  const unsecured = await prisma.booking.findMany({
    where: {
      paymentStatus: { in: ["AUTHORISATION_FAILED"] },
      status: { in: ["BROADCAST", "ACCEPTED", "CONFIRMED", "ADDRESS_UNLOCKED"] },
      appointmentStartAt: { lte: addMinutes(now, UNSECURED_CANCEL_HOURS * 60) },
    },
    include: { customer: true, provider: { select: { name: true, email: true } } },
    take: 200,
  });
  for (const booking of unsecured) {
    const ended = await endUnpaidBooking(booking, "CANCELLED", "Card could not be secured before the appointment.", {
      title: "Booking cancelled",
      body: "We couldn't secure a card for this appointment, so it has been cancelled. Nothing was charged.",
    });
    if (!ended) continue;
    results.cancelled += 1;
    const facts: Array<[string, string]> = [["Appointment", formatAppointment(booking.appointmentStartAt)]];
    await deliverBookingNotice({
      to: booking.customer.email,
      name: booking.customer.name.split(/\s+/)[0] || booking.customer.name,
      bookingId: booking.id,
      subject: "Your GLAMNET booking has been cancelled",
      heading: "Booking cancelled",
      lead: "We couldn't secure a card for this appointment, so it has been cancelled. Nothing was charged — you're welcome to book again.",
      facts,
      cta: "View booking",
    });
    if (booking.provider) {
      await deliverBookingNotice({
        to: booking.provider.email,
        name: booking.provider.name.split(/\s+/)[0] || booking.provider.name,
        bookingId: booking.id,
        path: "/provider",
        subject: "A GLAMNET booking has been cancelled",
        heading: "Booking cancelled",
        lead: "The client's card couldn't be secured, so this booking has been cancelled and your time is free again. Please don't travel to it.",
        facts,
        cta: "Open my dashboard",
      });
    }
  }

  // 3. Broadcast checkouts left before the card step: nothing was sent, but
  //    any half-made hold is let go.
  const abandoned = await prisma.booking.findMany({
    where: {
      status: "REQUESTED",
      paymentStatus: { in: ["NOT_STARTED", "PENDING_AUTHORISATION"] },
      bookingCreatedAt: { lt: addMinutes(now, -60) },
    },
    take: 200,
  });
  for (const booking of abandoned) {
    const ended = await endUnpaidBooking(booking, "EXPIRED", "Checkout not completed.", {
      title: "Booking not completed",
      body: "Your card wasn't added, so this request wasn't sent. Nothing was charged.",
    });
    if (ended) results.abandoned += 1;
  }

  results.unanswered = await expireUnansweredBroadcasts(now);
  return results;
}

/**
 * Broadcasts that no invited vendor can still accept: each one lapsed or
 * was declined. The customer's hold is released straight away rather than
 * left on their card for a week. Run on each poll of the searching screen,
 * by the daily sweep, and when a vendor declines.
 */
export async function expireUnansweredBroadcasts(now = new Date(), bookingId?: string) {
  const stale = await prisma.booking.findMany({
    where: {
      ...(bookingId ? { id: bookingId } : {}),
      status: "BROADCAST",
      providerId: null,
      broadcasts: {
        every: { OR: [{ expiresAt: { lt: now } }, { status: { not: "PENDING" } }] },
        some: {},
      },
    },
    take: 200,
  });
  let count = 0;
  for (const booking of stale) {
    const ended = await endUnpaidBooking(booking, "EXPIRED", "No vendor accepted in time.", {
      title: "Nobody could take this one",
      body: "No vendor accepted in time, so your card hold has been released. Try another time — nothing was charged.",
    });
    if (ended) count += 1;
  }
  return count;
}

/**
 * A vendor turns a broadcast down. The request leaves their inbox, and it
 * counts against their acceptance rate just as letting it lapse would. If
 * they were the last invited vendor who could still say yes, the search ends
 * now instead of making the customer wait out the timer.
 *
 * Declining twice is harmless; declining a request that has already been
 * taken, lapsed or ended is refused.
 */
export async function declineBroadcast(bookingId: string, providerId: string, now = new Date()) {
  const declined = await prisma.bookingBroadcast.updateMany({
    where: { bookingId, providerId, status: "PENDING", expiresAt: { gt: now } },
    data: { status: "DECLINED", respondedAt: now },
  });

  if (declined.count === 0) {
    const invite = await prisma.bookingBroadcast.findUnique({
      where: { bookingId_providerId: { bookingId, providerId } },
      select: { status: true },
    });
    if (!invite) {
      throw new BookingError("This request was not offered to you.", "NOT_INVITED", 403);
    }
    if (invite.status === "DECLINED") return;
    throw new BookingError("This request is no longer open.", "INVALID_TRANSITION", 409);
  }

  await expireUnansweredBroadcasts(now, bookingId);
}
