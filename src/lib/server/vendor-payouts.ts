import type { Booking, Provider, VendorPayout } from "@prisma/client";
import { prisma } from "./prisma";
import { paymentGateway, PaymentError, type VendorAccountState } from "./payments";
import { sendEmails } from "./email";
import { voucherAppliedToBooking } from "./gift-vouchers";
import { disputedAmountsOf, vendorShareOfRefund } from "@/lib/domain/payment-rules";
import { heldTooLong, holdbackMinor, payoutBlocker, HELD_FUNDS_ALERT_DAYS } from "@/lib/domain/vendor-payouts";
import { formatMoney } from "@/lib/domain/pricing";

/**
 * Payouts to vendors' banks, and the guardrails around them.
 *
 * GLAMNET is responsible for any vendor balance that goes negative, so a
 * vendor's money stays in their Stripe balance, where a refund or chargeback
 * can take it back, until a refund is unlikely:
 *
 *   1. Every vendor account is on manual payouts. GLAMNET pays out booking by
 *      booking, once the job is settled and the refund window has closed
 *      (domain/vendor-payouts.ts).
 *   2. Refunds and chargebacks take the vendor's share back by reversing
 *      their transfer (recoverVendorShare, called from the Stripe webhooks
 *      and the admin refund).
 *   3. Every vendor account debits a negative balance from their bank, and
 *      GLAMNET is alerted whenever a balance is below zero.
 *   4. The checks in payoutBlocker run immediately before every payout.
 *
 * The money on a booking is whatever its transfers still leave with the
 * vendor, read from Stripe, so a reversal is always accounted for. Each
 * payout is recorded as PENDING before Stripe is asked and keyed on that
 * record, so a run that stops halfway, or two runs at once, never pay twice.
 */

type PayoutBooking = Booking & { provider: Provider | null; vendorPayouts: VendorPayout[] };

export interface PayoutRunResult {
  paid: number;
  paidMinor: number;
  held: number;
  failed: number;
  settled: number;
}

/**
 * Put a vendor's account on manual payouts with bank debits, and record when
 * Stripe confirms all three guardrail settings (GLAMNET responsible for
 * losses included). Returns whether they are confirmed. Never throws: a
 * vendor whose controls can't be confirmed simply isn't paid out yet.
 */
export async function ensurePayoutControls(providerId: string, now = new Date()): Promise<boolean> {
  const provider = await prisma.provider.findUnique({ where: { id: providerId } });
  if (!provider?.stripeAccountId) return false;
  try {
    const controls = await paymentGateway().applyPayoutControls(provider.stripeAccountId);
    const confirmed = controls.manualPayouts && controls.debitNegativeBalances && controls.lossesOnPlatform;
    if (!confirmed) {
      console.error(`[payouts] vendor ${providerId}: Stripe reports payout controls`, controls);
    }
    await prisma.provider.update({ where: { id: providerId }, data: { payoutControlsAt: confirmed ? now : null } });
    return confirmed;
  } catch (error) {
    console.error(`[payouts] could not set payout controls for vendor ${providerId}`, error);
    return false;
  }
}

/** What the booking's transfers still leave with the vendor, read from Stripe. */
async function transferredNetMinor(booking: Pick<Booking, "transferId" | "reviewTipTransferId">): Promise<number> {
  const gateway = paymentGateway();
  let net = 0;
  for (const transferId of [booking.transferId, booking.reviewTipTransferId]) {
    if (transferId) net += await gateway.transferNet(transferId);
  }
  return net;
}

const paidSoFar = (rows: VendorPayout[]) =>
  rows.filter((row) => row.status === "PAID" || row.status === "PENDING").reduce((sum, row) => sum + row.amountMinor, 0);

/**
 * Pay out every booking whose money is due, and alert on any that has waited
 * too long. Run daily. One booking's failure never stops the rest.
 */
