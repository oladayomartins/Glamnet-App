import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle, Clock, Gift, MagnifyingGlass } from "@phosphor-icons/react/dist/ssr";
import type { ReactNode } from "react";
import { formatMoney } from "@/lib/domain/pricing";
import { settleVoucherPurchase } from "@/lib/server/gift-vouchers";
import { VoucherCard } from "../voucher-card";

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
      <Shell heading="We could not find that voucher" icon={<MagnifyingGlass size={26} weight="bold" />}>
        <p className="text-[15px] text-ink-muted">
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
      <Shell heading="Not paid yet" icon={<Clock size={26} weight="bold" />} tone="warning">
        <p className="text-[15px] text-ink-muted">{message}</p>
        <Link
          href="/gift-vouchers"
          className="inline-flex min-h-12 items-center rounded-full bg-cta px-6 text-sm font-bold text-on-cta transition duration-[180ms] ease-glam hover:opacity-90 active:scale-[0.98]"
        >
          Back to gift vouchers
        </Link>
      </Shell>
    );
  }

  return (
    <Shell
      heading={`${formatMoney(outcome.amountMinor)} on its way to ${outcome.recipientName}`}
      icon={<Gift size={26} weight="bold" />}
      wide
    >
      <p className="text-[15px] text-ink-muted">
        We have emailed the voucher to {outcome.recipientEmail}, and sent you a copy. The code is
        here too, in case you would rather give it to them yourself.
      </p>
      <VoucherCard amount={formatMoney(outcome.amountMinor)} name={outcome.recipientName} code={outcome.code ?? undefined} />
      <p className="flex items-start gap-3 rounded-glam-lg bg-surface p-4 text-sm text-ink-muted">
        <CheckCircle aria-hidden size={20} weight="fill" className="mt-px shrink-0 text-ink" />
        <span>
          Valid until <span className="font-semibold text-ink">{EXPIRY.format(outcome.expiresAt)}</span>. It can be spent in parts, and whatever is
          left stays on it.
        </span>
      </p>
    </Shell>
  );
}

function Shell({
  heading,
  icon,
  tone,
  wide,
  children,
}: {
  heading: string;
  icon: ReactNode;
  tone?: "warning";
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={`mx-auto py-12 ${wide ? "max-w-2xl" : "max-w-lg"}`}>
      <div
        className={`space-y-5 rounded-glam-lg bg-sunken p-6 sm:p-8 ${tone === "warning" ? "border-l-4 border-warning" : ""}`}
      >
        <span
          aria-hidden
          className={`flex size-14 items-center justify-center rounded-full bg-surface ${tone === "warning" ? "text-warning" : "text-ink"}`}
        >
          {icon}
        </span>
        <h1 className="font-display text-[2.25rem] font-extrabold leading-[1] tracking-[-0.04em] text-ink sm:text-[2.75rem]">
          {heading}
        </h1>
        {children}
      </div>
    </div>
  );
}
