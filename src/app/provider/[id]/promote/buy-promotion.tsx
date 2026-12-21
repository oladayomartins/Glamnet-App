"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { Button } from "@/components/ui";
import { loadStripeClient } from "@/components/stripe-loader";
import { formatDay, formatMoney, formatTime } from "@/lib/format";

interface Package {
  days: number;
  priceMinor: number;
  /** ISO, or null when every slot is taken for the next three months. */
  startsAt: string | null;
  /** A slot is free now, so it runs from the moment it's paid. */
  startsNow: boolean;
}

/**
 * Stop taking payment a minute before the server's hold ends, so a payment
 * finishing on the last second (a bank's approval step, say) still lands
 * inside it. One that lands after anyway is refunded by the server.
 */
const LAPSE_MARGIN_MS = 60_000;

/** A slot held for this vendor while they pay, from POST /api/provider/promotions. */
interface OpenPayment {
  promotionId: string;
  clientSecret: string;
  amountMinor: number;
  holdExpiresAt: string;
}

/**
 * Pick a length and pay, without leaving the page. The start date shown is
 * the server's answer: today when a slot is free, otherwise the first day one
 * frees up for the whole run.
 *
 * Buying first reserves the slot, then the card form opens here. Card details
 * go straight to Stripe's own fields; the purchase is confirmed server-side
 * against Stripe when the page reloads with ?paid=, never on this page's word.
 */
