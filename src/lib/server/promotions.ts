import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { paymentGateway } from "./payments";
import { canPromote, MATCHABLE_VENDOR } from "@/lib/domain/vendor-setup";
import {
  CHECKOUT_HOLD_MINUTES,
  PROMOTION_SCOPE,
  earliestPromotionStart,
  isPromotionDays,
  isPromotionKey,
  promotionArea,
  promotionEnd,
  promotionPrice,
  slotsFreeNow,
  type PromotionKey,
} from "@/lib/domain/promotions";

/**
 * Vendors buying promotions (see lib/domain/promotions.ts for the model).
 *
 * A purchase reserves its slot first, as a PENDING row that holds it for
 * CHECKOUT_HOLD_MINUTES, then opens a payment the vendor completes in the
 * page with Stripe Elements. Payment is confirmed by whichever arrives first,
 * the page reporting back or the payment_intent.succeeded webhook, and both
 * are idempotent. A payment nobody makes simply lets the hold lapse, and one
 * made after the hold ran out is refunded rather than squeezing in.
 *
 * Purchases opened before this used Stripe's hosted Checkout page
 * (checkoutSessionId); those still confirm the old way.
 */

export class PromotionError extends Error {
  constructor(
    message: string,
    readonly status = 409,
    readonly code = "PROMOTION_RULE",
  ) {
    super(message);
    this.name = "PromotionError";
  }
}

/** Rows that occupy a slot: paid and not over, or a checkout still in its hold. */
function holdingWhere(now: Date): Prisma.PromotionWhereInput {
  return {
    endsAt: { gt: now },
    OR: [{ status: "PAID" }, { status: "PENDING", holdExpiresAt: { gt: now } }],
  };
}

/** Everything a vendor sees on their Promote page. */
export async function vendorPromotionOverview(providerId: string, now = new Date()) {
  const provider = await prisma.provider.findUnique({
    where: { id: providerId },
    select: {
      id: true,
      approvalStatus: true,
      onboardedAt: true,
      portfolioCheckedAt: true,
      slug: true,
      isAcceptingWork: true,
      hub: { select: { city: true } },
    },
  });
  if (!provider) return null;
  const city = provider.hub.city;

  const [products, holding, history] = await Promise.all([
    prisma.promotionProduct.findMany({ where: { isActive: true } }),
    prisma.promotion.findMany({
      where: {
        AND: [
          holdingWhere(now),
          {
            OR: [
              { productKey: { in: keysOf("CITY") }, city },
              { productKey: { in: keysOf("NATIONAL") }, city: "" },
            ],
          },
        ],
      },
      select: { providerId: true, productKey: true, startsAt: true, endsAt: true },
    }),
    prisma.promotion.findMany({
      where: { providerId, status: { in: ["PAID", "PENDING", "REFUNDED", "CANCELLED"] } },
      orderBy: { startsAt: "desc" },
      take: 30,
    }),
  ]);

  const offers = products
    .filter((product) => isPromotionKey(product.key))
    .sort((a, b) => order(a.key) - order(b.key))
    .map((product) => {
      const key = product.key as PromotionKey;
      const taken = holding.filter((row) => row.productKey === key);
      const own = taken.filter((row) => row.providerId === providerId);
      const ownEnd = own.reduce<Date | null>((latest, row) => (!latest || row.endsAt > latest ? row.endsAt : latest), null);
      const notBefore = ownEnd && ownEnd > now ? ownEnd : now;
      const packages = ([7, 14, 30] as const)
        .map((days) => {
          const priceMinor = promotionPrice(product, days);
          if (priceMinor === null) return null;
          const startsAt = earliestPromotionStart({ taken, capacity: product.slots, days, notBefore });
          return {
            days,
            priceMinor,
            startsAt: startsAt?.toISOString() ?? null,
            startsNow: startsAt !== null && startsAt.getTime() <= now.getTime(),
          };
        })
        .filter((value) => value !== null);
      return {
        key,
        name: product.name,
        description: product.description,
        scope: PROMOTION_SCOPE[key],
        slots: product.slots,
        slotsFree: slotsFreeNow(taken, product.slots, now),
        runningUntil: ownEnd && ownEnd > now ? ownEnd.toISOString() : null,
        packages,
      };
    })
    .filter((offer) => offer.packages.length > 0);

  return {
    city,
    // Verified, or Portfolio checked: the vendors the matching engine offers.
    isLive: canPromote(provider),
    isAcceptingWork: provider.isAcceptingWork,
    offers,
    history,
    testMode: paymentGateway().mode === "simulated",
  };
}

const keysOf = (scope: "CITY" | "NATIONAL") =>
  (Object.keys(PROMOTION_SCOPE) as PromotionKey[]).filter((key) => PROMOTION_SCOPE[key] === scope);

const order = (key: string) => ["SEARCH_TOP", "DIRECTORY_FEATURED", "HOME_SPOTLIGHT"].indexOf(key);

/**
 * Reserve a slot and open a payment for it. Returns the client secret for the
 * page's card form, or null when payments are simulated and it is already paid.
 */
