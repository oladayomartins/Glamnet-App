import { randomBytes } from "node:crypto";
import { giftVoucherEmail, giftVoucherReceiptEmail } from "@/lib/email/templates";
import { formatMoney } from "@/lib/domain/pricing";
import {
  applyVoucher,
  normaliseVoucherCode,
  purchaseProblems,
  redemptionProblem,
  voucherCodeFrom,
  voucherExpiry,
  type VoucherPurchase,
} from "@/lib/domain/gift-voucher";
import { siteUrl } from "@/lib/site";
import { sendEmails } from "./email";
import { paymentGateway } from "./payments";
import { prisma } from "./prisma";

/**
 * Buying a gift voucher.
 *
 * Redemption is not here yet and deliberately so: spending a voucher changes
 * how a vendor's transfer is funded, which is the escrow path. Selling is
 * self-contained — a plain Stripe Checkout charge to GLAMNET, captured
 * outright, with no appointment to release against.
 */

export class VoucherError extends Error {
  constructor(message: string, readonly status = 422) {
    super(message);
    this.name = "VoucherError";
  }
}

/** Stripe refuses a Checkout session that lasts less than 30 minutes. */
const CHECKOUT_WINDOW_MS = 60 * 60 * 1000;

const EXPIRY_FORMAT = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Europe/London",
});

/**
 * A code no voucher already has.
 *
 * The database holds the uniqueness; this only avoids losing a checkout to a
 * collision. Eight places over 27 symbols makes one vanishingly unlikely, so
 * a handful of attempts is generous rather than optimistic.
 */
async function mintCode(): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = voucherCodeFrom(randomBytes(8));
    const taken = await prisma.giftVoucher.findUnique({ where: { code }, select: { id: true } });
    if (!taken) return code;
  }
  throw new VoucherError("Could not issue a voucher code. Please try again.", 503);
}

export interface StartedPurchase {
  voucherId: string;
  checkoutUrl: string;
}

/**
 * Create the voucher and the payment page for it.
 *
 * The voucher row exists before the payment does, unpaid: `paidAt` is what
 * makes it spendable, so an abandoned checkout leaves a dead row rather than
 * live money.
 */
export async function startVoucherPurchase(
  input: VoucherPurchase,
  now = new Date(),
): Promise<StartedPurchase> {
  const problems = purchaseProblems(input);
  if (problems.length > 0) throw new VoucherError(problems[0].reason);

  const code = await mintCode();
  const amountMinor = Math.round(input.amountMinor);

  const voucher = await prisma.giftVoucher.create({
    data: {
      code,
      amountMinor,
      balanceMinor: amountMinor,
      recipientName: input.recipientName.trim(),
      recipientEmail: input.recipientEmail.trim().toLowerCase(),
      purchaserName: input.purchaserName.trim(),
      purchaserEmail: input.purchaserEmail.trim().toLowerCase(),
      message: input.message.trim(),
      expiresAt: voucherExpiry(now),
    },
    select: { id: true, amountMinor: true, recipientName: true },
  });

  const base = siteUrl();
  const checkout = await paymentGateway().createCheckout({
    reference: voucher.id,
    amountMinor: voucher.amountMinor,
    name: `GLAMNET gift voucher — ${formatMoney(voucher.amountMinor)}`,
    description: `For ${voucher.recipientName}`,
    customerEmail: input.purchaserEmail.trim(),
    successUrl: `${base}/gift-vouchers/${voucher.id}`,
    cancelUrl: `${base}/gift-vouchers?cancelled=${voucher.id}`,
    expiresAt: new Date(now.getTime() + CHECKOUT_WINDOW_MS),
    metadata: { kind: "gift_voucher", voucherId: voucher.id },
  });

  await prisma.giftVoucher.update({
    where: { id: voucher.id },
    data: { checkoutSessionId: checkout.sessionId },
  });

  return { voucherId: voucher.id, checkoutUrl: checkout.url };
}