export async function payOutDueBookings(now = new Date()): Promise<PayoutRunResult> {
  const result: PayoutRunResult = { paid: 0, paidMinor: 0, held: 0, failed: 0, settled: 0 };
  if (paymentGateway().mode !== "stripe") return result;

  const bookings = await prisma.booking.findMany({
    where: {
      providerId: { not: null },
      vendorPayoutSettledAt: null,
      OR: [{ transferId: { not: "" } }, { reviewTipTransferId: { not: "" } }],
    },
    include: { provider: true, vendorPayouts: { orderBy: { sequence: "asc" } } },
    orderBy: { bookingCreatedAt: "asc" },
    take: 500,
  });

  // One read of each vendor's account per run, kept up to date as it pays.
  const vendors = new Map<string, VendorAccountState & { controlsConfirmed: boolean }>();
  for (const booking of bookings) {
    try {
      const outcome = await payOutBooking(booking, now, vendors);
      if (outcome.kind === "paid") {
        result.paid += 1;
        result.paidMinor += outcome.amountMinor;
      } else if (outcome.kind === "held") result.held += 1;
      else if (outcome.kind === "failed") result.failed += 1;
      else if (outcome.kind === "settled") result.settled += 1;
      // Money still waiting this close to Stripe's 90-day limit needs a person.
      if ((outcome.kind === "held" || outcome.kind === "failed") && heldTooLong(booking, now) && !booking.payoutAgeAlertedAt) {
        await alertHeldTooLong(booking, now);
      }
    } catch (error) {
      result.failed += 1;
      console.error(`[payouts] booking ${booking.id}`, error);
    }
  }
  return result;
}

export type Outcome =
  | { kind: "paid"; amountMinor: number }
  | { kind: "held"; reason: string }
  | { kind: "failed"; reason: string }
  | { kind: "settled" }
  | { kind: "nothing" };

interface Override {
  actorEmail: string;
  note: string;
}

/**
 * Pay out what one booking still owes its vendor, if the checks allow it.
 * `override` is a staff decision to pay without the checks: it is recorded
 * on the payout, and still pays only what hasn't been paid.
 */
async function payOutBooking(
  booking: PayoutBooking,
  now: Date,
  vendors: Map<string, VendorAccountState & { controlsConfirmed: boolean }>,
  override?: Override,
): Promise<Outcome> {
  const provider = booking.provider;
  if (!provider?.stripeAccountId) return { kind: "held", reason: "The vendor has no Stripe account." };
  const gateway = paymentGateway();

  // A payout recorded but never confirmed (the run stopped): send it again
  // under the same key, so Stripe answers with the original if it went.
  const pending = booking.vendorPayouts.find((row) => row.status === "PENDING");
  if (pending) return sendPayout(booking, provider, pending, now, vendors);

  const owedMinor = (await transferredNetMinor(booking)) - paidSoFar(booking.vendorPayouts);
  if (owedMinor <= 0) {
    // Check 5: already paid. Settled for good once nothing can still change.
    const final = payoutBlocker({
      booking,
      amountMinor: 0,
      holdbackMinor: 0,
      vendor: { availableMinor: 0, pendingMinor: 0, payoutsEnabled: true, underReview: false, paysToCard: false, controlsConfirmed: true },
      now,
    });
    if (final !== null) return { kind: "nothing" };
    await prisma.booking.update({ where: { id: booking.id }, data: { vendorPayoutSettledAt: now, payoutHoldReason: "" } });
    return { kind: "settled" };
  }

  let vendor = vendors.get(provider.id);
  if (!vendor) {
    const controlsConfirmed = provider.payoutControlsAt ? true : await ensurePayoutControls(provider.id, now);
    vendor = { ...(await gateway.vendorAccountState(provider.stripeAccountId)), controlsConfirmed };
    vendors.set(provider.id, vendor);
  }

  const blocker = override
    ? null
    : payoutBlocker({
        booking,
        amountMinor: owedMinor,
        holdbackMinor: holdbackMinor(owedMinor, provider.createdAt, now),
        vendor,
        now,
      });
  if (blocker) {
    if (booking.payoutHoldReason !== blocker) {
      await prisma.booking.update({ where: { id: booking.id }, data: { payoutHoldReason: blocker } });
    }
    return { kind: "held", reason: blocker };
  }

  let row: VendorPayout;
  try {
    row = await prisma.vendorPayout.create({
      data: {
        bookingId: booking.id,
        providerId: provider.id,
        sequence: booking.vendorPayouts.length,
        amountMinor: owedMinor,
        approvedBy: override?.actorEmail ?? "",
        approvalNote: override?.note ?? "",
      },
    });
  } catch {
    // Another run recorded this payout first.
    return { kind: "nothing" };
  }
  return sendPayout(booking, provider, row, now, vendors);
}

