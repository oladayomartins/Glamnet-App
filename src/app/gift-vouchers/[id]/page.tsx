import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/ui";
import { formatMoney } from "@/lib/domain/pricing";
import { settleVoucherPurchase } from "@/lib/server/gift-vouchers";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Your gift voucher",
  robots: { index: false, follow: false },
};

const EXPIRY = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Europe/London",
});

/**
 * Where Stripe sends the buyer back to.
 *
 * It settles the purchase rather than only reporting it: this is the first
 * moment GLAMNET hears that the payment went through, so it records it and
 * sends the voucher. Safe to refresh — settling is conditional and delivery
 * is claimed once.
 */
export default async function VoucherConfirmationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  let outcome;
  try {
    outcome = await settleVoucherPurchase(id);
  } catch {
    return (
      <Shell heading="We could not find that voucher">
        <p className="text-sm text-ink-muted">
          Check the link in your email, or get in touch and we will track it down.
        </p>
      </Shell>
    );
  }

  if (outcome.state !== "PAID") {
    const message = {
      PENDING: "The payment has not completed yet. If you have just paid, refresh in a moment.",
      EXPIRED: "The payment page timed out before it was paid. Nothing was charged.",
      CANCELLED: "This voucher was cancelled. Nothing is owed.",
      PAID: "",
    }[outcome.state];
    return (
      <Shell heading="Not paid yet">
        <p className="text-sm text-ink-muted">{message}</p>
        <Link href="/gift-vouchers" className="text-sm font-semibold text-brand-700 underline">
          Back to gift vouchers
        </Link>
      </Shell>
    );
  }

  return (
    <Shell heading={`${formatMoney(outcome.amountMinor)} on its way to ${outcome.recipientName}`}>
      <p className="text-sm text-ink-muted">
        We have emailed the voucher to {outcome.recipientEmail}, and sent you a copy. The code is
        here too, in case you would rather give it to them yourself.
      </p>
      <div className="rounded-glam border border-dashed border-line px-4 py-5 text-center">
        <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-muted">Code</p>
        <p className="mt-1 select-all font-mono text-2xl font-bold tracking-[0.08em] text-ink">
          {outcome.code}
        </p>
      </div>
      <p className="text-sm text-ink-muted">
        Valid until {EXPIRY.format(outcome.expiresAt)}. It can be spent in parts, and whatever is
        left stays on it.
      </p>
    </Shell>
  );
}

function Shell({ heading, children }: { heading: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-xl py-10">
      <Card className="space-y-4 p-6">
        <h1 className="font-display text-2xl font-extrabold leading-tight tracking-[-0.02em] text-ink">
          {heading}
        </h1>
        {children}
      </Card>
    </div>
  );
}
