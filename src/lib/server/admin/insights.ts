import type { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { PAID_BOOKING } from "@/lib/domain/booking-payment";

/**
 * Read-only numbers for the Overview and Finance pages.
 *
 * Money is summed from the settlement columns written when a booking is
 * priced, so these totals agree with what Stripe was told to move.
 */

const NOT_CANCELLED: Prisma.BookingWhereInput = {
  ...PAID_BOOKING,
  status: { notIn: ["CANCELLED", "EXPIRED", "NO_SHOW"] },
};

function startOfMonth(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

export async function overviewStats() {
  const monthStart = startOfMonth();
  const [
    pendingVendors,
    liveVendors,
    suspendedVendors,
    customers,
    suspendedAccounts,
    bookingsThisMonth,
    money,
    openDisputes,
    awaitingPayment,
    liveCampaigns,
    liveAds,
  ] = await Promise.all([
    prisma.provider.count({ where: { approvalStatus: "PENDING", onboardedAt: { not: null } } }),
    prisma.provider.count({ where: { approvalStatus: "APPROVED" } }),
    prisma.provider.count({ where: { approvalStatus: "SUSPENDED" } }),
    prisma.appUser.count({ where: { role: "CUSTOMER" } }),
    prisma.appUser.count({ where: { suspendedAt: { not: null } } }),
    prisma.booking.count({ where: { bookingCreatedAt: { gte: monthStart }, ...NOT_CANCELLED } }),
    prisma.booking.aggregate({
      where: { bookingCreatedAt: { gte: monthStart }, ...NOT_CANCELLED },
      _sum: { totalInvoicePriceMinor: true, platformCommissionMinor: true },
    }),
    prisma.booking.count({ where: { settlementStatus: "DISPUTED" } }),
    prisma.booking.count({ where: { paymentStatus: "PENDING_AUTHORISATION" } }),
    prisma.campaign.count({
      where: { isActive: true, startsAt: { lte: new Date() }, OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }] },
    }),
    prisma.adPlacement.count({
      where: { isActive: true, startsAt: { lte: new Date() }, OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }] },
    }),
  ]);

  return {
    pendingVendors,
    liveVendors,
    suspendedVendors,
    customers,
    suspendedAccounts,
    bookingsThisMonth,
    gmvThisMonthMinor: money._sum.totalInvoicePriceMinor ?? 0,
    commissionThisMonthMinor: money._sum.platformCommissionMinor ?? 0,
    openDisputes,
    awaitingPayment,
    liveCampaigns,
    liveAds,
  };
}

