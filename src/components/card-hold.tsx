"use client";

import { useMemo, useState } from "react";
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { Button } from "@/components/ui";
import { formatMoney } from "@/lib/format";
import { loadStripeClient } from "./stripe-loader";

/**
 * The pre-authorisation card hold (Directory Flow 1, step 5).
 *
 * Stripe Elements collects the card in Stripe's own iframe, so card numbers
 * never touch GLAMNET's servers. Confirming here only *authorises* the
 * amount; nothing is captured until the customer's PIN is entered at the end
 * of the appointment. The booking is then confirmed server-side, where the
 * hold is checked with Stripe rather than taken on this page's word.
 */
export function CardHold({
  bookingId,
  clientSecret,
  amountMinor,
  mode = "payment",
  klarnaAvailable = false,
  onAuthorised,
}: {
  bookingId: string;
  clientSecret: string;
  amountMinor: number;
  /**
   * "payment" holds the amount now. "setup" saves the card for a booking too
   * far off to hold yet; the hold is placed a few days before.
   */
  mode?: "payment" | "setup";
  /**
   * The booking is too far off for a card hold but close enough for Klarna's
   * longer one: offer to pay with Klarna now instead of saving a card.
   */
  klarnaAvailable?: boolean;
  onAuthorised: () => void;
}) {
  const promise = useMemo(() => loadStripeClient(), []);
  // The form the customer switched to, if they did: a Klarna hold, or back
  // to saving a card. Each switch is a new intent, so Elements remounts.
  const [switched, setSwitched] = useState<{ clientSecret: string; mode: "payment" | "setup"; method: "card" | "klarna" } | null>(null);
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);

  const current = switched ?? { clientSecret, mode, method: "card" as const };

  const switchTo = async (method: "card" | "klarna") => {
    setSwitching(true);
    setSwitchError(null);
    try {
      const response = await fetch(`/api/bookings/${bookingId}/payment`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ method }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error?.message ?? "Could not switch how you pay.");
      if (payload.payment?.kind === "card") {
        setSwitched({ clientSecret: payload.payment.clientSecret, mode: payload.payment.mode, method: payload.payment.method });
      } else {
        onAuthorised();
      }
    } catch (cause) {
      setSwitchError(cause instanceof Error ? cause.message : "Could not switch how you pay.");
    } finally {
      setSwitching(false);
    }
  };

  if (!promise) {
    return (
      <p role="alert" className="rounded-glam border-l-4 border-warning bg-sunken p-3 text-sm text-ink">
        Card payments are not configured on this deployment
        (NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY is missing).
      </p>
    );
  }

  return (
    <div className="space-y-3">
      <Elements key={current.clientSecret} stripe={promise} options={{ clientSecret: current.clientSecret, appearance: { theme: "night" } }}>
        <HoldForm
          bookingId={bookingId}
          amountMinor={amountMinor}
          mode={current.mode}
          method={current.method}
          onAuthorised={onAuthorised}
        />
      </Elements>
      {klarnaAvailable ? (
        <div className="border-t border-line pt-3 text-center">
          {current.method === "klarna" ? (
            <button
              type="button"
              onClick={() => switchTo("card")}
              disabled={switching}
              className="text-sm text-ink-muted underline underline-offset-2 hover:text-ink"
            >
              {switching ? "Just a moment…" : "Use a card instead"}
            </button>
          ) : (
            <Button type="button" variant="secondary" onClick={() => switchTo("klarna")} disabled={switching} className="w-full">
              {switching ? "Just a moment…" : "Pay with Klarna instead"}
            </Button>
          )}
        </div>
      ) : null}
      {switchError ? (
        <p role="alert" className="rounded-glam border-l-4 border-warning bg-sunken p-3 text-sm text-ink">
          {switchError}
        </p>
      ) : null}
    </div>
  );
}

function HoldForm({
  bookingId,
  amountMinor,
  mode,
  method,
  onAuthorised,
}: {
  bookingId: string;
  amountMinor: number;
  mode: "payment" | "setup";
  method: "card" | "klarna";
  onAuthorised: () => void;
}) {
  const stripeClient = useStripe();
  const elements = useElements();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!stripeClient || !elements) return;
    setBusy(true);
    setError(null);
    try {
      const confirmParams = { return_url: `${window.location.origin}/bookings/${bookingId}` };
      // Cards authorise in place; only a bank redirect leaves the page.
      const { error: confirmError } =
        mode === "setup"
          ? await stripeClient.confirmSetup({ elements, confirmParams, redirect: "if_required" })
          : await stripeClient.confirmPayment({ elements, confirmParams, redirect: "if_required" });
      if (confirmError) throw new Error(confirmError.message ?? "Your card was not authorised.");

      const response = await fetch(`/api/bookings/${bookingId}/payment`, { method: "POST" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error?.message ?? "Could not confirm the hold.");
      onAuthorised();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your card was not authorised.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      <PaymentElement />
      {mode === "setup" ? (
        <p className="text-xs text-ink-muted">
          Your appointment is more than five days away, so we save your card now and hold{" "}
          {formatMoney(amountMinor)} five days before. Nothing is taken until the appointment is finished.
        </p>
      ) : null}
      {method === "klarna" ? (
        <p className="text-xs text-ink-muted">
          Klarna approves {formatMoney(amountMinor)} now. Nothing is taken until your appointment is finished.
        </p>
      ) : null}
      <Button type="submit" disabled={busy || !stripeClient} className="w-full">
        {busy
          ? "Authorising…"
          : method === "klarna"
            ? `Continue with Klarna`
            : mode === "setup"
              ? "Save my card"
              : `Hold ${formatMoney(amountMinor)} on my card`}
      </Button>
      {error ? (
        <p role="alert" className="rounded-glam border-l-4 border-warning bg-sunken p-3 text-sm text-ink">
          {error}
        </p>
      ) : null}
    </form>
  );
}