export async function startPromotionCheckout(input: {
  providerId: string;
  productKey: string;
  days: number;
  now?: Date;
}): Promise<{ promotionId: string; clientSecret: string | null; amountMinor: number; holdExpiresAt: string }> {
  const now = input.now ?? new Date();
  if (!isPromotionKey(input.productKey) || !isPromotionDays(input.days)) {
    throw new PromotionError("Pick one of the promotions on the page.", 422, "INVALID_REQUEST");
  }
  const key = input.productKey;

  const provider = await prisma.provider.findUnique({
    where: { id: input.providerId },
    select: {
      id: true,
      name: true,
      email: true,
      approvalStatus: true,
      onboardedAt: true,
      portfolioCheckedAt: true,
      slug: true,
      isAcceptingWork: true,
      hub: { select: { city: true } },
    },
  });
  if (!provider) throw new PromotionError("No vendor profile on this account.", 404, "NOT_FOUND");
  if (!canPromote(provider)) {
    throw new PromotionError(
      "Promotions open up once you're Portfolio checked: 4 photos of your own work, your Instagram or TikTok, and your bank linked.",
    );
  }
  if (!provider.isAcceptingWork) {
    throw new PromotionError("Turn new bookings back on first: a paused profile isn't shown, so a promotion would be wasted.");
  }
  const area = promotionArea(key, provider.hub.city);

  // Serializable, so two vendors racing for the last slot can't both get it.
  // The loser's transaction is aborted and retried here, when it re-reads the
  // slots and either fits or is told they're gone.
  const promotion = await withRetry(() => prisma.$transaction(
    async (tx) => {
      const product = await tx.promotionProduct.findUnique({ where: { key } });
      if (!product?.isActive) throw new PromotionError("That promotion isn't on sale right now.");
      const amountMinor = promotionPrice(product, input.days);
      if (amountMinor === null) throw new PromotionError("That length isn't on sale for this promotion.");

      const taken = await tx.promotion.findMany({
        where: { productKey: key, city: area, ...holdingWhere(now) },
        select: { providerId: true, status: true, startsAt: true, endsAt: true },
      });
      if (taken.some((row) => row.providerId === provider.id && row.status === "PENDING")) {
        throw new PromotionError("You have a checkout open for this already. Finish it, or wait a few minutes and try again.");
      }
      const ownEnd = taken
        .filter((row) => row.providerId === provider.id)
        .reduce<Date>((latest, row) => (row.endsAt > latest ? row.endsAt : latest), now);
      const startsAt = earliestPromotionStart({ taken, capacity: product.slots, days: input.days, notBefore: ownEnd });
      if (!startsAt) throw new PromotionError("Every slot is taken for the next three months. Try a shorter package.");

      return tx.promotion.create({
        data: {
          providerId: provider.id,
          productKey: key,
          city: area,
          days: input.days,
          amountMinor,
          status: "PENDING",
          startsAt,
          endsAt: promotionEnd(startsAt, input.days),
          holdExpiresAt: new Date(now.getTime() + CHECKOUT_HOLD_MINUTES * 60_000),
          note: product.name,
        },
      });
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  ));

  try {
    const payment = await paymentGateway().createPayment({
      reference: `promotion-${promotion.id}`,
      amountMinor: promotion.amountMinor,
      description: `GLAMNET promotion: ${promotion.note} (${promotion.days} days) — ${area ? `${provider.name}, ${area}` : provider.name}`,
      receiptEmail: provider.email,
      metadata: { promotionId: promotion.id, providerId: provider.id },
    });
    await prisma.promotion.update({ where: { id: promotion.id }, data: { paymentIntentId: payment.paymentIntentId } });
    return {
      promotionId: promotion.id,
      clientSecret: payment.clientSecret,
      amountMinor: promotion.amountMinor,
      holdExpiresAt: (promotion.holdExpiresAt ?? now).toISOString(),
    };
  } catch (error) {
    await prisma.promotion.update({ where: { id: promotion.id }, data: { status: "EXPIRED", holdExpiresAt: now } });
    throw error;
  }
}

/** Re-run a serializable transaction that lost a write conflict (P2034). */
async function withRetry<T>(run: () => Promise<T>, attempts = 4): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (error) {
      const conflict = error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034";
      if (!conflict || attempt >= attempts) throw error;
      await new Promise((resolve) => setTimeout(resolve, 25 * attempt + Math.random() * 50));
    }
  }
}

/**
 * Mark a purchase paid once Stripe says so. Safe to call repeatedly, and from
 * the success page and the webhook at once: only a PENDING row changes.
 */
export type PromotionPaymentResult = "PAID" | "PENDING" | "EXPIRED" | "REFUNDED" | "OTHER";