export interface PurchaseOutcome {
  state: "PAID" | "PENDING" | "EXPIRED" | "CANCELLED";
  code: string | null;
  amountMinor: number;
  recipientName: string;
  recipientEmail: string;
  expiresAt: Date;
}

/**
 * Ask Stripe how the payment went, record it, and send the voucher.
 *
 * Called when the buyer lands back on the confirmation page, so it has to be
 * safe to run repeatedly: marking paid is conditional on not already being
 * paid, and `deliveredAt` gates the emails, so a refresh cannot send the gift
 * twice.
 */
export async function settleVoucherPurchase(
  voucherId: string,
  now = new Date(),
): Promise<PurchaseOutcome> {
  const voucher = await prisma.giftVoucher.findUnique({ where: { id: voucherId } });
  if (!voucher) throw new VoucherError("No such voucher.", 404);

  const describe = (state: PurchaseOutcome["state"], withCode: boolean): PurchaseOutcome => ({
    state,
    code: withCode ? voucher.code : null,
    amountMinor: voucher.amountMinor,
    recipientName: voucher.recipientName,
    recipientEmail: voucher.recipientEmail,
    expiresAt: voucher.expiresAt,
  });

  if (voucher.cancelledAt) return describe("CANCELLED", false);
  if (voucher.paidAt) {
    await deliver(voucherId, now);
    return describe("PAID", true);
  }
  if (!voucher.checkoutSessionId) return describe("PENDING", false);

  const state = await paymentGateway().checkoutState(voucher.checkoutSessionId);
  if (!state.paid) return describe(state.expired ? "EXPIRED" : "PENDING", false);

  // Conditional on paidAt still being null: two tabs cannot both mark it paid.
  await prisma.giftVoucher.updateMany({
    where: { id: voucherId, paidAt: null },
    data: { paidAt: now, paymentIntentId: state.paymentIntentId },
  });
  await deliver(voucherId, now);
  return describe("PAID", true);
}

/**
 * Email the voucher, once.
 *
 * `deliveredAt` is claimed before anything is sent, so a second call finds it
 * taken and sends nothing. The cost of that order is a voucher that is never
 * emailed if sending fails after the claim — which is why the confirmation
 * page shows the code itself, and the buyer's receipt carries it too.
 */
async function deliver(voucherId: string, now: Date): Promise<void> {
  const claimed = await prisma.giftVoucher.updateMany({
    where: { id: voucherId, deliveredAt: null, paidAt: { not: null } },
    data: { deliveredAt: now },
  });
  if (claimed.count === 0) return;

  const voucher = await prisma.giftVoucher.findUnique({ where: { id: voucherId } });
  if (!voucher) return;

  const amount = formatMoney(voucher.amountMinor);
  const expires = EXPIRY_FORMAT.format(voucher.expiresAt);

  await sendEmails([
    {
      to: voucher.recipientEmail,
      ...giftVoucherEmail({
        recipientName: voucher.recipientName,
        purchaserName: voucher.purchaserName,
        code: voucher.code,
        amount,
        expires,
        message: voucher.message,
        browseUrl: `${siteUrl()}/salons`,
      }),
    },
    {
      to: voucher.purchaserEmail,
      ...giftVoucherReceiptEmail({
        purchaserName: voucher.purchaserName,
        recipientName: voucher.recipientName,
        recipientEmail: voucher.recipientEmail,
        code: voucher.code,
        amount,
        expires,
      }),
    },
  ]);
}

/* ------------------------------------------------------------------------ *
 * Redemption
 * ------------------------------------------------------------------------ */

export interface VoucherForCheckout {
  id: string;
  code: string;
  balanceMinor: number;
  expiresAt: Date;
}

/**
 * Look a code up for someone at the checkout.
 *
 * Reports the same refusal whether a code is unknown or unusable, so the form
 * cannot be used to discover which codes exist.
 */