async function sendPayout(
  booking: PayoutBooking,
  provider: Provider,
  row: VendorPayout,
  now: Date,
  vendors: Map<string, VendorAccountState & { controlsConfirmed: boolean }>,
): Promise<Outcome> {
  let payoutId: string;
  try {
    ({ payoutId } = await paymentGateway().createVendorPayout({
      accountId: provider.stripeAccountId,
      bookingId: booking.id,
      amountMinor: row.amountMinor,
      idempotencyKey: `vendor-payout-${row.id}`,
    }));
  } catch (error) {
    // Stripe answered no: nothing was paid, so the row stops counting and
    // the next run decides afresh. Anything else (a timeout) may have gone
    // through, so the row stays PENDING and is retried under its key.
    if (!(error instanceof PaymentError)) throw error;
    const reason = `Stripe refused the payout: ${error.message}`;
    await prisma.$transaction([
      prisma.vendorPayout.update({ where: { id: row.id }, data: { status: "FAILED", failureReason: error.message.slice(0, 500) } }),
      prisma.booking.update({ where: { id: booking.id }, data: { payoutHoldReason: reason.slice(0, 500) } }),
    ]);
    return { kind: "failed", reason };
  }

  const paidAfter = paidSoFar(booking.vendorPayouts.filter((existing) => existing.id !== row.id)) + row.amountMinor;
  await prisma.$transaction([
    prisma.vendorPayout.update({ where: { id: row.id }, data: { status: "PAID", stripePayoutId: payoutId, paidAt: now } }),
    prisma.booking.update({
      where: { id: booking.id },
      data: { vendorPaidOutMinor: paidAfter, payoutHoldReason: "" },
    }),
    prisma.bookingStatusEvent.create({
      data: {
        bookingId: booking.id,
        fromStatus: booking.status,
        toStatus: booking.status,
        actor: row.approvedBy ? "ADMIN" : "SYSTEM",
        note: `${formatMoney(row.amountMinor)} paid out to the vendor's bank (${payoutId})${
          row.approvedBy ? `, approved by ${row.approvedBy} without the usual checks: ${row.approvalNote}` : ""
        }.`.slice(0, 1_000),
      },
    }),
  ]);
  const vendor = vendors.get(provider.id);
  if (vendor) vendor.availableMinor -= row.amountMinor;
  return { kind: "paid", amountMinor: row.amountMinor };
}

/**
 * A staff override: pay out what a booking owes its vendor now, without the
 * pre-payout checks. Who approved it and why are kept on the payout and in
 * the booking's history. Still pays only what hasn't been paid.
 */
export async function payOutBookingNow(bookingId: string, override: Override, now = new Date()): Promise<Outcome> {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: { provider: true, vendorPayouts: { orderBy: { sequence: "asc" } } },
  });
  if (!booking) return { kind: "held", reason: "Booking not found." };
  return payOutBooking(booking, now, new Map(), override);
}

// --- Taking money back -----------------------------------------------------

/**
 * Take the vendor's share of money GLAMNET has given back (a refund made in
 * the Stripe dashboard) or lost (a chargeback) back from the vendor.
 *
 * `lostMinor` is what left GLAMNET on the booking's charge; the vendor bears
 * the same share of it as their share of the charge (vendorShareOfRefund).
 * Their transfer is reversed, which comes out of their Stripe balance — and,
 * if it was already paid out, leaves it negative for Stripe to debit from
 * their bank. A payout still held is just reduced. Returns what was taken
 * back.
 */
export async function recoverVendorShare(
  bookingId: string,
  input: { lostMinor: number; idempotencyKey: string; reason: string; tip?: boolean },
): Promise<number> {
  const booking = await prisma.booking.findUnique({ where: { id: bookingId } });
  if (!booking?.providerId || input.lostMinor <= 0) return 0;

  let shareMinor: number;
  let transferId: string;
  if (input.tip) {
    // A tip went to the vendor in full, so all of what's lost is theirs.
    shareMinor = Math.min(input.lostMinor, booking.reviewTipMinor);
    transferId = booking.reviewTipTransferId;
  } else {
    const { chargeMinor, payoutMinor } = disputedAmountsOf(booking, await voucherAppliedToBooking(booking.id));
    shareMinor = vendorShareOfRefund({ refundMinor: input.lostMinor, chargeMinor, payoutMinor });
    transferId = booking.transferId;
  }
  if (shareMinor <= 0) return 0;

  if (!input.tip && booking.payoutHeld) {
    // Not transferred yet: the held payout simply pays less.
    await prisma.booking.update({
      where: { id: booking.id },
      data: {
        clawbackMinor: { increment: shareMinor },
        events: {
          create: {
            fromStatus: booking.status,
            toStatus: booking.status,
            actor: "STRIPE",
            note: `${formatMoney(shareMinor)} kept back from the vendor's held payout: ${input.reason}`,
          },
        },
      },
    });
    return shareMinor;
  }
  if (!transferId) return 0;

  const amountMinor = Math.min(shareMinor, await paymentGateway().transferNet(transferId));
  if (amountMinor <= 0) return 0;
  const { reversalId } = await paymentGateway().reverseTransfer({
    bookingId: booking.id,
    transferId,
    amountMinor,
    idempotencyKey: input.idempotencyKey,
  });
  await prisma.$transaction([
    prisma.booking.update({
      where: { id: booking.id },
      data: {
        // A tip isn't part of the payout clawbackMinor is taken from.
        ...(input.tip ? {} : { clawbackMinor: { increment: amountMinor }, transferReversalId: reversalId }),
        events: {
          create: {
            fromStatus: booking.status,
            toStatus: booking.status,
            actor: "STRIPE",
            note: `${formatMoney(amountMinor)} taken back from the vendor (${reversalId}): ${input.reason}`.slice(0, 1_000),
          },
        },
      },
    }),
    prisma.notification.create({
      data: {
        bookingId: booking.id,
        audience: "PROVIDER",
        providerId: booking.providerId,
        channel: "PUSH",
        bookingType: booking.bookingType,
        title: "A payout was adjusted",
        body: `${formatMoney(amountMinor)} was taken back from a payout: ${input.reason}`.slice(0, 500),
      },
    }),
  ]);
  return amountMinor;
}

