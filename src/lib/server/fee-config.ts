import { cache } from "react";
import { prisma } from "./prisma";
import { BookingError } from "./booking-service";
import { audit } from "./admin/core";
import { sendEmails } from "./email";
import { bookingNoticeEmail } from "@/lib/email/templates";
import { siteUrl } from "@/lib/site";
import {
  COMMISSION_CHANGE_NOTICE_DAYS,
  costsVendorsMore,
  DEFAULT_FEE_RATES,
  earliestVendorRiseAt,
  FEE_RATE_KEYS,
  FEE_RATE_LABELS,
  feeRatesFrom,
  feeRatesProblem,
  formatRate,
  type FeeRates,
} from "@/lib/domain/fee-rates";

/**
 * The commission and fee rates an admin has published (PlatformFeeConfig).
 *
 * The newest row whose effectiveFrom has arrived is in force; a later one is
 * a scheduled change (a rise vendors must get 30 days' notice of, policy
 * §4.2). A booking records the row it was made under
 * (Booking.feeConfigId), and everything that settles or charges it later reads
 * that row — so publishing new rates changes new bookings only.
 */

export interface FeeConfig {
  /** Null when no admin has published rates yet: the defaults apply. */
  id: string | null;
  rates: FeeRates;
  createdAt: Date | null;
  createdBy: string;
  note: string;
  /** When these rates started (or start) applying. */
  effectiveFrom: Date | null;
}

const DEFAULTS: FeeConfig = { id: null, rates: DEFAULT_FEE_RATES, createdAt: null, createdBy: "", note: "", effectiveFrom: null };

type FeeRow = NonNullable<Awaited<ReturnType<typeof prisma.platformFeeConfig.findFirst>>>;

function toConfig(row: FeeRow): FeeConfig {
  return {
    id: row.id,
    rates: feeRatesFrom(row),
    createdAt: row.createdAt,
    createdBy: row.createdBy,
    note: row.note,
    effectiveFrom: row.effectiveFrom,
  };
}

/** The rates in force now. Cached for the length of one request. */
export const getFeeConfig = cache(async (): Promise<FeeConfig> => {
  const row = await prisma.platformFeeConfig.findFirst({
    where: { effectiveFrom: { lte: new Date() } },
    orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }],
  });
  return row ? toConfig(row) : DEFAULTS;
});

/** A published change that hasn't started yet, if there is one. */
export const getScheduledFeeChange = cache(async (): Promise<FeeConfig | null> => {
  const row = await prisma.platformFeeConfig.findFirst({
    where: { effectiveFrom: { gt: new Date() } },
    orderBy: { effectiveFrom: "asc" },
  });
  return row ? toConfig(row) : null;
});

/** The rates in force now, without the bookkeeping. */
export async function currentFeeRates(): Promise<FeeRates> {
  return (await getFeeConfig()).rates;
}

/** The rates a booking was made under: its own row, or the defaults. */
export const ratesForBooking = cache(async (feeConfigId: string | null | undefined): Promise<FeeRates> => {
  if (!feeConfigId) return DEFAULT_FEE_RATES;
  const row = await prisma.platformFeeConfig.findUnique({ where: { id: feeConfigId } });
  return feeRatesFrom(row);
});

export async function feeConfigHistory(take = 10) {
  return prisma.platformFeeConfig.findMany({ orderBy: { createdAt: "desc" }, take });
}

/**
 * Publish new rates. Bookings already made keep theirs.
 *
 * A change that costs vendors more (commission or processing up) can't apply
 * for 30 days: it is scheduled, at the earliest
 * that far out (or at `effectiveFrom` if later), and every vendor is emailed
 * the written notice the policy promises (§4.2). Anything else applies to
 * bookings made from now on. While a change is scheduled nothing else can be
 * published — it would be overwritten when the scheduled rates arrive — so
 * the scheduled change has to be cancelled first.
 *
 * The home-visit travel fee is also written to every area, since each area
 * carries its own copy for the booking screens; it therefore only changes in
 * a publish that applies at once.
 */