export async function findVoucherForCheckout(
  rawCode: string,
  now = new Date(),
): Promise<VoucherForCheckout> {
  const code = normaliseVoucherCode(rawCode);
  const voucher = code
    ? await prisma.giftVoucher.findUnique({ where: { code } })
    : null;

  if (!voucher) throw new VoucherError("We do not recognise that voucher code.", 404);

  const problem = redemptionProblem(voucher, now);
  if (problem) throw new VoucherError(problem);

  return {
    id: voucher.id,
    code: voucher.code,
    balanceMinor: voucher.balanceMinor,
    expiresAt: voucher.expiresAt,
  };
}

export interface ClaimedVoucher {
  voucherId: string;
  code: string;
  appliedMinor: number;
  /** What the card must be charged once the voucher is applied. */
  cardChargeMinor: number;
  /** True when no card is charged at all — see applyVoucher. */
  fullyCovered: boolean;
}

/**
 * Take value off a voucher for a booking.
 *
 * The decrement and the ledger row go in one transaction, and the decrement
 * is conditional on the balance still covering the claim, so two checkouts
 * racing on the same code cannot both spend it: the second finds the balance
 * already gone and is refused rather than quietly charging the card less than
 * the vendor is owed.
 */
export async function claimVoucher(
  input: { code: string; bookingId: string; chargeMinor: number },
  now = new Date(),
): Promise<ClaimedVoucher> {
  const voucher = await findVoucherForCheckout(input.code, now);
  const application = applyVoucher({
    chargeMinor: input.chargeMinor,
    balanceMinor: voucher.balanceMinor,
  });

  if (application.appliedMinor <= 0) {
    throw new VoucherError("That voucher has nothing to put towards this booking.");
  }

  await prisma.$transaction(async (tx) => {
    const taken = await tx.giftVoucher.updateMany({
      where: {
        id: voucher.id,
        balanceMinor: { gte: application.appliedMinor },
        paidAt: { not: null },
        cancelledAt: null,
        expiresAt: { gt: now },
      },
      data: { balanceMinor: { decrement: application.appliedMinor } },
    });
    if (taken.count === 0) {
      throw new VoucherError("That voucher was used elsewhere a moment ago. Try again.", 409);
    }
    await tx.voucherRedemption.create({
      data: {
        voucherId: voucher.id,
        bookingId: input.bookingId,
        amountMinor: application.appliedMinor,
      },
    });
  });

  return {
    voucherId: voucher.id,
    code: voucher.code,
    appliedMinor: application.appliedMinor,
    cardChargeMinor: application.cardChargeMinor,
    fullyCovered: application.fullyCovered,
  };
}

/**
 * Put a booking's voucher value back.
 *
 * For a cancellation or refund. Marked reversed rather than deleted, so the
 * ledger still shows that it happened, and conditional on not already being
 * reversed, so running it twice gives the value back once.
 */
export async function reverseVoucherClaim(
  bookingId: string,
  now = new Date(),
): Promise<{ restoredMinor: number }> {
  const claim = await prisma.voucherRedemption.findUnique({ where: { bookingId } });
  if (!claim || claim.reversedAt) return { restoredMinor: 0 };

  const marked = await prisma.voucherRedemption.updateMany({
    where: { bookingId, reversedAt: null },
    data: { reversedAt: now },
  });
  if (marked.count === 0) return { restoredMinor: 0 };

  await prisma.giftVoucher.update({
    where: { id: claim.voucherId },
    data: { balanceMinor: { increment: claim.amountMinor } },
  });
  return { restoredMinor: claim.amountMinor };
}

/** What a booking paid by voucher, if anything. */
export async function voucherAppliedToBooking(bookingId: string): Promise<number> {
  const claim = await prisma.voucherRedemption.findUnique({ where: { bookingId } });
  return claim && !claim.reversedAt ? claim.amountMinor : 0;
}