// --- Alerts ----------------------------------------------------------------

function adminAddresses(): string[] {
  return (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

/** Tell the GLAMNET team, by email and in the logs. Never throws. */
async function alertGlamnet(subject: string, body: string): Promise<void> {
  console.error(`[payouts] ${subject}: ${body}`);
  const to = adminAddresses();
  if (to.length === 0) return;
  const escaped = body.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  await sendEmails(
    to.map((address) => ({ to: address, subject: `GLAMNET payouts: ${subject}`, text: body, html: `<p>${escaped}</p>` })),
  ).catch((error) => console.error("[payouts] alert email failed", error));
}

async function alertHeldTooLong(booking: PayoutBooking, now: Date) {
  const reason = booking.payoutHoldReason || "unknown";
  const body = `Booking ${booking.id}: the vendor's money has been held for ${HELD_FUNDS_ALERT_DAYS} days or more. Stripe can't hold UK funds past 90 days. Held because: ${reason}`;
  await prisma.$transaction([
    prisma.booking.update({ where: { id: booking.id }, data: { payoutAgeAlertedAt: now } }),
    prisma.notification.create({
      data: {
        bookingId: booking.id,
        audience: "ADMIN",
        channel: "IN_APP",
        bookingType: booking.bookingType,
        title: "Vendor payout held near Stripe's 90-day limit",
        body: body.slice(0, 500),
      },
    }),
  ]);
  await alertGlamnet("payout held near the 90-day limit", body);
}

/**
 * Guardrail 3's alert: look at every vendor's Stripe balance and tell
 * GLAMNET about any below zero — Stripe reserves the same amount from
 * GLAMNET's own balance until the vendor's bank debit succeeds. Alerts once
 * per shortfall. Also sets the payout controls on any vendor still missing
 * them (an account made before the guardrails). Run hourly.
 */
export async function checkVendorBalances(now = new Date()): Promise<{ checked: number; negative: number }> {
  const gateway = paymentGateway();
  if (gateway.mode !== "stripe") return { checked: 0, negative: 0 };
  const vendors = await prisma.provider.findMany({
    where: { stripeAccountId: { not: "" } },
    select: { id: true, name: true, stripeAccountId: true, payoutControlsAt: true, negativeBalanceAlertedAt: true },
  });
  let checked = 0;
  let negative = 0;
  for (const vendor of vendors) {
    if (vendor.stripeAccountId.startsWith("sim_")) continue;
    try {
      if (!vendor.payoutControlsAt) await ensurePayoutControls(vendor.id, now);
      const state = await gateway.vendorAccountState(vendor.stripeAccountId);
      checked += 1;
      const shortfall = Math.min(state.availableMinor, 0) + Math.min(state.pendingMinor, 0);
      if (shortfall < 0) {
        negative += 1;
        if (!vendor.negativeBalanceAlertedAt) {
          await prisma.provider.update({ where: { id: vendor.id }, data: { negativeBalanceAlertedAt: now } });
          await alertGlamnet(
            `${vendor.name}'s balance is negative`,
            `${vendor.name} (vendor ${vendor.id}, Stripe ${vendor.stripeAccountId}) has a Stripe balance of ${formatMoney(shortfall)}. Stripe will try to debit their bank and reserves the same amount from GLAMNET's balance meanwhile. Their payouts are paused until it is back above zero.`,
          );
        }
      } else if (vendor.negativeBalanceAlertedAt) {
        await prisma.provider.update({ where: { id: vendor.id }, data: { negativeBalanceAlertedAt: null } });
      }
    } catch (error) {
      console.error(`[payouts] balance check failed for vendor ${vendor.id}`, error);
    }
  }
  return { checked, negative };
}