export async function financeSummary(range: { from: Date; to: Date }) {
  const where = { bookingCreatedAt: { gte: range.from, lt: range.to }, ...NOT_CANCELLED };
  const [totals, bySource, escrowHeld, released, disputed, vendorRows, refunds, savedCards, fees] = await Promise.all([
    prisma.booking.aggregate({
      where,
      _count: true,
      _sum: {
        totalInvoicePriceMinor: true,
        platformCommissionMinor: true,
        processingFeeMinor: true,
        providerPayoutMinor: true,
        tipMinor: true,
        trustFeeMinor: true,
        discountMinor: true,
      },
    }),
    prisma.booking.groupBy({
      by: ["source"],
      where,
      _count: true,
      _sum: { totalInvoicePriceMinor: true, platformCommissionMinor: true },
    }),
    prisma.booking.aggregate({
      where: { paymentStatus: "AUTHORISED" },
      _count: true,
      _sum: { totalInvoicePriceMinor: true },
    }),
    prisma.booking.aggregate({
      where: { ...where, paymentStatus: "ESCROW_RELEASED" },
      _count: true,
      _sum: { providerPayoutMinor: true },
    }),
    prisma.booking.aggregate({
      where: { settlementStatus: "DISPUTED" },
      _count: true,
      _sum: { totalInvoicePriceMinor: true },
    }),
    prisma.booking.groupBy({
      by: ["providerId"],
      where: { ...where, providerId: { not: null } },
      _count: true,
      _sum: { totalInvoicePriceMinor: true, platformCommissionMinor: true, providerPayoutMinor: true },
      orderBy: { _sum: { totalInvoicePriceMinor: "desc" } },
      take: 25,
    }),
    // Refunds follow the booking wherever it ended up, cancelled included.
    prisma.booking.aggregate({
      where: { bookingCreatedAt: { gte: range.from, lt: range.to }, refundedMinor: { gt: 0 } },
      _count: true,
      _sum: { refundedMinor: true, clawbackMinor: true },
    }),
    prisma.booking.aggregate({
      where: { paymentStatus: "CARD_SAVED" },
      _count: true,
      _sum: { totalInvoicePriceMinor: true },
    }),
    // Late cancellations and no-shows: outside the booking totals above,
    // which leave cancelled bookings out.
    prisma.booking.aggregate({
      where: { cancelledAt: { gte: range.from, lt: range.to }, cancellationFeeMinor: { gt: 0 } },
      _count: true,
      _sum: { cancellationFeeMinor: true, cancellationFeePayoutMinor: true },
    }),
  ]);

  const vendorIds = vendorRows.map((row) => row.providerId!).filter(Boolean);
  const vendors = await prisma.provider.findMany({
    where: { id: { in: vendorIds } },
    select: { id: true, name: true, slug: true, payoutsEnabled: true },
  });
  const byId = new Map(vendors.map((vendor) => [vendor.id, vendor]));

  return {
    bookings: totals._count,
    gmvMinor: totals._sum.totalInvoicePriceMinor ?? 0,
    commissionMinor: totals._sum.platformCommissionMinor ?? 0,
    processingFeesMinor: totals._sum.processingFeeMinor ?? 0,
    trustFeesMinor: totals._sum.trustFeeMinor ?? 0,
    vendorPayoutsMinor: totals._sum.providerPayoutMinor ?? 0,
    tipsMinor: totals._sum.tipMinor ?? 0,
    discountsMinor: totals._sum.discountMinor ?? 0,
    bySource: bySource.map((row) => ({
      source: row.source,
      bookings: row._count,
      gmvMinor: row._sum.totalInvoicePriceMinor ?? 0,
      commissionMinor: row._sum.platformCommissionMinor ?? 0,
    })),
    escrowHeld: { bookings: escrowHeld._count, amountMinor: escrowHeld._sum.totalInvoicePriceMinor ?? 0 },
    released: { bookings: released._count, amountMinor: released._sum.providerPayoutMinor ?? 0 },
    disputed: { bookings: disputed._count, amountMinor: disputed._sum.totalInvoicePriceMinor ?? 0 },
    refunds: {
      bookings: refunds._count,
      refundedMinor: refunds._sum.refundedMinor ?? 0,
      recoveredMinor: refunds._sum.clawbackMinor ?? 0,
    },
    savedCards: { bookings: savedCards._count, amountMinor: savedCards._sum.totalInvoicePriceMinor ?? 0 },
    cancellationFees: {
      bookings: fees._count,
      amountMinor: fees._sum.cancellationFeeMinor ?? 0,
      toVendorsMinor: fees._sum.cancellationFeePayoutMinor ?? 0,
    },
    vendors: vendorRows.map((row) => ({
      id: row.providerId!,
      name: byId.get(row.providerId!)?.name ?? "Unknown vendor",
      slug: byId.get(row.providerId!)?.slug ?? null,
      payoutsEnabled: byId.get(row.providerId!)?.payoutsEnabled ?? false,
      bookings: row._count,
      gmvMinor: row._sum.totalInvoicePriceMinor ?? 0,
      commissionMinor: row._sum.platformCommissionMinor ?? 0,
      payoutMinor: row._sum.providerPayoutMinor ?? 0,
    })),
  };
}

/**
 * Gift voucher money GLAMNET must still be able to pay out of its Stripe
 * balance. A voucher's price was paid to GLAMNET when it was bought, and a
 * vendor is paid for a voucher booking from the balance, not from a card
 * charge, so this is the least the Stripe minimum balance should keep back.
 *
 *  - unspent: what is left on vouchers that are paid for, not cancelled and
 *    not expired, so still spendable;
 *  - applied: what vouchers pay towards bookings whose vendor hasn't been
 *    paid yet (no transfer on record);
 *  - expired: left on expired vouchers. Not spendable, so not counted.
 */
export async function voucherLiability(now = new Date()) {
  const [live, expired, redemptions] = await Promise.all([
    prisma.giftVoucher.aggregate({
      where: { paidAt: { not: null }, cancelledAt: null, expiresAt: { gt: now }, balanceMinor: { gt: 0 } },
      _count: true,
      _sum: { balanceMinor: true },
    }),
    prisma.giftVoucher.aggregate({
      where: { paidAt: { not: null }, cancelledAt: null, expiresAt: { lte: now }, balanceMinor: { gt: 0 } },
      _sum: { balanceMinor: true },
    }),
    prisma.voucherRedemption.findMany({
      where: { reversedAt: null },
      select: { bookingId: true, amountMinor: true, returnedMinor: true },
    }),
  ]);

  // Redemptions don't link to their booking in the schema, so find which of
  // their bookings are still waiting for the vendor's transfer.
  const unpaid = new Set(
    redemptions.length === 0
      ? []
      : (
          await prisma.booking.findMany({
            where: { id: { in: redemptions.map((row) => row.bookingId) }, transferId: "" },
            select: { id: true },
          })
        ).map((booking) => booking.id),
  );
  const applied = redemptions.filter((row) => unpaid.has(row.bookingId));

  const unspentMinor = live._sum.balanceMinor ?? 0;
  const appliedMinor = applied.reduce((sum, row) => sum + Math.max(0, row.amountMinor - row.returnedMinor), 0);
  return {
    totalMinor: unspentMinor + appliedMinor,
    unspent: { vouchers: live._count, amountMinor: unspentMinor },
    applied: { bookings: applied.length, amountMinor: appliedMinor },
    expiredMinor: expired._sum.balanceMinor ?? 0,
  };
}