export async function publishFeeRates(
  rates: FeeRates,
  adminEmail: string,
  note = "",
  options: { effectiveFrom?: Date; now?: Date } = {},
) {
  const now = options.now ?? new Date();
  const problem = feeRatesProblem(rates);
  if (problem) throw new BookingError(problem, "INVALID_TRANSITION", 422);
  const scheduled = await getScheduledFeeChange();
  if (scheduled) {
    throw new BookingError(
      `A change is already scheduled for ${formatDay(scheduled.effectiveFrom!)}. Cancel it before publishing other rates.`,
      "INVALID_TRANSITION",
      409,
    );
  }
  const before = (await getFeeConfig()).rates;

  const rise = costsVendorsMore(before, rates);
  const earliest = earliestVendorRiseAt(now);
  const requested = options.effectiveFrom && options.effectiveFrom.getTime() > now.getTime() ? options.effectiveFrom : null;
  if (requested && !rise) {
    throw new BookingError("Only a rise in what vendors pay is scheduled. Other changes apply straight away.", "INVALID_TRANSITION", 422);
  }
  const effectiveFrom = rise ? (requested && requested > earliest ? requested : earliest) : now;
  if (rise && rates.travelFeeMinor !== before.travelFeeMinor) {
    throw new BookingError(
      "Publish the travel fee on its own: a rise in commission or processing is scheduled, and the travel fee changes at once.",
      "INVALID_TRANSITION",
      422,
    );
  }

  const row = await prisma.$transaction(async (tx) => {
    const created = await tx.platformFeeConfig.create({
      data: {
        ...rates,
        // Retired column: there is one booking fee now. Kept equal to it so
        // older code and reports reading the column see the right amount.
        directTrustFeeMinor: rates.trustFeeMinor,
        note: note.trim().slice(0, 300),
        createdBy: adminEmail,
        effectiveFrom,
      },
    });
    if (!rise && rates.travelFeeMinor !== before.travelFeeMinor) {
      await tx.hub.updateMany({ data: { travelFeeMinor: rates.travelFeeMinor } });
    }
    return created;
  });

  const changes = describeChanges(before, rates);
  await audit(
    adminEmail,
    rise ? "pricing.fees.schedule" : "pricing.fees.publish",
    { type: "PlatformFeeConfig", id: row.id },
    `${changes || "Republished with no changes"}${rise ? ` — from ${formatDay(effectiveFrom)}` : ""}`,
  );
  if (rise) {
    const notified = await notifyVendors({
      subject: "Notice of a change to GLAMNET fees",
      heading: "Our fees are changing",
      lead: `As our terms promise, we're giving you at least ${COMMISSION_CHANGE_NOTICE_DAYS} days' written notice. From ${formatDay(effectiveFrom)}, these changes apply to bookings made from that date. Bookings made before then keep today's rates.`,
      facts: describeChanges(before, rates)
        .split("; ")
        .filter(Boolean)
        .map((line) => ["Change", line] as [string, string]),
    });
    if (notified) {
      await prisma.platformFeeConfig.update({ where: { id: row.id }, data: { vendorsNotifiedAt: new Date() } });
    }
  }
  return row;
}

/** Withdraw a scheduled change before it starts. Vendors who were told are told it's off. */
export async function cancelScheduledFeeChange(adminEmail: string) {
  const scheduled = await getScheduledFeeChange();
  if (!scheduled?.id) throw new BookingError("No change is scheduled.", "NOT_FOUND", 404);
  // Not yet in force, so no booking can have been made under it.
  const removed = await prisma.platformFeeConfig.deleteMany({
    where: { id: scheduled.id, effectiveFrom: { gt: new Date() } },
  });
  if (removed.count === 0) throw new BookingError("That change has already started.", "INVALID_TRANSITION", 409);
  await audit(adminEmail, "pricing.fees.cancel", { type: "PlatformFeeConfig", id: scheduled.id }, `Cancelled the change due ${formatDay(scheduled.effectiveFrom!)}`);
  await notifyVendors({
    subject: "The GLAMNET fee change is cancelled",
    heading: "No change to our fees",
    lead: `The fee change we told you about, due ${formatDay(scheduled.effectiveFrom!)}, has been cancelled. Your rates stay as they are.`,
  });
}

/** Email every vendor who can take bookings, or is still setting up. Never throws. */
async function notifyVendors(input: { subject: string; heading: string; lead: string; facts?: Array<[string, string]> }) {
  try {
    const vendors = await prisma.provider.findMany({
      where: { approvalStatus: { in: ["PENDING", "APPROVED", "SUSPENDED"] } },
      select: { name: true, email: true },
    });
    const cta = { label: "Read the Terms & Conditions", url: `${siteUrl()}/terms` };
    const result = await sendEmails(
      vendors
        .filter((vendor) => vendor.email.includes("@"))
        .map((vendor) => ({
          to: vendor.email,
          ...bookingNoticeEmail({ ...input, name: vendor.name.trim().split(/\s+/)[0] || "there", cta }),
        })),
    );
    return result.ok;
  } catch (error) {
    console.error("Could not email vendors about a fee change", error);
    return false;
  }
}

/** "29 December 2026", in UK time. */
export function formatDay(value: Date): string {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" }).format(value);
}

/** "New-client commission 30% → 25%; Marketplace booking fee £0.50 → £0.75". */
export function describeChanges(before: FeeRates, after: FeeRates): string {
  return FEE_RATE_KEYS.filter((key) => before[key] !== after[key])
    .map((key) => `${FEE_RATE_LABELS[key]} ${formatRate(key, before[key])} → ${formatRate(key, after[key])}`)
    .join("; ");
}