export function BuyPromotion({
  productKey,
  promoteUrl,
  packages,
  extending,
  disabled,
}: {
  productKey: string;
  /** This vendor's Promote page, which confirms the payment. */
  promoteUrl: string;
  packages: Package[];
  extending: boolean;
  disabled: boolean;
}) {
  const [days, setDays] = useState(packages[0]?.days ?? 7);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [payment, setPayment] = useState<OpenPayment | null>(null);
  const router = useRouter();
  const chosen = packages.find((option) => option.days === days) ?? packages[0];

  const buy = async () => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/provider/promotions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ productKey, days }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error?.message ?? "That didn't go through. Please try again.");
      if (!payload.clientSecret) {
        // Simulated payments: nothing to fill in, it is already paid.
        router.push(`${promoteUrl}?paid=${encodeURIComponent(payload.promotionId)}`);
        setBusy(false);
        return;
      }
      setPayment(payload as OpenPayment);
      setBusy(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That didn't go through. Please try again.");
      setBusy(false);
    }
  };

  if (payment) {
    return (
      <PromotionPayment
        payment={payment}
        days={days}
        promoteUrl={promoteUrl}
        onPaid={(paidUrl) => {
          // Back to the package picker; the page above now shows the purchase.
          setPayment(null);
          router.push(paidUrl);
        }}
      />
    );
  }

  return (
    <div className="mt-auto space-y-3">
      <div role="radiogroup" aria-label="Length" className="grid grid-cols-3 gap-2">
        {packages.map((option) => {
          const selected = option.days === days;
          return (
            <button
              key={option.days}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => setDays(option.days)}
              className={`flex min-h-16 flex-col items-center justify-center rounded-glam-lg px-2 py-2.5 text-sm transition duration-[180ms] ease-glam active:scale-[0.98] ${
                selected ? "bg-cta text-on-cta" : "bg-surface text-ink hover:bg-line"
              }`}
            >
              <span className="text-xs font-semibold opacity-80">{option.days} days</span>
              <span data-numeric className="mt-0.5 font-display text-base font-extrabold tracking-[-0.02em]">
                {formatMoney(option.priceMinor)}
              </span>
            </button>
          );
        })}
      </div>

      {chosen ? (
        <p className="text-xs text-ink-muted">
          {!chosen.startsAt
            ? "Every slot is booked for the next three months. Try a shorter length."
            : chosen.startsNow
              ? "Starts as soon as you've paid."
              : extending
                ? `Starts ${formatDay(chosen.startsAt)}, straight after your current one.`
                : `All slots are taken until then, so it starts ${formatDay(chosen.startsAt)}.`}
        </p>
      ) : null}

      <Button onClick={buy} disabled={busy || disabled || !chosen?.startsAt} className="w-full">
        {busy ? "Holding your slot…" : chosen ? `${extending ? "Extend" : "Buy"} for ${formatMoney(chosen.priceMinor)}` : "Buy"}
      </Button>
      {error ? (
        <p role="alert" className="text-sm text-emergency">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** The card form for a held slot, with a way back out that releases it. */
function PromotionPayment({
  payment,
  days,
  promoteUrl,
  onPaid,
}: {
  payment: OpenPayment;
  days: number;
  promoteUrl: string;
  onPaid: (paidUrl: string) => void;
}) {
  const promise = useMemo(() => loadStripeClient(), []);
  const cancelHref = `${promoteUrl}?cancelled=${encodeURIComponent(payment.promotionId)}`;

  return (
    <div className="mt-auto space-y-3">
      <p className="text-sm text-ink">
        <span className="font-semibold">
          {days} days · {formatMoney(payment.amountMinor)}
        </span>
        <span className="block text-xs text-ink-muted">
          Your slot is held until {formatTime(payment.holdExpiresAt)} while you pay.
        </span>
      </p>
      {promise ? (
        <Elements stripe={promise} options={{ clientSecret: payment.clientSecret, appearance: { theme: "night" } }}>
          <PaymentForm payment={payment} promoteUrl={promoteUrl} onPaid={onPaid} />
        </Elements>
      ) : (
        <p role="alert" className="rounded-glam-lg border-l-4 border-warning bg-surface p-4 text-sm text-ink">
          Card payments are not configured on this deployment (NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY is missing).
        </p>
      )}
      <Link
        href={cancelHref}
        className="tap-44 block w-full text-center text-xs text-ink-muted hover:text-ink"
      >
        Cancel and release the slot
      </Link>
    </div>
  );
}

function PaymentForm({
  payment,
  promoteUrl,
  onPaid,
}: {
  payment: OpenPayment;
  promoteUrl: string;
  onPaid: (paidUrl: string) => void;
}) {
  const stripeClient = useStripe();
  const elements = useElements();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lapsed, setLapsed] = useState(() => Date.parse(payment.holdExpiresAt) - LAPSE_MARGIN_MS <= Date.now());

  // The slot is only held for so long. Stop taking payment when it lapses,
  // so nobody pays for a slot that may have gone to someone else.
  useEffect(() => {
    const left = Date.parse(payment.holdExpiresAt) - LAPSE_MARGIN_MS - Date.now();
    if (left <= 0) return;
    const timer = window.setTimeout(() => setLapsed(true), left);
    return () => window.clearTimeout(timer);
  }, [payment.holdExpiresAt]);

  const paidUrl = `${promoteUrl}?paid=${encodeURIComponent(payment.promotionId)}`;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!stripeClient || !elements || lapsed) return;
    setBusy(true);
    setError(null);
    try {
      // Cards pay in place; only a bank that needs its own approval page
      // leaves, and it sends the vendor back to the same confirmation.
      const { error: confirmError } = await stripeClient.confirmPayment({
        elements,
        confirmParams: { return_url: `${window.location.origin}${paidUrl}` },
        redirect: "if_required",
      });
      if (confirmError) throw new Error(confirmError.message ?? "Your payment didn't go through.");
      onPaid(paidUrl);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your payment didn't go through.");
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      <PaymentElement />
      <Button type="submit" disabled={busy || !stripeClient || lapsed} className="w-full">
        {busy ? "Paying…" : `Pay ${formatMoney(payment.amountMinor)}`}
      </Button>
      {lapsed ? (
        <p role="alert" className="rounded-glam-lg border-l-4 border-warning bg-surface p-4 text-sm text-ink">
          The hold on this slot ran out, so nothing was charged. Cancel and start again.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="rounded-glam-lg border-l-4 border-warning bg-surface p-4 text-sm text-ink">
          {error}
        </p>
      ) : null}
    </form>
  );
}