export async function confirmPromotion(promotionId: string): Promise<PromotionPaymentResult> {
  const promotion = await prisma.promotion.findUnique({ where: { id: promotionId } });
  if (!promotion) return "OTHER";
  if (promotion.status === "PAID") return "PAID";
  if (promotion.status === "REFUNDED") return "REFUNDED";
  if (promotion.status !== "PENDING") return "OTHER";
  if (!promotion.checkoutSessionId) return confirmInPagePayment(promotion);

  const state = await paymentGateway().checkoutState(promotion.checkoutSessionId);
  if (state.paid) {
    await prisma.promotion.updateMany({
      where: { id: promotion.id, status: "PENDING" },
      data: { status: "PAID", paidAt: new Date(), paymentIntentId: state.paymentIntentId, holdExpiresAt: null },
    });
    return "PAID";
  }
  if (state.expired) {
    await expirePromotionCheckout(promotion.checkoutSessionId);
    return "EXPIRED";
  }
  return "PENDING";
}

/**
 * The in-page payment. Paid inside the slot hold, it is booked. Paid after the
 * hold ran out, the slot may already be someone else's, so the money goes back
 * instead — never a placement over the slot count.
 */
async function confirmInPagePayment(promotion: {
  id: string;
  paymentIntentId: string;
  amountMinor: number;
  holdExpiresAt: Date | null;
  note: string;
}): Promise<PromotionPaymentResult> {
  if (!promotion.paymentIntentId) return "OTHER";
  const state = await paymentGateway().paymentState(promotion.paymentIntentId);
  if (state.closed) {
    await prisma.promotion.updateMany({
      where: { id: promotion.id, status: "PENDING" },
      data: { status: "EXPIRED", holdExpiresAt: new Date() },
    });
    return "EXPIRED";
  }
  if (!state.paid) return "PENDING";

  const paidAt = state.paidAt ?? new Date();
  if (promotion.holdExpiresAt && paidAt.getTime() > promotion.holdExpiresAt.getTime()) {
    // Claim the row first, so the page and the webhook can't both refund.
    const claimed = await prisma.promotion.updateMany({
      where: { id: promotion.id, status: "PENDING" },
      // The product name stays before " — ": it's what the vendor's list shows.
      data: { status: "REFUNDED", paidAt, note: `${promotion.note} — paid after the slot hold ran out; refunded in full` },
    });
    if (claimed.count === 1) {
      try {
        await paymentGateway().refundPayment({
          reference: `promotion-${promotion.id}-late`,
          paymentIntentId: promotion.paymentIntentId,
          amountMinor: promotion.amountMinor,
        });
      } catch (error) {
        // Put it back so the next confirm (page or webhook) tries again. Its
        // hold has lapsed, so as PENDING it occupies no slot meanwhile.
        await prisma.promotion.updateMany({
          where: { id: promotion.id, status: "REFUNDED" },
          data: { status: "PENDING", paidAt: null },
        });
        throw error;
      }
    }
    return "REFUNDED";
  }

  await prisma.promotion.updateMany({
    where: { id: promotion.id, status: "PENDING" },
    data: { status: "PAID", paidAt, holdExpiresAt: null },
  });
  return "PAID";
}

/** A checkout that ran out unpaid: give the slot back. */
export async function expirePromotionCheckout(checkoutSessionId: string) {
  if (!checkoutSessionId) return;
  await prisma.promotion.updateMany({
    where: { checkoutSessionId, status: "PENDING" },
    data: { status: "EXPIRED", holdExpiresAt: new Date() },
  });
}

/**
 * The vendor backed out: release the slot now rather than in 40 minutes, and
 * cancel the payment so it can't be completed later. If it was paid in the
 * meantime the cancel is refused and the purchase is confirmed instead.
 */
export async function abandonPromotionCheckout(providerId: string, promotionId: string): Promise<"PAID" | "CANCELLED"> {
  const promotion = await prisma.promotion.findFirst({ where: { id: promotionId, providerId, status: "PENDING" } });
  if (!promotion) return "CANCELLED";
  if (promotion.paymentIntentId && !promotion.checkoutSessionId && paymentGateway().mode === "stripe") {
    await paymentGateway().cancelPayment(promotion.paymentIntentId);
    if ((await confirmPromotion(promotion.id)) === "PAID") return "PAID";
  }
  await prisma.promotion.updateMany({
    where: { id: promotionId, providerId, status: "PENDING" },
    data: { status: "EXPIRED", holdExpiresAt: new Date() },
  });
  return "CANCELLED";
}

/**
 * Vendors whose `key` placement is running now and who are still live, i.e.
 * still shown at all. City is not filtered here: a vendor only appears in
 * results for their own area anyway.
 */
export async function promotedProviderIds(key: PromotionKey, now = new Date()): Promise<Set<string>> {
  try {
    const rows = await prisma.promotion.findMany({
      where: {
        productKey: key,
        status: "PAID",
        startsAt: { lte: now },
        endsAt: { gt: now },
        provider: { AND: [MATCHABLE_VENDOR], isAcceptingWork: true },
      },
      select: { providerId: true },
    });
    return new Set(rows.map((row) => row.providerId));
  } catch (error) {
    // Paid placements are extra: a failure here must not take a results
    // page down with it.
    console.error("[promotions] could not load placements", error);
    return new Set();
  }
}
